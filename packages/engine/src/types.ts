/** Shift codes that start a shift or admin day. */
export type ShiftCode = "D" | "N" | "A";
/** Derived day codes: L = 0 worked clock hours; O = no shift starts but >0 hours worked (night tail). */
export type DayCode = ShiftCode | "L" | "O";

export interface ShiftTypeDef {
  /** Local start time "HH:MM". */
  start: string;
  /** Counted (paid / cap) hours. Hours are counted over [start, start + hours]. */
  hours: number;
  /** Clock duration used for rest computations. Defaults to `hours` (admin default: 9 → 08:00–17:00). */
  span?: number;
}
export type ShiftTypes = Record<ShiftCode, ShiftTypeDef>;

export type HandoverPolicy = "skipMondayAfterNight" | "returningCoversSunday";

export type StintPlan =
  | { type: "fixed"; first: number; length: number }
  /** Lengths in order; the last one repeats once the list is exhausted. */
  | { type: "list"; lengths: number[] }
  /** Lengths repeated cyclically. */
  | { type: "periodic"; lengths: number[] }
  /**
   * Changeovers on calendar dates, possibly mid-week. `day` is the day of the month (clamped to the month's
   * length), repeated every `everyMonths` months (default 1). `first` pins the first changeover date.
   */
  | { type: "monthly"; day: number; everyMonths?: number; first?: string }
  /** Changeovers on explicit ISO dates. */
  | { type: "dates"; dates: string[] };

/**
 * A "line": one P-week sequence that every group follows, each starting at its own week offset.
 * Group g on calendar week w does line week (w + offset[g]) mod P. A week is 7 codes, or "A" for an
 * admin week (Mon–Fri admin, Sat/Sun free). Coverage is a property of the generated calendar, not of
 * the individual columns.
 */
export interface LineConfig {
  weeks: string[];
  /** Group → week offset. Default: position in the admin order × stint length. */
  offsets?: Record<string, number>;
  /** Spacing used for the default offsets. Default: length of the first run of admin weeks, else P ÷ groups. */
  stintLength?: number;
}

export interface AdminConfig {
  enabled: boolean;
  /** Admin order, e.g. "ABDEC". Defaults to the group order. */
  order?: string;
  stints?: StintPlan;
  handover?: HandoverPolicy;
  /** Embedded admin model: all groups rotate and `A` codes live inside the pattern rows. */
  embedded?: boolean;
}

export interface Adjustment {
  year: number;
  /** Added to the cumulative row offset from the week after `monday`. */
  delta: number;
  /** The Monday (ISO) whose week is replaced by `codes`. */
  monday: string;
  /** Explicit 7-code week per group. */
  codes: Record<string, string>;
}

export interface Override {
  date: string;
  group: string;
  code: DayCode;
}

export type ProposalStatus = "recommended" | "backup" | "draft";

export interface Proposal {
  id: string;
  name: string;
  status?: ProposalStatus;
  notes?: string;
  /** Group letters, e.g. "ABCDE" (a string[] is accepted too). */
  groups: string | string[];
  /** R rows of 7 codes (Mon..Sun). */
  rows: string[];
  shiftTypes?: Partial<ShiftTypes>;
  /** A Monday. Default 2027-01-04. */
  startDate?: string;
  initialAdmin?: string;
  /** Group → rotation slot at week 0. */
  initialSlots?: Record<string, number>;
  admin: AdminConfig;
  adjustments?: Adjustment[];
  overrides?: Override[];
  /** Explicit (date, group, code) entries applied on top of the generated base. */
  explicit?: Override[];
  /** Line generator: one P-week sequence, each group at its own offset. `rows` is ignored (use []). */
  line?: LineConfig;
  /**
   * First date with real data. Imported sheets start one prelude week earlier to hold the night tails
   * of shifts that began before the sheet; tools should default their window to start here.
   */
  analysisFrom?: string;
}

export interface Block {
  group: string;
  type: ShiftCode;
  /** Epoch day on which the shift starts. */
  day: number;
  /** Absolute minutes since epoch midnight. */
  start: number;
  /** End of counted hours. */
  end: number;
  /** End of the clock span, used for rest. */
  restEnd: number;
}

export interface Handover {
  /** Index of the changeover week (0 = first week of the schedule). */
  week: number;
  /** ISO date of the changeover (a Monday for whole-week stints, any day for calendar-date stints). */
  date: string;
  /** Weekday of the changeover: Monday = 0 … Sunday = 6. */
  weekday: number;
  /** Group leaving the rotation to go on admin. */
  out: string;
  /** Returning admin group taking over `out`'s slot. */
  in: string;
  slot: number;
  /** Outgoing group's Sunday (pattern) code the week before: L / O / N / D. */
  outSunday: string;
  /** The incoming admin group's first admin day was skipped because it comes off a night (name kept for history: usually a Monday). */
  mondaySkipped: boolean;
  /** Set when the outgoing group's Sunday day shift leads to a 12 h rest before admin. */
  shortRest: boolean;
  /** Policy `returningCoversSunday`: who worked the outgoing group's Sunday shift. */
  sundayCoveredBy?: string;
}

export interface Stint {
  group: string;
  fromWeek: number;
  /** Inclusive. */
  toWeek: number;
  from: string;
  to: string;
  /** Length in weeks (fractional when a stint starts or ends mid-week). */
  weeks: number;
  /** Day indices relative to the schedule start (inclusive). */
  fromDay: number;
  toDay: number;
  /** Weekday of the first admin day: "Mon" normally, "Tue" when the Monday was skipped. */
  startsOn: string;
}

export interface ScheduleMeta {
  handovers: Handover[];
  stints: Stint[];
  /** Embedded model: epoch-day Mondays of adjustment weeks. */
  adjustmentWeeks: string[];
  /** Whether a separate admin group exists (drives the admin-coverage check). */
  adminEnabled: boolean;
  /** Length in weeks after which the whole arrangement repeats (line: P). Used for the per-cycle equality check. */
  cycleWeeks?: number;
}

export interface Schedule {
  groups: string[];
  /** First generated epoch day (a Monday). */
  startDay: number;
  /** Last generated epoch day (a Sunday). */
  endDay: number;
  shiftTypes: ShiftTypes;
  /** Source codes: "", "D", "N" or "A" per day (index = day - startDay). */
  raw: Record<string, string[]>;
  /** Derived day codes D/N/A/L/O per day. */
  codes: Record<string, DayCode[]>;
  blocks: Record<string, Block[]>;
  /** Worked minutes per calendar day (index = day - startDay). */
  minutes: Record<string, number[]>;
  meta: ScheduleMeta;
}

export interface RulesConfig {
  weeklyCap: number;
  minFreeDays: number;
  restAfterNight: number;
  restDefault: number;
  /** Short-rest exceptions between non-night shifts. Each one found is counted and reported. */
  shortRests: Record<"D>D" | "D>A" | "A>D", { allowed: boolean; hours: number }>;
  checkAdminCoverage: boolean;
  /** Report weeks with no consecutive pair of L days as warnings. */
  preferConsecutiveFree: boolean;
  /** Include partial weeks at the edges of the window in weekly checks. */
  includePartialWeeks: boolean;
  /**
   * Most consecutive work days (days that are not L: any day with worked hours, a post-night `O` morning included)
   * a group may work. Unset or null = not enforced; the longest run is still reported.
   */
  maxConsecutiveWorkDays?: number | null;
  /**
   * Most consecutive complete weeks in which a group has no free day on the weekend (neither Saturday nor Sunday is L).
   * Unset or null = not enforced; the longest run is still reported.
   */
  maxWeeksWithoutFreeWeekendDay?: number | null;
}

export interface Window {
  /** Epoch days, inclusive. */
  from: number;
  to: number;
}
