import { clampWindow } from "./schedule";
import type { Schedule, Window } from "./types";

/** Free (L) days in each complete window, advancing one calendar day at a time. */
export function rollingFreeDays(s: Schedule, group: string, range: Window, windowDays: number) {
  if (!Number.isInteger(windowDays) || windowDays < 1) throw new RangeError("Expected a positive window length in days");
  const { from, to } = clampWindow(s, range.from, range.to);
  const codes = s.codes[group];
  const counts: number[] = [];
  const frequencies = Array<number>(windowDays + 1).fill(0);
  const firstIndex = from - s.startDay;
  const lastIndex = to - s.startDay;
  let free = 0;
  for (let i = firstIndex; i <= lastIndex; i++) {
    if (codes[i] === "L") free++;
    if (i - firstIndex >= windowDays && codes[i - windowDays] === "L") free--;
    if (i - firstIndex >= windowDays - 1) {
      counts.push(free);
      frequencies[free]++;
    }
  }
  return { from, counts, frequencies };
}
