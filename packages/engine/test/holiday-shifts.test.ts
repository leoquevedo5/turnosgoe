import { describe, expect, it } from "vitest";
import { clampWindow, computeMetrics, dayNum, generateSchedule, makeFairnessEvaluator, planHolidaySwaps, type Proposal } from "../src";

const proposal: Proposal = {
  id: "holiday-shifts", name: "Holiday shifts", groups: "A", rows: [], admin: { enabled: false },
  startDate: "2027-01-04",
  explicit: [
    { date: "2027-05-01", group: "A", code: "D" },
    { date: "2028-05-01", group: "A", code: "D" },
    { date: "2029-05-01", group: "A", code: "N" },
    { date: "2030-05-01", group: "A", code: "N" },
    { date: "2031-05-01", group: "A", code: "D" },
  ],
};
const s = generateSchedule(proposal, "2031-12-31");
const from = "2027-01-04";
const to = "2031-05-01";
const years = [2027, 2028, 2029, 2030, 2031];

describe("holiday repeats by shift", () => {
  it("splits a streak when the shift changes, while counting every holiday shift", () => {
    const m = computeMetrics(s, { from, to, years });
    expect(m.fairness.repeats).toBe(2);
    expect(m.fairness.maxStreak).toBe(2);
    expect(m.fairness.streaks.map(({ shift, fromYear, toYear }) => ({ shift, fromYear, toYear }))).toEqual([
      { shift: "D", fromYear: 2027, toYear: 2028 },
      { shift: "N", fromYear: 2029, toYear: 2030 },
    ]);
    expect(m.groups[0].holidayShifts).toBe(5);
    const fast = makeFairnessEvaluator(clampWindow(s, dayNum(from), dayNum(to)), years)(s);
    expect(fast).toMatchObject({ repeats: 2, maxStreak: 2, streaks3: 0, score: m.fairness.score });
    const plan = planHolidaySwaps(s, { from, to, years });
    expect(plan.remaining).toHaveLength(2);
    expect(plan.after.repeats).toBe(2);
  });

  it("does not join nonadjacent selected years", () => {
    const selected = [2027, 2029, 2031];
    const m = computeMetrics(s, { from, to, years: selected });
    expect(m.fairness.repeats).toBe(0);
    expect(m.fairness.maxStreak).toBe(1);
    expect(makeFairnessEvaluator(clampWindow(s, dayNum(from), dayNum(to)), selected)(s).repeats).toBe(0);
  });
});
