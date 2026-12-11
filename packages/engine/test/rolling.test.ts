import { describe, expect, it } from "vitest";
import { dayNum, generateSchedule, rollingFreeDays, type Proposal } from "../src";

describe("rolling free days", () => {
  const proposal: Proposal = {
    id: "rolling",
    name: "Rolling",
    groups: "A",
    rows: ["NLLLLLL"],
    admin: { enabled: false },
    startDate: "2027-01-04",
    overrides: [{ date: "2027-02-01", group: "A", code: "L" }],
  };
  const schedule = generateSchedule(proposal, "2027-02-07");
  const from = dayNum("2027-01-04");

  it("advances one day at a time and treats overnight tails as work", () => {
    const result = rollingFreeDays(schedule, "A", { from, to: dayNum("2027-02-02") }, 28);
    expect(result.from).toBe(from);
    expect(result.counts).toEqual([20, 21, 22]);
    expect(result.frequencies.slice(20, 23)).toEqual([1, 1, 1]);
    expect(result.frequencies.reduce((total, count) => total + count, 0)).toBe(3);
  });

  it("counts exactly one full window and skips an incomplete window", () => {
    expect(rollingFreeDays(schedule, "A", { from, to: from + 27 }, 28).counts).toEqual([20]);
    expect(rollingFreeDays(schedule, "A", { from, to: from + 26 }, 28).counts).toEqual([]);
  });
});
