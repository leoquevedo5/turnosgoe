import { describe, expect, it } from "vitest";
import { clampWindow, computeMetrics, dayNum, generateSchedule, makeFairnessEvaluator, payMonthly, planHolidaySwaps, type Proposal } from "../src";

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
  it("excludes administrative days from holiday work, repeats, swaps and holiday pay", () => {
    const admin = generateSchedule({
      id: "admin-holidays", name: "Admin holidays", groups: "AB", rows: [], admin: { enabled: false },
      startDate: "2027-01-04",
      explicit: [
        { date: "2027-05-01", group: "A", code: "A" },
        { date: "2028-05-01", group: "A", code: "A" },
        { date: "2027-05-01", group: "B", code: "D" },
        { date: "2028-05-01", group: "B", code: "D" },
      ],
    }, "2028-12-31");
    const opts = { from: "2027-01-04", to: "2028-12-31", years: [2027, 2028] };
    const m = computeMetrics(admin, opts);
    expect(m.fairness.matrix.trabajo[2027]).toEqual({ D: "B" });
    expect(m.groups.find((g) => g.group === "A")!.holidayShifts).toBe(0);
    expect(m.fairness.repeats).toBe(1);
    expect(makeFairnessEvaluator(clampWindow(admin, dayNum(opts.from), dayNum(opts.to)), opts.years)(admin).repeats).toBe(1);
    expect(planHolidaySwaps(admin, opts).remaining.every((entry) => entry.group !== "A")).toBe(true);
    const pay = payMonthly(admin);
    expect(pay.cells.A["2027-05"].holiday).toBe(0);
    expect(pay.cells.B["2027-05"].holiday).toBeGreaterThan(0);
  });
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
