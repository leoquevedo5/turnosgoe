import { describe, expect, it } from "vitest";
import { generateSchedule, planHolidaySwaps, runChecks, seedById } from "../src";

/** The specification counts ANY D or N on 24/31 Dec; the default now counts nights only (HolidayOptions.eveNightsOnly). */
const SPEC_HOLIDAYS = { eveNightsOnly: false, sameShiftRepeats: false };
const TO = "2037-01-04";
const plan = (id: string, o = {}) => planHolidaySwaps(generateSchedule(seedById(id)!, TO), { holidays: SPEC_HOLIDAYS, ...o });

describe("planHolidaySwaps", () => {
  it("Ritmo 5 is rigid: no swap exists, so every repeat remains", () => {
    const p = plan("ritmo5-6");
    expect(p.swaps).toHaveLength(0);
    expect(p.remaining).toHaveLength(36);
    expect(p.after.repeats).toBe(36);
  });

  it("Descanso: swaps cut repeats and the streak, and the result still has zero rule errors", () => {
    const p = plan("descanso-6");
    expect(p.swaps.length).toBeGreaterThan(20);
    expect(p.before.repeats).toBe(61);
    expect(p.after.repeats).toBeLessThan(30);
    expect(p.after.maxStreak).toBeLessThan(p.before.maxStreak);
    expect(p.remaining.length).toBe(p.after.repeats);
    expect(runChecks(p.schedule, "2027-01-04", TO).errors).toBe(0);
    expect(Object.keys(p.perYear).map(Number)).toEqual([2027, 2028, 2029, 2030, 2031, 2032, 2033, 2034, 2035, 2036]);
  });

  it("allowing 44 h / 1-free-day weeks only in swap weeks removes more repeats", () => {
    const strict = plan("descanso-6");
    const relaxed = plan("descanso-6", { allow44h: true, allow1Free: true });
    expect(relaxed.after.repeats).toBeLessThan(strict.after.repeats);
    expect(relaxed.after.maxStreak).toBeLessThanOrEqual(2);
    // only a handful of weeks leave the strict rules, and only weekly hours / free days
    const c = runChecks(relaxed.schedule, "2027-01-04", TO);
    expect(Object.keys(c.errorCounts).sort()).toEqual(["freeDays", "weeklyHours"]);
    expect(c.errors).toBeLessThan(relaxed.swaps.length * 2);
  });

  it("every planned swap is like-for-like and each override set has 4 entries per swap", () => {
    const p = plan("descanso-6");
    expect(p.overrides).toHaveLength(p.swaps.length * 4);
    for (const { trade: t } of p.swaps) expect(["D", "N"]).toContain(t.type);
  });
});
