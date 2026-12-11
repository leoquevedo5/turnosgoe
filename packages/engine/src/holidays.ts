import { dayNum, isoOf, yearOf } from "./dates";
import { clampWindow } from "./schedule";
import type { Schedule, Window } from "./types";

/** Easter Sunday, anonymous Gregorian algorithm. Returns [month1, day]. */
export function easter(year: number): [number, number] {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return [month, day];
}

export function easterDay(year: number): number {
  const [m, d] = easter(year);
  return dayNum(`${year}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
}

export interface HolidayDef {
  key: string;
  name: string;
  year: number;
  /** Epoch day. */
  day: number;
  date: string;
  legal: boolean;
}

export interface HolidayOptions {
  /** 3 and 5 Aug, San Salvador district. Off by default. */
  sanSalvador?: boolean;
  /**
   * 24 and 31 Dec: only a NIGHT shift counts as "working" the date, both for the same group working both dates in one year
   * and for the same group working the same date in consecutive years. A day shift on either date is never flagged.
   * Default true. Set false for the specification's reading (any D or N), which the golden figures use.
   */
  eveNightsOnly?: boolean;
  /** Set false only to reproduce historical results that combined day and night shifts. Default true. */
  sameShiftRepeats?: boolean;
}

/** True when a D/N shift of `code` on holiday date `key` counts as working it under these options. */
export function countsAsWorking(legal: boolean, code: string | undefined, opts: HolidayOptions = {}): boolean {
  if (code !== "D" && code !== "N") return false;
  if (legal || opts.eveNightsOnly === false) return true;
  return code === "N";
}

const FIXED: { key: string; name: string; md: string; opt?: "ss" }[] = [
  { key: "ano-nuevo", name: "Año Nuevo", md: "01-01" },
  { key: "trabajo", name: "Día del Trabajo", md: "05-01" },
  { key: "madres", name: "Día de la Madre", md: "05-10" },
  { key: "padre", name: "Día del Padre", md: "06-17" },
  { key: "salvador-3ago", name: "Fiestas Agostinas (3 ago)", md: "08-03", opt: "ss" },
  { key: "salvador-5ago", name: "Fiestas Agostinas (5 ago)", md: "08-05", opt: "ss" },
  { key: "salvador", name: "Divino Salvador del Mundo", md: "08-06" },
  { key: "independencia", name: "Independencia", md: "09-15" },
  { key: "difuntos", name: "Día de Difuntos", md: "11-02" },
  { key: "navidad", name: "Navidad", md: "12-25" },
];

/** Legal paid holidays (Código de Trabajo Art. 190) for a year, in date order. */
export function legalHolidays(year: number, opts: HolidayOptions = {}): HolidayDef[] {
  const out: HolidayDef[] = [];
  for (const f of FIXED) {
    if (f.opt === "ss" && !opts.sanSalvador) continue;
    const day = dayNum(`${year}-${f.md}`);
    out.push({ key: f.key, name: f.name, year, day, date: isoOf(day), legal: true });
  }
  const e = easterDay(year);
  const sem: [string, string, number][] = [
    ["jueves-santo", "Jueves Santo", -3],
    ["viernes-santo", "Viernes Santo", -2],
    ["sabado-santo", "Sábado Santo", -1],
  ];
  for (const [key, name, off] of sem) out.push({ key, name, year, day: e + off, date: isoOf(e + off), legal: true });
  return out.sort((a, b) => a.day - b.day);
}

/** 24 and 31 Dec: culturally important, tracked but not legal holidays. */
export function eveHolidays(year: number): HolidayDef[] {
  return [
    { key: "nochebuena", name: "Nochebuena (24 dic)", md: "12-24" },
    { key: "nochevieja", name: "Nochevieja (31 dic)", md: "12-31" },
  ].map((h) => {
    const day = dayNum(`${year}-${h.md}`);
    return { key: h.key, name: h.name, year, day, date: isoOf(day), legal: false };
  });
}

/** Legal holidays + 24/31 Dec for a set of years. */
export function trackedHolidays(years: number[], opts: HolidayOptions = {}): HolidayDef[] {
  return years.flatMap((y) => [...legalHolidays(y, opts), ...eveHolidays(y)]).sort((a, b) => a.day - b.day);
}

export function priorityHoliday(key: string): boolean {
  return key === "nochebuena" || key === "nochevieja" || key === "ano-nuevo";
}

/** Shift starts within the selected dates, including priority holidays in partial calendar years. */
export function priorityHolidayShifts(s: Schedule, range: Window) {
  const { from, to } = clampWindow(s, range.from, range.to);
  const years: number[] = [];
  for (let year = yearOf(from); year <= yearOf(to); year++) years.push(year);
  const holidays = trackedHolidays(years).filter((h) => priorityHoliday(h.key) && h.day >= from && h.day <= to);
  return s.groups.map((group) => {
    let day = 0;
    let night = 0;
    let eveNights = 0;
    for (const holiday of holidays) {
      const shift = s.raw[group][holiday.day - s.startDay];
      if (!countsAsWorking(holiday.legal, shift)) continue;
      if (shift === "D") day++;
      if (shift === "N") {
        night++;
        if (!holiday.legal) eveNights++;
      }
    }
    return { group, day, night, eveNights };
  });
}

/** Keys of the tracked dates in display order (11 legal + 2 eves = 13). */
export function trackedKeys(opts: HolidayOptions = {}): { key: string; name: string; legal: boolean }[] {
  const y = 2027;
  const seen = new Map<string, { key: string; name: string; legal: boolean }>();
  for (const h of trackedHolidays([y], opts)) seen.set(h.key, { key: h.key, name: h.name, legal: h.legal });
  return [...seen.values()];
}
