import { describe, expect, it } from "vitest";
import { dayNum, generateSchedule, weekendFreeWeeks, type Proposal } from "../src";

const p: Proposal = {
  id: "weekend", name: "Weekend", groups: "A", rows: [], admin: { enabled: false }, startDate: "2027-01-04",
  explicit: [
    { date: "2027-01-07", group: "A", code: "N" },
    { date: "2027-01-08", group: "A", code: "D" },
    { date: "2027-01-09", group: "A", code: "N" },
    { date: "2027-01-11", group: "A", code: "D" },
  ],
};

describe("weekend free time", () => {
  it("counts clock hours within each pair including night tails", () => {
    const s = generateSchedule(p, "2027-01-17");
    const weeks = weekendFreeWeeks(s, { from: dayNum("2027-01-04"), to: dayNum("2027-01-17") });
    expect(weeks).toMatchObject([
      { monday: "2027-01-04", group: "A", friSatHours: 24, satSunHours: 36 },
      { monday: "2027-01-11", group: "A", friSatHours: 48, satSunHours: 48 },
    ]);
    expect(weeks[0].friSatAttendance).toBeCloseTo(20 / 44);
    expect(weeks[0].satSunAttendance).toBeCloseTo(28 / 44);
    expect(weeks[1].satSunAttendance).toBe(1);
    expect(weekendFreeWeeks(s, { from: dayNum("2027-01-04"), to: dayNum("2027-01-10") }, 8)[0].satSunAttendance).toBeCloseTo(20 / 40);
  });
  it("excludes partial weeks", () => {
    const s = generateSchedule(p, "2027-01-17");
    expect(weekendFreeWeeks(s, { from: dayNum("2027-01-05"), to: dayNum("2027-01-17") })).toHaveLength(1);
  });
  it("counts the full elapsed admin shift, including unpaid time", () => {
    const s = generateSchedule({ ...p, explicit: [{ date: "2027-01-08", group: "A", code: "A" }] }, "2027-01-10");
    expect(weekendFreeWeeks(s, { from: dayNum("2027-01-04"), to: dayNum("2027-01-10") })[0]).toMatchObject({ friSatHours: 39, satSunHours: 48 });
  });
});
