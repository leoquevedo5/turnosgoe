import { daysInMonth, hhmm, isoOf, monthKey } from "./dates";
import { clampWindow } from "./schedule";
import { trackedHolidays, type HolidayOptions } from "./holidays";
import type { Block, Schedule } from "./types";

/** El Salvador pay model. Every parameter is editable. Not legal advice: confirm with a labour lawyer. */
export interface PayParams {
  /** Monthly salary, USD. Hourly base = salary ÷ 30 ÷ 8. */
  salary: number;
  /** Night hours are [nightStart, nightEnd) on the clock (Art. 161). */
  nightStart: string;
  nightEnd: string;
  /** More than this many night hours makes a jornada a night jornada. */
  nightJornadaMinHours: number;
  ordinaryDayHours: number;
  ordinaryNightHours: number;
  nightSurcharge: number;
  otSurcharge: number;
  /**
   * Multiplier of an overtime night hour. Default 1 + OT + night = 2.25 (225%). FLAGGED: the Código de Trabajo sets the
   * night surcharge (Art. 168) and the overtime surcharge (Art. 169) separately and does not say how they combine; some
   * payrolls use 2.5.
   */
  otNightMultiplier: number;
  /**
   * Divisor of the daily salary that gives the base hour (Art. 142 B) 2): the hours of the ordinary jornada).
   * "jornada" (default): 8 for a day jornada, 7 for a night jornada (`ordinaryDayHours` / `ordinaryNightHours`), so every
   * surcharge in a night jornada is worth 8/7 base-hours per hour. "eight": always 8, the specification's original reading.
   */
  hourDivisor: "jornada" | "eight";
  /** Extra on every hour worked on a holiday date, as a fraction × the hour multiplier. */
  holidaySurcharge: number;
  /** Merge touching blocks of the same group into one jornada (default true). */
  mergeContinuous: boolean;
  /** Alternative reading for the baseline: pay each block as separate 8 h shifts. */
  separate8h: boolean;
  holidayOptions?: HolidayOptions;
}

export const DEFAULT_PAY: PayParams = {
  salary: 1018,
  nightStart: "19:00",
  nightEnd: "06:00",
  nightJornadaMinHours: 4,
  ordinaryDayHours: 8,
  ordinaryNightHours: 7,
  nightSurcharge: 0.25,
  otSurcharge: 1.0,
  otNightMultiplier: 2.25,
  hourDivisor: "jornada",
  holidaySurcharge: 1.0,
  mergeContinuous: true,
  separate8h: false,
};

export interface Jornada {
  group: string;
  start: number;
  end: number;
}

export interface PaySegment {
  day: number;
  hours: number;
  night: boolean;
  ordinary: boolean;
  multiplier: number;
  /** Extra pay in base-hours, excluding holiday surcharge. */
  extra: number;
  /** Holiday surcharge in base-hours. */
  holidayExtra: number;
  /** Value of one hour of this jornada in base-hours (8 ÷ the hour divisor): 1 by day, 8/7 by night by default. */
  hourValue: number;
}

/** What an extra-pay segment is paid for. */
export type PayPartId = "night" | "otDay" | "otNight" | "holiday";

/** Regular extra pay of a segment by cause: night premium (ordinary hours at night), overtime by day, overtime by night. */
export function segmentPart(seg: PaySegment): Exclude<PayPartId, "holiday"> {
  return seg.ordinary ? "night" : seg.night ? "otNight" : "otDay";
}

/** Pay figures are kept in base-hours of salary ÷ days ÷ BASE_DIVISOR (a day jornada's hour). */
export const BASE_DIVISOR = 8;

/** Value of one hour of a jornada in base-hours, from the hour divisor of Art. 142 B) 2). */
export function hourValueOf(nightJornada: boolean, p: PayParams): number {
  if (p.hourDivisor === "eight") return 1;
  const divisor = nightJornada ? p.ordinaryNightHours : p.ordinaryDayHours;
  return divisor > 0 ? BASE_DIVISOR / divisor : 1;
}

export interface JornadaPay {
  nightJornada: boolean;
  /** Value of one hour of this jornada in base-hours (see `hourValueOf`). */
  hourValue: number;
  hours: number;
  extra: number;
  holidayExtra: number;
  segments: PaySegment[];
}

/** Extra pay of one jornada in base-hours. `isHolidayDay` tells whether an epoch day is a holiday. */
export function jornadaPay(
  start: number,
  end: number,
  p: PayParams,
  isHolidayDay: (day: number) => boolean = () => false,
): JornadaPay {
  const ns = hhmm(p.nightStart);
  const ne = hhmm(p.nightEnd);
  const clock = (t: number) => ((t % 1440) + 1440) % 1440;
  const isNight = (t: number) => {
    const c = clock(t);
    return ns > ne ? c >= ns || c < ne : c >= ns && c < ne;
  };
  const bounds = [...new Set([ne, ns, 1440])].sort((a, b) => a - b);

  // classify the jornada by its night hours
  let nightMin = 0;
  for (let t = start; t < end; ) {
    const c = clock(t);
    const nb = bounds.find((b) => b > c) ?? 1440;
    const nx = Math.min(end, t + (nb - c));
    if (isNight(t)) nightMin += nx - t;
    t = nx;
  }
  const nightJornada = nightMin / 60 > p.nightJornadaMinHours;
  const ordEnd = start + (nightJornada ? p.ordinaryNightHours : p.ordinaryDayHours) * 60;
  const hourValue = hourValueOf(nightJornada, p);

  const segments: PaySegment[] = [];
  let extra = 0;
  let holidayExtra = 0;
  for (let t = start; t < end; ) {
    const c = clock(t);
    const nb = bounds.find((b) => b > c) ?? 1440;
    let nx = Math.min(end, t + (nb - c));
    if (t < ordEnd && ordEnd < nx) nx = ordEnd;
    const hours = (nx - t) / 60;
    const night = isNight(t);
    const ordinary = t < ordEnd;
    const multiplier = ordinary
      ? night
        ? 1 + p.nightSurcharge
        : 1
      : night
        ? p.otNightMultiplier
        : 1 + p.otSurcharge;
    const day = Math.floor(t / 1440);
    const e = (multiplier - (ordinary ? 1 : 0)) * hours * hourValue;
    const he = isHolidayDay(day) ? multiplier * p.holidaySurcharge * hours * hourValue : 0;
    extra += e;
    holidayExtra += he;
    segments.push({ day, hours, night, ordinary, multiplier, extra: e, holidayExtra: he, hourValue });
    t = nx;
  }
  return { nightJornada, hourValue, hours: (end - start) / 60, extra, holidayExtra, segments };
}

/** Turn a group's blocks into jornadas (merging touching blocks; optionally splitting into 8 h shifts). Admin days are skipped. */
export function jornadasOf(blocks: Block[], p: PayParams): Jornada[] {
  const rot = blocks.filter((b) => b.type !== "A").sort((a, b) => a.start - b.start);
  let list: Jornada[] = rot.map((b) => ({ group: b.group, start: b.start, end: b.end }));
  if (p.mergeContinuous) {
    const merged: Jornada[] = [];
    for (const j of list) {
      const last = merged[merged.length - 1];
      if (last && last.end === j.start) last.end = j.end;
      else merged.push({ ...j });
    }
    list = merged;
  }
  if (p.separate8h) {
    const out: Jornada[] = [];
    for (const j of list) {
      for (let t = j.start; t < j.end; t += 480) out.push({ group: j.group, start: t, end: Math.min(j.end, t + 480) });
    }
    list = out;
  }
  return list;
}

export interface ShiftPayRow {
  label: string;
  hours: number;
  nightJornada: boolean;
  /** Extra pay in base-hours (no holiday). */
  extra: number;
}

/** Per-shift split of the extra pay for the schedule's shift types (and the 16 h baseline night as one or two jornadas). */
export function perShiftPay(s: Schedule, p: PayParams = DEFAULT_PAY): ShiftPayRow[] {
  const rows: ShiftPayRow[] = [];
  for (const code of ["D", "N"] as const) {
    const def = s.shiftTypes[code];
    const start = hhmm(def.start);
    const end = start + def.hours * 60;
    const parts = p.separate8h && def.hours > 8 ? Array.from({ length: Math.ceil(def.hours / 8) }, (_, i) => [start + i * 480, Math.min(end, start + (i + 1) * 480)]) : [[start, end]];
    let extra = 0;
    let night = false;
    for (const [a, b] of parts) {
      const j = jornadaPay(a, b, p);
      extra += j.extra;
      night = night || j.nightJornada;
    }
    rows.push({ label: `${code} ${def.start} (${def.hours} h)`, hours: def.hours, nightJornada: night, extra });
  }
  return rows;
}

export interface PayCell {
  /** Extra base-hours excluding holiday surcharge (= night + otDay + otNight). */
  regular: number;
  /** Regular extra split by cause, base-hours. */
  night: number;
  otDay: number;
  otNight: number;
  /** Holiday surcharge base-hours. */
  holiday: number;
  days: number;
}

export interface PayMonthly {
  months: string[];
  /** group → month → cell. */
  cells: Record<string, Record<string, PayCell>>;
  /** group → month → whether the group was on admin for most of the month. */
  adminMonth: Record<string, Record<string, boolean>>;
}

/** Extra pay (base-hours) per group per calendar month inside the window. Only complete months are included by default. */
export function payMonthly(
  s: Schedule,
  p: PayParams = DEFAULT_PAY,
  from?: number,
  to?: number,
  completeMonthsOnly = true,
): PayMonthly {
  const w = clampWindow(s, from, to);
  const years = [...new Set([...Array(w.to - w.from + 1).keys()].map((i) => +isoOf(w.from + i).slice(0, 4)))];
  const hol = new Set(trackedHolidays(years, p.holidayOptions).filter((h) => h.legal).map((h) => h.day));
  const months: string[] = [];
  const dayCount: Record<string, number> = {};
  for (let d = w.from; d <= w.to; d++) {
    const k = monthKey(d);
    if (!dayCount[k]) months.push(k);
    dayCount[k] = (dayCount[k] ?? 0) + 1;
  }
  const full = (k: string) => dayCount[k] === daysInMonth(+k.slice(0, 4), +k.slice(5));
  const keep = completeMonthsOnly ? months.filter(full) : months;

  const cells: PayMonthly["cells"] = {};
  const adminMonth: PayMonthly["adminMonth"] = {};
  for (const g of s.groups) {
    cells[g] = {};
    adminMonth[g] = {};
    const adminDays: Record<string, number> = {};
    for (const k of keep) cells[g][k] = { regular: 0, night: 0, otDay: 0, otNight: 0, holiday: 0, days: dayCount[k] };
    for (const j of jornadasOf(s.blocks[g], p)) {
      const jp = jornadaPay(j.start, j.end, p, (d) => hol.has(d));
      for (const seg of jp.segments) {
        if (seg.day < w.from || seg.day > w.to) continue;
        const cell = cells[g][monthKey(seg.day)];
        if (!cell) continue;
        cell.regular += seg.extra;
        cell[segmentPart(seg)] += seg.extra;
        cell.holiday += seg.holidayExtra;
      }
    }
    for (let d = w.from; d <= w.to; d++) {
      if (s.codes[g][d - s.startDay] === "A") adminDays[monthKey(d)] = (adminDays[monthKey(d)] ?? 0) + 1;
    }
    for (const k of keep) adminMonth[g][k] = (adminDays[k] ?? 0) >= 10;
  }
  return { months: keep, cells, adminMonth };
}

/** Extra pay as a % of salary for a period: extra base-hours ÷ (days × 8). */
export const pctOfSalary = (extraHours: number, days: number) => extraHours / (days * BASE_DIVISOR);

export interface ApproachResult {
  id: string;
  name: string;
  /** Spread of the monthly % across group-months (fractions of salary). */
  min: number;
  avg: number;
  max: number;
}

/** Average monthly extra pay as a fraction of salary, split by cause; the parts add up to `total` (approach 1, the flat average). */
export interface PayBreakdown {
  night: number;
  otDay: number;
  otNight: number;
  holiday: number;
  total: number;
}

/** Share of salary per month by cause, averaged over every group-month (weighted by days, like the flat average). */
export function payBreakdown(m: PayMonthly): PayBreakdown {
  const sum = { night: 0, otDay: 0, otNight: 0, holiday: 0 };
  let base = 0;
  for (const g of Object.keys(m.cells)) {
    for (const k of m.months) {
      const c = m.cells[g][k];
      sum.night += c.night;
      sum.otDay += c.otDay;
      sum.otNight += c.otNight;
      sum.holiday += c.holiday;
      base += c.days * 8;
    }
  }
  const f = (x: number) => (base ? x / base : 0);
  const out = { night: f(sum.night), otDay: f(sum.otDay), otNight: f(sum.otNight), holiday: f(sum.holiday) };
  return { ...out, total: out.night + out.otDay + out.otNight + out.holiday };
}

export interface PayApproaches {
  approaches: ApproachResult[];
  /** Mean regular (non-holiday) % over all group-months, admin months included. */
  flatRegularAll: number;
  /** Mean regular % over rotation (non-admin) months only. */
  flatRegularRotation: number;
}

/** The five pay approaches of the spec, compared over group-months. Interpretations are documented in the README. */
export function payApproaches(m: PayMonthly): PayApproaches {
  type Row = { reg: number; hol: number; admin: boolean };
  const rows: Row[] = [];
  let sumTotal = 0;
  let sumBase = 0;
  for (const g of Object.keys(m.cells)) {
    for (const k of m.months) {
      const c = m.cells[g][k];
      const base = c.days * 8;
      rows.push({ reg: c.regular / base, hol: c.holiday / base, admin: m.adminMonth[g][k] });
      sumTotal += c.regular + c.holiday;
      sumBase += base;
    }
  }
  const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const stat = (id: string, name: string, f: (r: Row) => number): ApproachResult => {
    const v = rows.map(f);
    return { id, name, min: Math.min(...v), avg: mean(v), max: Math.max(...v) };
  };
  const flatAll = mean(rows.map((r) => r.reg));
  const flatRot = mean(rows.filter((r) => !r.admin).map((r) => r.reg));
  const asWorked = rows.map((r) => r.reg + r.hol);
  const flatAvg = sumBase ? sumTotal / sumBase : 0;
  return {
    flatRegularAll: flatAll,
    flatRegularRotation: flatRot,
    approaches: [
      stat("flat", "1. Flat average (everyone, every month)", () => flatAvg),
      stat("worked", "2. As worked (per period)", (r) => r.reg + r.hol),
      stat("rotation", "3. Flat in rotation months, none in admin months, holidays as worked", (r) => (r.admin ? 0 : flatRot) + r.hol),
      stat("hybrid", "4. Hybrid: flat OT + night, holidays as worked", (r) => flatAll + r.hol),
      stat("compliant", "5. Compliant flat: max of the as-worked periods", () => Math.max(...asWorked)),
    ],
  };
}

export interface BenefitsParams {
  /** Days paid vs the legal minimum, per benefit. */
  items: { name: string; paid: number; legalMin: number }[];
  /** Current flat monthly extra the staff receive. */
  currentFlat: number;
}

export const DEFAULT_BENEFITS: BenefitsParams = {
  items: [
    { name: "Aguinaldo (30 días frente al mínimo de 15; 19 o 21 según antigüedad)", paid: 30, legalMin: 15 },
    { name: "Bono de junio (30 d vs 0)", paid: 30, legalMin: 0 },
    { name: "Extra por vacaciones sobre el salario mensual (20 días frente a 4,5: 30 % de 15 días)", paid: 20, legalMin: 4.5 },
  ],
  currentFlat: 0.1,
};

/** Benefits-offset what-if: only the part above the legal minimum counts. */
export function benefitsOffset(flatPct: number, b: BenefitsParams = DEFAULT_BENEFITS) {
  const daysAbove = b.items.reduce((a, i) => a + (i.paid - i.legalMin), 0);
  const offsetPct = daysAbove / 30 / 12;
  const net = flatPct - offsetPct;
  return { daysAbove, offsetPct, netFlatPct: net, gapVsCurrent: net - b.currentFlat };
}

/** Flags that are shown, never blocking. */
export const PAY_FLAGS = [
  "Night overtime is paid at 225% (100% overtime + 25% night on the base hour). The Código de Trabajo sets both surcharges (Arts. 168 and 169) but not how they combine; 250% is the other common reading.",
  "In a night jornada the base hour is the daily salary ÷ 7, the hours of the ordinary night jornada (Art. 142 B) 2) with Art. 161); by day it is ÷ 8. Which divisor applies to a group that rotates between day and night jornadas is still a question for the lawyer.",
  "Overtime is meant to be occasional: a permanent 12 h rotation relies on it structurally.",
  "Special schedules may need approval from the Dirección General de Trabajo.",
  "Working the weekly rest day adds at least 50% plus a compensatory day.",
  "These readings of the Código de Trabajo are not legal advice; confirm with a labour lawyer.",
];
