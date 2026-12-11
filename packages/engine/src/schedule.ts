import { hhmm, weekday } from "./dates";
import type { Block, DayCode, Schedule, ScheduleMeta, ShiftCode, ShiftTypes, Window } from "./types";

export function typeSpan(t: { hours: number; span?: number }): number {
  return t.span ?? t.hours;
}

/** True when a shift of this type starting on day d ends after midnight (spills into d+1). */
export function crossesMidnight(def: { start: string; hours: number }): boolean {
  return hhmm(def.start) + def.hours * 60 > 1440;
}

/**
 * Build blocks, worked-minutes-per-day and derived L/O codes from raw start codes.
 * `raw[g][i]` ∈ {"", "D", "N", "A"} for day `startDay + i`.
 */
export function buildSchedule(
  groups: string[],
  startDay: number,
  raw: Record<string, string[]>,
  shiftTypes: ShiftTypes,
  meta: ScheduleMeta,
): Schedule {
  const n = raw[groups[0]]?.length ?? 0;
  const codes: Record<string, DayCode[]> = {};
  const blocks: Record<string, Block[]> = {};
  const minutes: Record<string, number[]> = {};

  for (const g of groups) {
    const mins = new Array<number>(n + 3).fill(0);
    const bl: Block[] = [];
    for (let i = 0; i < n; i++) {
      const c = raw[g][i];
      if (c !== "D" && c !== "N" && c !== "A") continue;
      const def = shiftTypes[c as ShiftCode];
      const day = startDay + i;
      const start = day * 1440 + hhmm(def.start);
      const end = start + Math.round(def.hours * 60);
      const restEnd = start + Math.round(typeSpan(def) * 60);
      bl.push({ group: g, type: c as ShiftCode, day, start, end, restEnd });
      // distribute counted minutes across the calendar days they fall in
      for (let d = Math.floor(start / 1440); d <= Math.floor((end - 1) / 1440); d++) {
        const lo = Math.max(start, d * 1440);
        const hi = Math.min(end, (d + 1) * 1440);
        const idx = d - startDay;
        if (idx >= 0 && idx < mins.length) mins[idx] += hi - lo;
      }
    }
    blocks[g] = bl;
    minutes[g] = mins;
    const dc: DayCode[] = new Array(n);
    for (let i = 0; i < n; i++) {
      const c = raw[g][i];
      dc[i] = c === "D" || c === "N" || c === "A" ? c : mins[i] > 0 ? "O" : "L";
    }
    codes[g] = dc;
  }
  return { groups, startDay, endDay: startDay + n - 1, shiftTypes, raw, codes, blocks, minutes, meta };
}

/** A rotation-only view of a generated schedule. Rebuild clock hours and night tails from D/N duty. */
export function withoutAdministrativeWork(s: Schedule): Schedule {
  const { groups, startDay, shiftTypes, meta } = s;
  const hasAdmin = meta.adminEnabled || meta.stints.length || meta.handovers.length ||
    groups.some((group) => s.blocks[group].some((block) => block.type === "A"));
  if (!hasAdmin) return s;
  const raw = Object.fromEntries(groups.map((group) => [
    group,
    s.raw[group].map((code) => code === "A" ? "" : code),
  ]));
  return buildSchedule(groups, startDay, raw, shiftTypes, {
    ...meta,
    adminEnabled: false,
    stints: [],
    handovers: [],
  });
}

export function clampWindow(s: Schedule, from?: number, to?: number): Window {
  return { from: Math.max(s.startDay, from ?? s.startDay), to: Math.min(s.endDay, to ?? s.endDay) };
}

export interface WeekSplit {
  /** Epoch-day Mondays of weeks fully inside the window. */
  complete: number[];
  partial: { start: number; end: number; days: number }[];
}

export function splitWeeks(w: Window): WeekSplit {
  const first = w.from + ((7 - weekday(w.from)) % 7);
  const complete: number[] = [];
  let m = first;
  while (m + 6 <= w.to) {
    complete.push(m);
    m += 7;
  }
  const partial: WeekSplit["partial"] = [];
  if (first > w.from) {
    const end = Math.min(first - 1, w.to);
    partial.push({ start: w.from, end, days: end - w.from + 1 });
  }
  const lastEnd = complete.length ? complete[complete.length - 1] + 6 : first - 1;
  if (complete.length && lastEnd < w.to) partial.push({ start: lastEnd + 1, end: w.to, days: w.to - lastEnd });
  return { complete, partial };
}

export function weekMinutes(s: Schedule, g: string, monday: number): number {
  const i0 = monday - s.startDay;
  let t = 0;
  for (let i = 0; i < 7; i++) t += s.minutes[g][i0 + i] ?? 0;
  return t;
}

export function codeAt(s: Schedule, g: string, day: number): DayCode | undefined {
  return s.codes[g][day - s.startDay];
}
