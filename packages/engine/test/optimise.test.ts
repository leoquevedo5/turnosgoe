import { describe, expect, it } from "vitest";
import { computeMetrics, generateSchedule, makeFairnessEvaluator, optimiseStints, defaultYears, runChecks, seedById, dayNum, clampWindow } from "../src";

/** The specification counts ANY D or N on 24/31 Dec; the default now counts nights only (HolidayOptions.eveNightsOnly). */
const SPEC_HOLIDAYS = { eveNightsOnly: false, sameShiftRepeats: false };
const FROM = "2027-01-04";
const TO = "2037-01-04";

describe("fast fairness evaluator", () => {
  for (const id of ["ritmo5-6", "descanso-6", "cuatro1-3", "admin3-nohire"]) {
    it(`${id}: same score as computeMetrics`, () => {
      const s = generateSchedule(seedById(id)!, TO);
      const w = clampWindow(s, dayNum(FROM), dayNum(TO));
      const fast = makeFairnessEvaluator(w, defaultYears(w))(s);
      const full = computeMetrics(s, { from: FROM, to: TO }).fairness;
      expect(fast.score).toBe(full.score);
      expect(fast.repeats).toBe(full.repeats);
      expect(fast.maxStreak).toBe(full.maxStreak);
      expect(fast.streaks3).toBe(full.streaks3);
    });
  }
});

describe("stint optimiser", () => {
  it("is deterministic for a seed and never worse than the starting plan", () => {
    const a = optimiseStints(seedById("ritmo5-6")!, TO, { iterations: 300, seed: 7 });
    const b = optimiseStints(seedById("ritmo5-6")!, TO, { iterations: 300, seed: 7 });
    expect(a.lengths).toEqual(b.lengths);
    expect(a.best.objective).toBeLessThanOrEqual(a.baseline.objective);
  });

  it("lowers the composite score for Ritmo 5 and keeps every rule, the 2–8 bounds, and no Sunday-day-then-admin exit", () => {
    const r = optimiseStints(seedById("ritmo5-6")!, TO, { iterations: 4000, seed: 1, holidays: SPEC_HOLIDAYS });
    expect(r.baseline.repeats).toBe(36);
    expect(r.best.score).toBeLessThan(r.baseline.score);
    expect(r.lengths.every((l) => l >= 2 && l <= 8)).toBe(true);
    const s = generateSchedule(r.proposal, TO);
    expect(runChecks(s, FROM, TO).errors).toBe(0);
    expect(s.meta.handovers.some((h) => h.shortRest)).toBe(false);
    // the evaluator agrees with the full metrics on the optimised plan
    expect(computeMetrics(s, { from: FROM, to: TO, holidays: SPEC_HOLIDAYS }).fairness.score).toBe(r.best.score);
  }, 120_000);
});
