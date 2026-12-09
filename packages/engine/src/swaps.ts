import { DEFAULT_RULES } from "./defaults";
import { dayNum, isoOf } from "./dates";
import { countsAsWorking, trackedHolidays, type HolidayOptions } from "./holidays";
import { computeMetrics, defaultYears } from "./metrics";
import { clampWindow } from "./schedule";
import { applyTrade, tradeIsValid, type Trade } from "./trades";
import type { Override, RulesConfig, Schedule } from "./types";

export interface SwapOptions {
  /** Holiday years to process, in order. Default: the schedule's default years. */
  years?: number[];
  from?: string;
  to?: string;
  /** Search ± this many days for the return date (default 14). */
  window?: number;
  rules?: RulesConfig;
  /** Allow a 44 h week, but only in swap weeks. */
  allow44h?: boolean;
  /** Allow a week with a single free day, but only in swap weeks. */
  allow1Free?: boolean;
  holidays?: HolidayOptions;
}

export interface PlannedSwap {
  year: number;
  holiday: string;
  name: string;
  date: string;
  trade: Trade;
}

export interface RemainingRepeat {
  year: number;
  holiday: string;
  name: string;
  date: string;
  group: string;
}

export interface SwapPlan {
  swaps: PlannedSwap[];
  perYear: Record<number, number>;
  /** Repeats that no valid swap could remove. */
  remaining: RemainingRepeat[];
  before: { repeats: number; maxStreak: number; streaks3: number };
  after: { repeats: number; maxStreak: number; streaks3: number };
  /** The swaps as schedule overrides (4 per swap), ready for `Proposal.overrides`. */
  overrides: Override[];
  schedule: Schedule;
}

/**
 * Plan like-for-like swaps year by year. Where a group works the same holiday as the year before,
 * look for a group that did not work it last year who is free that day, and who gives back a shift
 * of the same type on a non-holiday date within ± `window` days when the first group is free. Every
 * rule must still hold for both people (relaxed only in swap weeks if asked).
 */
export function planHolidaySwaps(s: Schedule, opts: SwapOptions = {}): SwapPlan {
  const w = clampWindow(s, opts.from ? dayNum(opts.from) : undefined, opts.to ? dayNum(opts.to) : undefined);
  const years = opts.years ?? defaultYears(w);
  const win = opts.window ?? 14;
  const base = opts.rules ?? DEFAULT_RULES;
  const rules: RulesConfig = {
    ...base,
    weeklyCap: opts.allow44h ? Math.max(base.weeklyCap, 44) : base.weeklyCap,
    minFreeDays: opts.allow1Free ? Math.min(base.minFreeDays, 1) : base.minFreeDays,
  };

  const hol = trackedHolidays(years, opts.holidays).filter((h) => h.day >= w.from && h.day <= w.to);
  const holidayDays = new Set(hol.map((h) => h.day));
  const byYear = new Map<number, typeof hol>();
  for (const h of hol) byYear.set(h.year, [...(byYear.get(h.year) ?? []), h]);

  const before = computeMetrics(s, { from: isoOf(w.from), to: isoOf(w.to), years, holidays: opts.holidays }).fairness;
  let cur = s;
  const swaps: PlannedSwap[] = [];
  const remaining: RemainingRepeat[] = [];
  const perYear: Record<number, number> = {};
  const holidayCount = new Map<string, number>(s.groups.map((g) => [g, 0]));
  const prev = new Map<string, { year: number; shifts: Map<string, string> }>();

  const workersOn = (sched: Schedule, day: number) =>
    sched.groups.filter((g) => {
      const c = sched.raw[g][day - sched.startDay];
      return c === "D" || c === "N";
    });

  for (const y of [...years].sort((a, b) => a - b)) {
    perYear[y] = 0;
    for (const h of byYear.get(y) ?? []) {
      const previous = prev.get(h.key);
      const last = previous?.year === y - 1 ? previous.shifts : new Map<string, string>();
      for (const g of workersOn(cur, h.day)) {
        const type = cur.raw[g][h.day - cur.startDay] as "D" | "N";
        if (!countsAsWorking(h.legal, type, opts.holidays) || !last.has(g) || (opts.holidays?.sameShiftRepeats !== false && last.get(g) !== type)) continue;
        let best: { trade: Trade; cost: [number, number] } | null = null;
        for (const p of cur.groups) {
          if (p === g || (last.has(p) && (opts.holidays?.sameShiftRepeats === false || last.get(p) === type)) || cur.codes[p][h.day - cur.startDay] !== "L") continue;
          for (let j = Math.max(w.from, h.day - win); j <= Math.min(w.to, h.day + win); j++) {
            if (j === h.day || holidayDays.has(j)) continue;
            if (cur.raw[p][j - cur.startDay] !== type || cur.codes[g][j - cur.startDay] !== "L") continue;
            const cost: [number, number] = [Math.abs(j - h.day), holidayCount.get(p) ?? 0];
            if (best && (cost[0] > best.cost[0] || (cost[0] === best.cost[0] && cost[1] >= best.cost[1]))) continue;
            const trade: Trade = { group: g, partner: p, type, give: isoOf(h.day), take: isoOf(j) };
            if (tradeIsValid(cur, trade, rules)) best = { trade, cost };
          }
        }
        if (best) {
          cur = applyTrade(cur, best.trade);
          swaps.push({ year: y, holiday: h.key, name: h.name, date: h.date, trade: best.trade });
          perYear[y]++;
        } else {
          remaining.push({ year: y, holiday: h.key, name: h.name, date: h.date, group: g });
        }
      }
      const now = new Set(workersOn(cur, h.day));
      prev.set(h.key, { year: y, shifts: new Map([...now].filter((g) => countsAsWorking(h.legal, cur.raw[g][h.day - cur.startDay], opts.holidays)).map((g) => [g, cur.raw[g][h.day - cur.startDay]])) });
      if (h.legal) for (const g of now) holidayCount.set(g, (holidayCount.get(g) ?? 0) + 1);
    }
  }

  const after = computeMetrics(cur, { from: isoOf(w.from), to: isoOf(w.to), years, holidays: opts.holidays }).fairness;
  const overrides: Override[] = swaps.flatMap(({ trade: t }) => [
    { date: t.give, group: t.group, code: "L" as const },
    { date: t.give, group: t.partner, code: t.type },
    { date: t.take, group: t.partner, code: "L" as const },
    { date: t.take, group: t.group, code: t.type },
  ]);
  const pick = (f: typeof before) => ({ repeats: f.repeats, maxStreak: f.maxStreak, streaks3: f.streaks3 });
  return { swaps, perYear, remaining, before: pick(before), after: pick(after), overrides, schedule: cur };
}
