import { isoOf } from "./dates";
import { splitWeeks } from "./schedule";
import type { Schedule, Window } from "./types";

export interface WeekendFreeWeek {
  monday: string;
  group: string;
  /** Clock hours free in the 48 hours from Saturday 00:00 to Monday 00:00. */
  satSunHours: number;
  /** Clock hours free in the 48 hours from Friday 00:00 to Sunday 00:00. */
  friSatHours: number;
  /** Share of possible event start times that allow the whole event to fit outside shifts. */
  satSunAttendance: number;
  friSatAttendance: number;
}

/** Clock time outside shifts, merging overlaps and including the full shift span and overnight tails. */
function freeHours(s: Schedule, group: string, firstDay: number): number {
  const start = firstDay * 1440;
  const end = start + 48 * 60;
  const intervals = s.blocks[group].filter((b) => b.start < end && b.restEnd > start)
    .map((b) => [Math.max(start, b.start), Math.min(end, b.restEnd)] as const)
    .sort((a, b) => a[0] - b[0]);
  let occupied = 0;
  let cursor = start;
  for (const [a, b] of intervals) {
    if (b > cursor) occupied += b - Math.max(a, cursor);
    cursor = Math.max(cursor, b);
  }
  return (48 * 60 - occupied) / 60;
}

/** Uniform event starts that keep the entire event inside the two-day period. */
function attendance(s: Schedule, group: string, firstDay: number, duration: number): number {
  const start = firstDay * 1440;
  const lastStart = start + (48 - duration) * 60;
  const intervals = s.blocks[group]
    .filter((b) => b.start < lastStart + duration * 60 && b.restEnd > start)
    .map((b) => [Math.max(start, b.start - duration * 60), Math.min(lastStart, b.restEnd)] as const)
    .filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
  let blocked = 0;
  let cursor = start;
  for (const [a, b] of intervals) {
    if (b > cursor) blocked += b - Math.max(a, cursor);
    cursor = Math.max(cursor, b);
  }
  return 1 - blocked / (lastStart - start);
}

/** Complete Mon–Sun weeks only. Each pair is measured within the same week. */
export function weekendFreeWeeks(s: Schedule, window: Window, eventHours = 4): WeekendFreeWeek[] {
  if (!Number.isFinite(eventHours) || eventHours <= 0 || eventHours >= 48) throw new Error("Event duration must be greater than 0 and less than 48 hours.");
  return splitWeeks(window).complete.flatMap((m) => s.groups.map((group) => ({
    monday: isoOf(m), group,
    satSunHours: freeHours(s, group, m + 5),
    friSatHours: freeHours(s, group, m + 4),
    satSunAttendance: attendance(s, group, m + 5, eventHours),
    friSatAttendance: attendance(s, group, m + 4, eventHours),
  })));
}
