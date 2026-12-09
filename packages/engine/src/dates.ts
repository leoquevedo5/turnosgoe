/**
 * Date helpers. The engine never uses local time zones: a date is an ISO string
 * "YYYY-MM-DD" or an integer "epoch day" (days since 1970-01-01). Times of day are
 * minutes since local midnight (America/El_Salvador has no DST).
 */
export const MS_DAY = 86_400_000;

export function dayNum(iso: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) throw new Error(`Invalid ISO date: "${iso}"`);
  return Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / MS_DAY);
}

export function isoOf(day: number): string {
  return new Date(day * MS_DAY).toISOString().slice(0, 10);
}

/** Monday = 0 … Sunday = 6. */
export function weekday(day: number): number {
  return (((day + 3) % 7) + 7) % 7;
}

export function isMonday(day: number): boolean {
  return weekday(day) === 0;
}

/** Monday on or before the given day. */
export function mondayOf(day: number): number {
  return day - weekday(day);
}

/** Index of the Monday-based week that contains the day (unique across the epoch). */
export function weekIndex(day: number): number {
  return Math.floor((day + 3) / 7);
}

export function yearOf(day: number): number {
  return new Date(day * MS_DAY).getUTCFullYear();
}

export function monthKey(day: number): string {
  return isoOf(day).slice(0, 7);
}

export function daysInMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

/** "08:00" → 480. */
export function hhmm(s: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (!m) throw new Error(`Invalid time: "${s}"`);
  return +m[1] * 60 + +m[2];
}

export function fmtHHMM(min: number): string {
  const m = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

export const ES_DAYS = ["LUN", "MAR", "MIÉ", "JUE", "VIE", "SÁB", "DOM"] as const;
export const ES_MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"] as const;

/** "2027-01-04" → "4-ene-27" (their sheet format). */
export function fmtEs(day: number): string {
  const d = new Date(day * MS_DAY);
  return `${d.getUTCDate()}-${ES_MONTHS[d.getUTCMonth()]}-${String(d.getUTCFullYear()).slice(2)}`;
}
