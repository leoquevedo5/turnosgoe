import { dayNum, fmtEs, isoOf, monthKey, weekday, yearOf } from "./dates";
import { clampWindow, splitWeeks, weekMinutes } from "./schedule";
import { rolling7MaxMinutes, weekendRuns, workRuns } from "./checks";
import { countsAsWorking, trackedHolidays, trackedKeys, type HolidayOptions } from "./holidays";
import type { Schedule, Window } from "./types";

export interface MetricsOptions {
  from?: string;
  to?: string;
  /** Holiday years. Default: every year of the window whose 31 Dec falls inside it (plus the first). */
  years?: number[];
  holidays?: HolidayOptions;
  /** Weekly hours at or above which a week counts as "dense" (default 36). */
  denseHours?: number;
  /** Cycle length in weeks for the equality check. Default: the schedule's own cycle (a line's P). */
  cycleWeeks?: number;
}

export interface FairnessWeights {
  maxStreak: number;
  streaks3: number;
  repeats: number;
  both2431: number;
  holidaySpread: number;
  eveSpread: number;
  adminWeeksSpread: number;
  dnSpread: number;
}

export const DEFAULT_FAIRNESS_WEIGHTS: FairnessWeights = {
  maxStreak: 100,
  streaks3: 30,
  repeats: 1,
  both2431: 300,
  holidaySpread: 25,
  eveSpread: 40,
  adminWeeksSpread: 10,
  dnSpread: 2,
};

export interface GroupMetrics {
  group: string;
  D: number;
  N: number;
  A: number;
  hours: number;
  weeklyHours: { avg: number; min: number; max: number; dist: Record<string, number> };
  rolling7Max: number;
  freePerWeek: { avg: number; min: number };
  consecutivePairShare: number;
  weekendOffShare: number;
  /** Breaks of exactly 12 hours between consecutive day/night shifts starting inside the window. */
  twelveHourRest: {
    pairs: number;
    count: number;
    /** Separate runs of two or more consecutive 12-hour breaks. */
    clusters: number;
    /** Number of breaks belonging to those runs, including the first break in each run. */
    clustered: number;
    /** Longest sequence in shifts, and how many separate sequences reach that length. */
    longest: { shifts: number; count: number };
  };
  /** Longest run of consecutive free (L) days. */
  longestL: number;
  /** Longest run of consecutive work days (days that are not L), same value as `longestWork.days`. */
  longestNoL: number;
  longestWork: { days: number; count: number; start: string | null; end: string | null };
  /** Longest run of consecutive complete weeks with neither Saturday nor Sunday free. */
  longestNoWeekendFree: { weeks: number; start: string | null; end: string | null };
  /** Number of breaks (runs of consecutive L days) of 4+ and of 7+ days. */
  breaks4: number;
  breaks7: number;
  /** Longest stretch of consecutive complete weeks at or above the dense-hours threshold. */
  longestDense: { weeks: number; start: string | null };
  adminWeeks: number;
  /** Legal-holiday shifts (a D or N starting on a legal holiday). */
  holidayShifts: number;
  holidayNights: number;
  /** N shifts starting on 24 or 31 Dec. */
  eveNights: number;
  /** Years in which the group works both 24 and 31 Dec (any shift). */
  both2431Years: number;
  longestHolidayStreak: { len: number; holiday: string; from: number; to: number } | null;
  monthlyHours: Record<string, number>;
  annualHours: Record<string, number>;
  weeksNoL: number;
}

export interface HolidayStreak {
  group: string;
  key: string;
  name: string;
  fromYear: number;
  toYear: number;
  len: number;
  shift?: "D" | "N";
}

export interface HolidayCell {
  D?: string;
  N?: string;
}

export interface Fairness {
  years: number[];
  repeats: number;
  maxStreak: number;
  /** Distinct (group, holiday) pairs with a run of 3 or more consecutive years. */
  streaks3: number;
  both2431: number;
  both2431Nights: number;
  /** Every group-year flagged as the same group working both 24 and 31 Dec (night on both by default; see `HolidayOptions.eveNightsOnly`). */
  both2431List: { group: string; year: number; on24: "D" | "N"; on31: "D" | "N" }[];
  spreads: {
    holidayShifts: [number, number];
    eveNights: [number, number];
    adminWeeks: [number, number];
    D: [number, number];
    N: [number, number];
  };
  score: number;
  streaks: HolidayStreak[];
  /** key → year → who works it. */
  matrix: Record<string, Record<number, HolidayCell>>;
  keys: { key: string; name: string; legal: boolean }[];
}

export interface Handovers {
  total: number;
  mondaySkipped: number;
  shortRest: number;
}

export interface CycleGroupTotals {
  D: number;
  N: number;
  A: number;
  /** Counted hours of the shifts that start inside the cycle. */
  hours: number;
}

export interface CycleRow {
  index: number;
  from: string;
  to: string;
  groups: Record<string, CycleGroupTotals>;
  /** max − min across groups. */
  spread: CycleGroupTotals;
  /** Every group has identical D, N, A counts and counted hours. */
  equal: boolean;
}

/** Do all groups get the same work in every full cycle? */
export interface CycleEquality {
  weeks: number;
  cycles: CycleRow[];
  equalCount: number;
  allEqual: boolean;
}

export interface Metrics {
  window: Window;
  groups: GroupMetrics[];
  fairness: Fairness;
  /** null when the schedule has no known cycle (or the window holds no full cycle). */
  cycles: CycleEquality | null;
  handovers: Handovers;
  completeWeeks: number;
}

function spread(vals: number[]): [number, number] {
  return [Math.min(...vals), Math.max(...vals)];
}
const range = (r: [number, number]) => r[1] - r[0];

/** Admin weeks a group spends on stints inside the window (fractional for stints that start or end mid-week). */
export function stintWeeksIn(s: Schedule, g: string, w: Window): number {
  let days = 0;
  for (const st of s.meta.stints) {
    if (st.group !== g) continue;
    const a = Math.max(s.startDay + st.fromDay, w.from);
    const b = Math.min(s.startDay + st.toDay, w.to);
    if (b >= a) days += b - a + 1;
  }
  return Math.round((days / 7) * 100) / 100;
}

export function defaultYears(w: Window): number[] {
  const y0 = yearOf(w.from);
  const y1 = yearOf(w.to);
  const ys: number[] = [];
  for (let y = y0; y <= y1; y++) {
    if (y === y0 || dayNum(`${y}-12-31`) <= w.to) ys.push(y);
  }
  return ys;
}

export function computeMetrics(
  s: Schedule,
  opts: MetricsOptions = {},
  weights: FairnessWeights = DEFAULT_FAIRNESS_WEIGHTS,
): Metrics {
  const w = clampWindow(s, opts.from ? dayNum(opts.from) : undefined, opts.to ? dayNum(opts.to) : undefined);
  const years = opts.years ?? defaultYears(w);
  const weeks = splitWeeks(w);
  const hol = trackedHolidays(years, opts.holidays).filter((h) => h.day >= w.from && h.day <= w.to);
  const keys = trackedKeys(opts.holidays);
  const holKeyOf = new Map(hol.map((h) => [h.day, h]));
  const raw = (g: string, d: number) => s.raw[g][d - s.startDay];

  // who works which holiday: key → year → cell
  const matrix: Record<string, Record<number, HolidayCell>> = {};
  for (const k of keys) matrix[k.key] = {};
  for (const h of hol) {
    const cell: HolidayCell = {};
    for (const g of s.groups) {
      const c = raw(g, h.day);
      if (c === "D") cell.D = g;
      else if (c === "N") cell.N = g;
    }
    matrix[h.key][h.year] = cell;
  }
  // Under `eveNightsOnly` (default) a day shift on 24 or 31 Dec does not count as working that date.
  const legalOf = new Map(keys.map((k) => [k.key, k.legal]));
  const workers = (key: string, y: number): Set<string> => {
    const c = matrix[key][y];
    const legal = legalOf.get(key) ?? true;
    const set = new Set<string>();
    if (c?.D && countsAsWorking(legal, "D", opts.holidays)) set.add(c.D);
    if (c?.N && countsAsWorking(legal, "N", opts.holidays)) set.add(c.N);
    return set;
  };
  /** Does a pair of shifts (on 24 and 31 Dec) count as the same group working both dates? */
  const bothEve = (a: string | undefined, b: string | undefined) => countsAsWorking(false, a, opts.holidays) && countsAsWorking(false, b, opts.holidays);

  // ---- proposal-level fairness ----
  let repeats = 0;
  for (const k of keys) {
    for (let i = 0; i + 1 < years.length; i++) {
      if (years[i + 1] !== years[i] + 1) continue;
      if (opts.holidays?.sameShiftRepeats !== false) {
        const a = matrix[k.key][years[i]];
        const b = matrix[k.key][years[i + 1]];
        for (const shift of ["D", "N"] as const) {
          if (a?.[shift] && a[shift] === b?.[shift] && countsAsWorking(k.legal, shift, opts.holidays)) repeats++;
        }
        continue;
      }
      const a = workers(k.key, years[i]);
      const b = workers(k.key, years[i + 1]);
      for (const g of a) if (b.has(g)) repeats++;
    }
  }
  const streaks: HolidayStreak[] = [];
  const longestByGroup: Record<string, { len: number; holiday: string; from: number; to: number } | null> = {};
  for (const g of s.groups) longestByGroup[g] = null;
  let maxStreak = 0;
  for (const k of keys) {
    for (const g of s.groups) {
      const shifts: ("D" | "N" | undefined)[] = opts.holidays?.sameShiftRepeats === false ? [undefined] : ["D", "N"];
      for (const shift of shifts) {
      let run = 0;
      for (let i = 0; i <= years.length; i++) {
        const works = i < years.length && (shift ? countsAsWorking(k.legal, shift, opts.holidays) && matrix[k.key][years[i]]?.[shift] === g : workers(k.key, years[i]).has(g));
        if (!works || (i > 0 && years[i] !== years[i - 1] + 1)) {
          if (run >= 1) {
            const from = years[i - run];
            const to = years[i - 1];
            if (run >= 2) streaks.push({ group: g, key: k.key, name: k.name, fromYear: from, toYear: to, len: run, ...(shift ? { shift } : {}) });
            if (run > maxStreak) maxStreak = run;
            const cur = longestByGroup[g];
            if (!cur || run > cur.len) longestByGroup[g] = { len: run, holiday: k.key, from, to };
          }
          run = 0;
        }
        if (works) run++;
      }
      }
    }
  }
  streaks.sort((a, b) => b.len - a.len || a.key.localeCompare(b.key) || a.group.localeCompare(b.group));
  // streaks3 = number of distinct (group, holiday) pairs that ever reach a run of 3+ years.
  // (Counting runs instead gives 18 for 4+1 where the reference says 17: group A on Jueves Santo has two runs.)
  const streaks3 = new Set(streaks.filter((x) => x.len >= 3).map((x) => `${x.group}|${x.key}`)).size;

  // ---- per group ----
  const groups: GroupMetrics[] = s.groups.map((g) => {
    let D = 0;
    let N = 0;
    let A = 0;
    let holidayShifts = 0;
    let holidayNights = 0;
    let eveNights = 0;
    const monthly: Record<string, number> = {};
    const annual: Record<string, number> = {};
    let totalMin = 0;
    let curL = 0;
    let curNoL = 0;
    let longestL = 0;
    let longestNoL = 0;
    let breaks4 = 0;
    let breaks7 = 0;
    const endRun = () => {
      if (curL >= 4) breaks4++;
      if (curL >= 7) breaks7++;
    };
    for (let d = w.from; d <= w.to; d++) {
      const i = d - s.startDay;
      const c = s.raw[g][i];
      if (c === "D") D++;
      else if (c === "N") N++;
      else if (c === "A") A++;
      const h = holKeyOf.get(d);
      if (h && (c === "D" || c === "N")) {
        if (h.legal) {
          holidayShifts++;
          if (c === "N") holidayNights++;
        } else if (c === "N") eveNights++;
      }
      const mins = s.minutes[g][i];
      totalMin += mins;
      const mk = monthKey(d);
      monthly[mk] = (monthly[mk] ?? 0) + mins / 60;
      const yk = String(yearOf(d));
      annual[yk] = (annual[yk] ?? 0) + mins / 60;
      if (s.codes[g][i] === "L") {
        curL++;
        curNoL = 0;
        longestL = Math.max(longestL, curL);
      } else {
        endRun();
        curNoL++;
        curL = 0;
        longestNoL = Math.max(longestNoL, curNoL);
      }
    }
    endRun();
    const bestWork = { days: 0, count: 0, start: null as string | null, end: null as string | null };
    for (const r of workRuns(s, g, w)) {
      if (r.length > bestWork.days) Object.assign(bestWork, { days: r.length, count: 1, start: isoOf(r.from), end: isoOf(r.to) });
      else if (r.length === bestWork.days) bestWork.count++;
    }
    const blocks = s.blocks[g].filter((b) => b.type !== "A" && b.day >= w.from && b.day <= w.to);
    const longest = { shifts: 0, count: 0 };
    const twelveHourRest = { pairs: Math.max(0, blocks.length - 1), count: 0, clusters: 0, clustered: 0, longest };
    let streakShifts = 1;
    for (let i = 1; i < blocks.length; i++) {
      const gap = blocks[i].start - blocks[i - 1].restEnd;
      if (gap !== 12 * 60) {
        streakShifts = 1;
        continue;
      }
      streakShifts++;
      twelveHourRest.count++;
      if (streakShifts > longest.shifts) {
        longest.shifts = streakShifts;
        longest.count = 1;
      } else if (streakShifts === longest.shifts) {
        longest.count++;
      }
      if (streakShifts === 3) {
        twelveHourRest.clusters++;
        twelveHourRest.clustered += 2;
      } else if (streakShifts > 3) {
        twelveHourRest.clustered++;
      }
    }
    const bestWeekend = { weeks: 0, start: null as string | null, end: null as string | null };
    for (const r of weekendRuns(s, g, weeks.complete)) if (r.length > bestWeekend.weeks) Object.assign(bestWeekend, { weeks: r.length, start: isoOf(r.from), end: isoOf(r.to) });
    // weekly
    const dist: Record<string, number> = {};
    let wSum = 0;
    let wMin = Infinity;
    let wMax = 0;
    let freeSum = 0;
    let freeMin = Infinity;
    let pairs = 0;
    let weekends = 0;
    let noL = 0;
    let adminWeeks = 0;
    let denseRun = 0;
    let denseBest = 0;
    let denseBestEnd = -1;
    const dense = opts.denseHours ?? 36;
    for (const m of weeks.complete) {
      const hrs = weekMinutes(s, g, m) / 60;
      if (hrs >= dense) {
        denseRun++;
        if (denseRun > denseBest) {
          denseBest = denseRun;
          denseBestEnd = m;
        }
      } else denseRun = 0;
      wSum += hrs;
      wMin = Math.min(wMin, hrs);
      wMax = Math.max(wMax, hrs);
      const key = String(+hrs.toFixed(2));
      dist[key] = (dist[key] ?? 0) + 1;
      let free = 0;
      let pair = false;
      let prevL = false;
      let nA = 0;
      for (let k = 0; k < 7; k++) {
        const c = s.codes[g][m - s.startDay + k];
        const isL = c === "L";
        if (isL) {
          free++;
          if (prevL) pair = true;
        }
        prevL = isL;
        if (c === "A") nA++;
      }
      freeSum += free;
      freeMin = Math.min(freeMin, free);
      if (pair) pairs++;
      if (free === 0) noL++;
      if (s.codes[g][m - s.startDay + 5] === "L" && s.codes[g][m - s.startDay + 6] === "L") weekends++;
      if (nA >= 4) adminWeeks++; // fallback when there is no generator stint list
    }
    // admin weeks: prefer the generator's stint list when available
    if (s.meta.stints.length) adminWeeks = stintWeeksIn(s, g, w);
    const nW = weeks.complete.length || 1;
    // years working both 24 and 31 Dec
    let both = 0;
    for (const y of years) {
      const d24 = dayNum(`${y}-12-24`);
      const d31 = dayNum(`${y}-12-31`);
      if (d24 < w.from || d31 > w.to) continue;
      const a = raw(g, d24);
      const b = raw(g, d31);
      if (bothEve(a, b)) both++;
    }
    return {
      group: g,
      D,
      N,
      A,
      hours: totalMin / 60,
      weeklyHours: { avg: wSum / nW, min: wMin === Infinity ? 0 : wMin, max: wMax, dist },
      rolling7Max: rolling7MaxMinutes(s, g, w) / 60,
      freePerWeek: { avg: freeSum / nW, min: freeMin === Infinity ? 0 : freeMin },
      consecutivePairShare: pairs / nW,
      weekendOffShare: weekends / nW,
      twelveHourRest,
      longestL,
      longestNoL,
      longestWork: bestWork,
      longestNoWeekendFree: bestWeekend,
      breaks4,
      breaks7,
      longestDense: { weeks: denseBest, start: denseBest ? isoOf(denseBestEnd - (denseBest - 1) * 7) : null },
      adminWeeks,
      holidayShifts,
      holidayNights,
      eveNights,
      both2431Years: both,
      longestHolidayStreak: longestByGroup[g],
      monthlyHours: monthly,
      annualHours: annual,
      weeksNoL: noL,
    };
  });

  // both 24 and 31 Dec by (group, year), also both nights
  let both2431 = 0;
  let both2431Nights = 0;
  const both2431List: Fairness["both2431List"] = [];
  for (const g of s.groups) {
    for (const y of years) {
      const d24 = dayNum(`${y}-12-24`);
      const d31 = dayNum(`${y}-12-31`);
      if (d24 < w.from || d31 > w.to) continue;
      const a = raw(g, d24);
      const b = raw(g, d31);
      if (bothEve(a, b)) {
        both2431++;
        if (a === "N" && b === "N") both2431Nights++;
        both2431List.push({ group: g, year: y, on24: a as "D" | "N", on31: b as "D" | "N" });
      }
    }
  }
  both2431List.sort((x, y) => x.year - y.year || x.group.localeCompare(y.group));

  const spreads = {
    holidayShifts: spread(groups.map((x) => x.holidayShifts)),
    eveNights: spread(groups.map((x) => x.eveNights)),
    adminWeeks: spread(groups.map((x) => x.adminWeeks)),
    D: spread(groups.map((x) => x.D)),
    N: spread(groups.map((x) => x.N)),
  };
  const score =
    weights.maxStreak * maxStreak +
    weights.streaks3 * streaks3 +
    weights.repeats * repeats +
    weights.both2431 * both2431 +
    weights.holidaySpread * range(spreads.holidayShifts) +
    weights.eveSpread * range(spreads.eveNights) +
    weights.adminWeeksSpread * range(spreads.adminWeeks) +
    weights.dnSpread * (range(spreads.D) + range(spreads.N));

  const hos = s.meta.handovers.filter((h) => {
    const d = dayNum(h.date);
    return d >= w.from && d <= w.to;
  });

  return {
    window: w,
    groups,
    completeWeeks: weeks.complete.length,
    cycles: cycleEquality(s, w, opts.cycleWeeks ?? s.meta.cycleWeeks),
    handovers: {
      total: hos.length,
      mondaySkipped: hos.filter((h) => h.mondaySkipped).length,
      shortRest: hos.filter((h) => h.shortRest).length,
    },
    fairness: { years, repeats, maxStreak, streaks3, both2431, both2431Nights, both2431List, spreads, score, streaks, matrix, keys },
  };
}

/** Stints inside the window: group, from, to, weeks, Monday or Tuesday start. */
export function stintTable(s: Schedule, from?: string, to?: string) {
  const w = clampWindow(s, from ? dayNum(from) : undefined, to ? dayNum(to) : undefined);
  return s.meta.stints.filter((t) => dayNum(t.to) >= w.from && dayNum(t.from) <= w.to);
}

export function describeWindow(w: Window): string {
  return `${isoOf(w.from)} → ${isoOf(w.to)} (${fmtEs(w.from)} … ${fmtEs(w.to)}, starts ${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][weekday(w.from)]})`;
}

/**
 * Equality per cycle: for each full cycle of `cycleWeeks` weeks (counted from the schedule start) inside the
 * window, compare every group's D, N, A counts and counted hours. Shifts are attributed to the cycle in which
 * they start, so a night crossing the cycle boundary does not skew the comparison.
 */
export function cycleEquality(s: Schedule, w: Window, cycleWeeks?: number): CycleEquality | null {
  if (!cycleWeeks || cycleWeeks < 1) return null;
  const len = cycleWeeks * 7;
  const cycles: CycleRow[] = [];
  const first = Math.ceil((w.from - s.startDay) / len);
  for (let k = first; ; k++) {
    const a = s.startDay + k * len;
    const b = a + len - 1;
    if (b > w.to) break;
    const groups: Record<string, CycleGroupTotals> = {};
    for (const g of s.groups) {
      const t: CycleGroupTotals = { D: 0, N: 0, A: 0, hours: 0 };
      for (const blk of s.blocks[g]) {
        if (blk.day < a || blk.day > b) continue;
        t[blk.type]++;
        t.hours += (blk.end - blk.start) / 60;
      }
      groups[g] = t;
    }
    const col = (f: (t: CycleGroupTotals) => number) => Object.values(groups).map(f);
    const sp = (f: (t: CycleGroupTotals) => number) => range([Math.min(...col(f)), Math.max(...col(f))]);
    const spread = { D: sp((t) => t.D), N: sp((t) => t.N), A: sp((t) => t.A), hours: sp((t) => t.hours) };
    cycles.push({
      index: k + 1,
      from: isoOf(a),
      to: isoOf(b),
      groups,
      spread,
      equal: spread.D === 0 && spread.N === 0 && spread.A === 0 && spread.hours === 0,
    });
  }
  if (cycles.length === 0) return null;
  const equalCount = cycles.filter((c) => c.equal).length;
  return { weeks: cycleWeeks, cycles, equalCount, allEqual: equalCount === cycles.length };
}
