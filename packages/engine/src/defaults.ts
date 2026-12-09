import type { RulesConfig, ShiftTypes } from "./types";

/** The 12 h design. */
export const DEFAULT_SHIFT_TYPES: ShiftTypes = {
  D: { start: "08:00", hours: 12 },
  N: { start: "20:00", hours: 12 },
  // 08:00–17:00 on the clock, 1 h unpaid lunch → counted as 8 h.
  A: { start: "08:00", hours: 8, span: 9 },
};

export const DEFAULT_RULES: RulesConfig = {
  weeklyCap: 40,
  minFreeDays: 2,
  restAfterNight: 24,
  restDefault: 24,
  shortRests: {
    "D>D": { allowed: true, hours: 12 },
    "D>A": { allowed: true, hours: 12 },
    "A>D": { allowed: true, hours: 15 },
  },
  checkAdminCoverage: true,
  preferConsecutiveFree: true,
  includePartialWeeks: false,
};

export const DEFAULT_START_DATE = "2027-01-04";
