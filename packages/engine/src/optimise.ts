import { dayNum } from "./dates";
import { changeoverWeeks, generateSchedule, isWeekPlan } from "./generate";
import { DEFAULT_FAIRNESS_WEIGHTS, defaultYears, stintWeeksIn, type FairnessWeights } from "./metrics";
import { countsAsWorking, trackedHolidays, trackedKeys, type HolidayOptions } from "./holidays";
import { clampWindow } from "./schedule";
import { runChecks } from "./checks";
import type { Proposal, RulesConfig, Schedule, Window } from "./types";

const range = (v: number[]) => Math.max(...v) - Math.min(...v);

/**
 * A fast evaluator of the composite fairness score (same value as `computeMetrics(...).fairness.score`),
 * with the holiday calendar precomputed once. Used by the optimisers, which call it thousands of times.
 */
export function makeFairnessEvaluator(
  w: Window,
  years: number[],
  holidays?: HolidayOptions,
  weights: FairnessWeights = DEFAULT_FAIRNESS_WEIGHTS,
) {
  const hol = trackedHolidays(years, holidays).filter((h) => h.day >= w.from && h.day <= w.to);
  const keys = trackedKeys(holidays).map((k) => k.key);
  const yearIdx = new Map(years.map((y, i) => [y, i]));
  const pairs = years.flatMap((y) => [[`${y}-12-24`, `${y}-12-31`] as const]).map(([a, b]) => [dayNum(a), dayNum(b)] as const).filter(([a, b]) => a >= w.from && b <= w.to);

  return (s: Schedule) => {
    const G = s.groups;
    const gi = new Map(G.map((g, i) => [g, i]));
    // workers[key][yearIdx] = bitmask of groups working it
    const workers: Record<string, number[]> = {};
    const channels = holidays?.sameShiftRepeats === false ? [""] : ["D", "N"];
    for (const k of keys) for (const channel of channels) workers[k + channel] = new Array(years.length).fill(0);
    const holShifts = new Array(G.length).fill(0);
    const eveNights = new Array(G.length).fill(0);
    for (const h of hol) {
      const i = h.day - s.startDay;
      for (const g of G) {
        const c = s.raw[g][i];
        if (c !== "D" && c !== "N") continue;
        if (countsAsWorking(h.legal, c, holidays)) workers[h.key + (holidays?.sameShiftRepeats === false ? "" : c)][yearIdx.get(h.year)!] |= 1 << gi.get(g)!;
        if (h.legal) holShifts[gi.get(g)!]++;
        else if (c === "N") eveNights[gi.get(g)!]++;
      }
    }
    let repeats = 0;
    let maxStreak = 0;
    const streakPairs = new Set<string>();
    for (const k of keys) {
      for (const channel of channels) {
      const row = workers[k + channel];
      for (let i = 0; i + 1 < row.length; i++) {
        if (years[i + 1] !== years[i] + 1) continue;
        let both = row[i] & row[i + 1];
        while (both) {
          repeats++;
          both &= both - 1;
        }
      }
      for (let g = 0; g < G.length; g++) {
        let run = 0;
        for (let i = 0; i <= row.length; i++) {
          const works = i < row.length && !!(row[i] & (1 << g));
          if (!works || (i > 0 && years[i] !== years[i - 1] + 1)) {
            if (run > maxStreak) maxStreak = run;
            if (run >= 3) streakPairs.add(`${g}|${k}`);
            run = 0;
          }
          if (works) run++;
        }
      }
      }
    }
    let both2431 = 0;
    for (const [a, b] of pairs) {
      for (const g of G) {
        const x = s.raw[g][a - s.startDay];
        const y = s.raw[g][b - s.startDay];
        if (countsAsWorking(false, x, holidays) && countsAsWorking(false, y, holidays)) both2431++;
      }
    }
    const D = new Array(G.length).fill(0);
    const N = new Array(G.length).fill(0);
    for (let g = 0; g < G.length; g++) {
      const arr = s.raw[G[g]];
      for (let d = w.from; d <= w.to; d++) {
        const c = arr[d - s.startDay];
        if (c === "D") D[g]++;
        else if (c === "N") N[g]++;
      }
    }
    const adminWeeks = G.map((g) => stintWeeksIn(s, g, w));
    const streaks3 = streakPairs.size;
    const score =
      weights.maxStreak * maxStreak +
      weights.streaks3 * streaks3 +
      weights.repeats * repeats +
      weights.both2431 * both2431 +
      weights.holidaySpread * range(holShifts) +
      weights.eveSpread * range(eveNights) +
      weights.adminWeeksSpread * range(adminWeeks) +
      weights.dnSpread * (range(D) + range(N));
    return { score, repeats, maxStreak, streaks3, both2431 };
  };
}

/** Small deterministic PRNG (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface StintOptimiserOptions {
  goal?: "fairness" | "weekends" | "workdays";
  rules?: RulesConfig;
  from?: string;
  to?: string;
  years?: number[];
  holidays?: HolidayOptions;
  weights?: FairnessWeights;
  iterations?: number;
  seed?: number;
  /** Allowed stint length in weeks (default 2–8). */
  min?: number;
  max?: number;
  /** Stability: penalty weight × |length − preferred| per stint. Default preferred = the plan's regular length. */
  preferred?: number;
  stabilityWeight?: number;
  /** Penalty per handover where the outgoing group's Sunday is a day shift (a 12 h rest before admin). Default 1000 = forbidden. */
  sundayDayPenalty?: number;
  startTemperature?: number;
  endTemperature?: number;
  onProgress?: (p: { iteration: number; best: number; current: number; temperature: number }) => void;
  /** Return true to stop early. */
  shouldStop?: () => boolean;
}

export interface StintOptimiserResult {
  lengths: number[];
  /** The proposal with `admin.stints` replaced by the optimised list. */
  proposal: Proposal;
  baseline: { score: number; repeats: number; maxStreak: number; streaks3: number; both2431: number; objective: number; workDays: number; weekendWeeks: number; errors: number };
  best: { score: number; repeats: number; maxStreak: number; streaks3: number; both2431: number; objective: number; workDays: number; weekendWeeks: number; errors: number };
  iterations: number;
  accepted: number;
}

/** Expand a stint plan into explicit lengths covering `weeks` weeks. */
export function stintLengths(p: Proposal, weeks: number): number[] {
  const plan = p.admin.stints;
  if (!plan) throw new Error("La propuesta no tiene un plan de períodos administrativos.");
  if (!isWeekPlan(plan)) throw new Error("El optimizador de períodos necesita semanas completas, no cambios por fecha de calendario.");
  const ch = changeoverWeeks(plan, weeks + 64);
  const out: number[] = [];
  let prev = 0;
  for (const c of ch) {
    out.push(c - prev);
    prev = c;
  }
  return out;
}

/**
 * Simulated annealing over the admin stint lengths. Minimises the fairness score plus a stability penalty
 * for |length − preferred| and a penalty for "Sunday day shift then admin" exits.
 */
export function optimiseStints(p: Proposal, to: string, opts: StintOptimiserOptions = {}): StintOptimiserResult {
  if (p.line || !p.admin.enabled || p.admin.embedded || !p.admin.stints) throw new Error("El optimizador necesita un grupo administrativo separado y un plan de períodos.");
  const min = opts.min ?? 2;
  const max = opts.max ?? 8;
  const iterations = opts.iterations ?? 5000;
  const rand = rng(opts.seed ?? 1);
  const sw = opts.stabilityWeight ?? 0.2;
  const sundayPenalty = opts.sundayDayPenalty ?? 1000;

  const probe = generateSchedule(p, to);
  const w = clampWindow(probe, opts.from ? dayNum(opts.from) : undefined, dayNum(to));
  const years = opts.years ?? defaultYears(w);
  const evalFair = makeFairnessEvaluator(w, years, opts.holidays, opts.weights);
  const weeks = Math.ceil((w.to - probe.startDay + 1) / 7);

  const plan = p.admin.stints;
  if (!isWeekPlan(plan)) throw new Error("El optimizador de períodos necesita semanas completas, no cambios por fecha de calendario.");
  const preferred = opts.preferred ?? (plan.type === "fixed" ? plan.length : plan.lengths[plan.lengths.length - 1]);
  const clamp = (x: number) => Math.min(max, Math.max(min, x));
  // enough stints to cover the horizon even if every one is at the minimum
  const count = Math.ceil(weeks / min) + 2;
  let cur = stintLengths(p, weeks).map(clamp);
  while (cur.length < count) cur.push(clamp(preferred));
  cur = cur.slice(0, count);

  const make = (lengths: number[]): Proposal => ({ ...p, admin: { ...p.admin, stints: { type: "list", lengths } } });
  const objective = (lengths: number[]) => {
    const s = generateSchedule(make(lengths), to);
    const f = evalFair(s);
    const checks = opts.goal && opts.goal !== "fairness" ? runChecks(s, w.from, w.to, opts.rules) : null;
    const shortRests = s.meta.handovers.filter((h) => h.shortRest).length;
    let dev = 0;
    for (const st of s.meta.stints) dev += Math.abs(st.weeks - preferred);
    const workDays = checks?.longestWorkRun.days ?? 0;
    const weekendWeeks = checks?.longestWeekendRun.weeks ?? 0;
    const errors = checks?.errors ?? 0;
    const target = opts.goal === "weekends" ? weekendWeeks : workDays;
    const objective = checks ? errors * 1_000_000_000 + target * 1_000_000 + (opts.goal === "weekends" ? workDays : weekendWeeks) * 1000 + Math.min(f.score, 999) : f.score + sw * dev + sundayPenalty * shortRests;
    return { ...f, objective, workDays, weekendWeeks, errors };
  };
  const pick = (o: ReturnType<typeof objective>) => ({ score: o.score, repeats: o.repeats, maxStreak: o.maxStreak, streaks3: o.streaks3, both2431: o.both2431, objective: o.objective, workDays: o.workDays, weekendWeeks: o.weekendWeeks, errors: o.errors });

  let curO = objective(cur);
  const baseline = pick(curO);
  let best = cur;
  let bestO = curO;
  const t0 = opts.startTemperature ?? Math.max(5, curO.objective * 0.02);
  const t1 = opts.endTemperature ?? 0.2;
  let accepted = 0;
  let it = 0;
  for (; it < iterations; it++) {
    if (opts.shouldStop?.()) break;
    const T = t0 * Math.pow(t1 / t0, it / Math.max(1, iterations - 1));
    const next = cur.slice();
    const r = rand();
    const i = Math.floor(rand() * Math.min(next.length - 1, Math.ceil(weeks / min)));
    if (r < 0.65) {
      // move weeks between neighbours: later changeovers keep their dates
      const d = rand() < 0.5 ? -1 : 1;
      next[i] += d;
      next[i + 1] -= d;
    } else if (r < 0.85) {
      next[i] += rand() < 0.5 ? -1 : 1;
    } else {
      const j = Math.min(next.length - 1, i + 1 + Math.floor(rand() * 3));
      [next[i], next[j]] = [next[j], next[i]];
    }
    if (next.some((x) => x < min || x > max)) continue;
    const o = objective(next);
    const delta = o.objective - curO.objective;
    if (delta <= 0 || rand() < Math.exp(-delta / T)) {
      cur = next;
      curO = o;
      accepted++;
      if (o.objective < bestO.objective) {
        best = next;
        bestO = o;
      }
    }
    if (opts.onProgress && it % 100 === 0) opts.onProgress({ iteration: it, best: bestO.objective, current: curO.objective, temperature: T });
  }
  // trim the list to the stints actually used
  const used = generateSchedule(make(best), to).meta.stints.length;
  const lengths = best.slice(0, Math.max(1, used));
  return { lengths, proposal: make(lengths), baseline, best: pick(bestO), iterations: it, accepted };
}

