import { dayNum } from "@rotation/engine";
import type { Analysis } from "./analysis";

/** How far a proposal is from giving every group the same work. All hour figures are counted hours. */
export interface CycleQuality {
  /** Cycle length in weeks. */
  weeks: number;
  /** Full cycles inside the window. */
  count: number;
  /** Cycles where every group got exactly the same D, N, A and hours. */
  equal: number;
  /** A group's average counted hours in one cycle (the yardstick for percentages). */
  hoursPerCycle: number;
  /** Hours between the most and least loaded group, per cycle: average and worst. */
  gapAvg: number;
  gapMax: number;
  /** The same gaps as a share of `hoursPerCycle`. */
  gapAvgPct: number;
  gapMaxPct: number;
  /** The worst cycle, and which groups were the most and least loaded in it. */
  worst: { from: string; to: string; most: string; least: string } | null;
  /** Worst per-cycle spread in shift counts. */
  shiftGap: { D: number; N: number; A: number };
  /** Hours gap after adding up every full cycle: do the per-cycle gaps cancel out? */
  cumulativeGap: number;
  cumulativeMost: string | null;
  cumulativeLeast: string | null;
  /** cumulativeGap vs the sum of per-cycle gaps: "compensate", "partly" or "accumulate" (null when there is no gap). */
  trend: "compensate" | "partly" | "accumulate" | null;
  /** One gap value per cycle, for the strip chart. */
  perCycle: { from: string; to: string; gap: number; pct: number; equal: boolean }[];
  grade: Grade;
}

export type Grade = "identical" | "near" | "small" | "unequal";

export const GRADE_ES: Record<Grade, { label: string; status: "pass" | "warn" | "fail" }> = {
  identical: { label: "Idéntico", status: "pass" },
  near: { label: "Casi idéntico", status: "pass" },
  small: { label: "Diferencias pequeñas", status: "warn" },
  unequal: { label: "Desigual", status: "fail" },
};

/** Grade thresholds on the worst cycle's hours gap, as a share of a group's hours in a cycle. */
export const GRADE_LIMITS = { near: 0.015, small: 0.05 };

const extremes = (totals: Record<string, number>) => {
  const e = Object.entries(totals);
  if (!e.length) return { most: "", least: "", gap: 0 };
  let most = e[0], least = e[0];
  for (const x of e) {
    if (x[1] > most[1]) most = x;
    if (x[1] < least[1]) least = x;
  }
  return { most: most[0], least: least[0], gap: most[1] - least[1] };
};

export function cycleQuality(a: Analysis): CycleQuality | null {
  const c = a.metrics.cycles;
  if (!c || !c.cycles.length) return null;
  const groups = a.schedule.groups;
  const all = c.cycles.flatMap((x) => groups.map((g) => x.groups[g]?.hours ?? 0));
  const hoursPerCycle = all.reduce((s, v) => s + v, 0) / (all.length || 1);
  const pctOf = (h: number) => (hoursPerCycle > 0 ? h / hoursPerCycle : 0);

  const perCycle = c.cycles.map((x) => ({ from: x.from, to: x.to, gap: x.spread.hours, pct: pctOf(x.spread.hours), equal: x.equal }));
  const gaps = perCycle.map((x) => x.gap);
  const gapAvg = gaps.reduce((s, v) => s + v, 0) / gaps.length;
  const gapMax = Math.max(...gaps);
  const worstRow = c.cycles[gaps.indexOf(gapMax)];
  const w = extremes(Object.fromEntries(groups.map((g) => [g, worstRow.groups[g]?.hours ?? 0])));

  const cum: Record<string, number> = {};
  for (const x of c.cycles) for (const g of groups) cum[g] = (cum[g] ?? 0) + (x.groups[g]?.hours ?? 0);
  const ce = extremes(cum);
  const sumGaps = gaps.reduce((s, v) => s + v, 0);
  const trend = sumGaps === 0 ? null : ce.gap <= gapMax + 1e-9 ? "compensate" : ce.gap >= 0.5 * sumGaps ? "accumulate" : "partly";

  const gapMaxPct = pctOf(gapMax);
  const shiftGap = {
    D: Math.max(...c.cycles.map((x) => x.spread.D)),
    N: Math.max(...c.cycles.map((x) => x.spread.N)),
    A: Math.max(...c.cycles.map((x) => x.spread.A)),
  };
  const grade: Grade = c.allEqual ? "identical" : gapMaxPct <= GRADE_LIMITS.near && shiftGap.D <= 1 && shiftGap.N <= 1 ? "near" : gapMaxPct <= GRADE_LIMITS.small ? "small" : "unequal";

  return {
    weeks: c.weeks,
    count: c.cycles.length,
    equal: c.equalCount,
    hoursPerCycle,
    gapAvg,
    gapMax,
    gapAvgPct: pctOf(gapAvg),
    gapMaxPct,
    worst: gapMax > 0 ? { from: worstRow.from, to: worstRow.to, most: w.most, least: w.least } : null,
    shiftGap,
    cumulativeGap: ce.gap,
    cumulativeMost: ce.gap > 0 ? ce.most : null,
    cumulativeLeast: ce.gap > 0 ? ce.least : null,
    trend,
    perCycle,
    grade,
  };
}

/** Worst hours gap between groups in a complete calendar year inside the window (independent of the cycle). */
export function annualGap(a: Analysis): { gap: number; year: string; most: string; least: string; years: number } | null {
  const w = a.metrics.window;
  const groups = a.metrics.groups;
  if (!groups.length) return null;
  const years = Object.keys(groups[0].annualHours).filter((y) => dayNum(`${y}-01-01`) >= w.from && dayNum(`${y}-12-31`) <= w.to);
  let best: { gap: number; year: string; most: string; least: string } | null = null;
  for (const y of years) {
    const e = extremes(Object.fromEntries(groups.map((g) => [g.group, g.annualHours[y] ?? 0])));
    if (!best || e.gap > best.gap) best = { gap: e.gap, year: y, most: e.most, least: e.least };
  }
  return best ? { ...best, years: years.length } : null;
}

const h1 = (x: number) => `${Number(x.toFixed(1))} h`;
export const hoursEs = h1;
