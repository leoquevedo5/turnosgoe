import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, generateSchedule, optimiseStints, runChecks, seedById } from "../src";

describe("optimising rest stretches", () => {
  for (const goal of ["weekends", "workdays"] as const) {
    it(`evaluates ${goal} with the selected rules and reports the generated result`, () => {
      const from = "2027-01-04", to = "2028-01-02";
      const rules = { ...DEFAULT_RULES, maxConsecutiveWorkDays: 8 };
      const result = optimiseStints(seedById("descanso-6")!, to, { from, goal, rules, iterations: 25, seed: 2 });
      const checked = runChecks(generateSchedule(result.proposal, to), from, to, rules);
      expect(result.best.errors).toBe(checked.errors);
      expect(result.best.workDays).toBe(checked.longestWorkRun.days);
      expect(result.best.weekendWeeks).toBe(checked.longestWeekendRun.weeks);
      expect(result.best.objective).toBeLessThanOrEqual(result.baseline.objective);
      expect(result.best.errors).toBeLessThanOrEqual(result.baseline.errors);
    });
  }
});
