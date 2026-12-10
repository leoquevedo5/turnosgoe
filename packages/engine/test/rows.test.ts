import { describe, expect, it } from "vitest";
import { generateSchedule, proposalsFromJson, seedById, splitWeeks, weekMinutes, type Proposal } from "../src";

/** Steady-state Mon–Sun hours of a slot cycling through the rows (no admin group). */
function rowHours(id: string): number[] {
  const seed = seedById(id)!;
  const p: Proposal = { ...seed, groups: "ABCD", admin: { enabled: false }, initialAdmin: undefined, initialSlots: undefined };
  const s = generateSchedule(p, "2027-03-28");
  const w = splitWeeks({ from: s.startDay + 7, to: s.endDay });
  return w.complete.slice(0, 4).map((m) => weekMinutes(s, "A", m) / 60);
}
const sorted = (a: number[]) => [...a].sort((x, y) => x - y);

describe("weekly hours per pattern row (no adjustment)", () => {
  it("Puente 48/52/32/36", () => expect(sorted(rowHours("puente"))).toEqual(sorted([48, 52, 32, 36])));
  it("Flex 60/36/40/32", () => expect(sorted(rowHours("flex"))).toEqual(sorted([60, 36, 40, 32])));
  it("Bloques 48/40/44/36", () => expect(sorted(rowHours("bloques"))).toEqual(sorted([48, 40, 44, 36])));
  it("Actual (8 h / 16 h) 48/48/40/32", () => expect(sorted(rowHours("actual"))).toEqual(sorted([48, 48, 40, 32])));
  it("Actual 12 h keeps the current assignments and uses 12-hour shifts", () => {
    const original = generateSchedule(seedById("actual")!, "2028-12-31");
    const twelve = generateSchedule(seedById("actual-12h")!, "2028-12-31");
    expect(twelve.raw).toEqual(original.raw);
    expect(twelve.shiftTypes.D).toMatchObject({ start: "08:00", hours: 12 });
    expect(twelve.shiftTypes.N).toMatchObject({ start: "20:00", hours: 12 });
    expect(twelve.meta.handovers).toEqual(original.meta.handovers);
  });
  it("4+1 closest 36/48/40/44", () => expect(sorted(rowHours("cuatro1-3"))).toEqual(sorted([36, 48, 40, 44])));
});

it("preserves O in a pattern while deriving actual post-shift hours", () => {
  const proposal: Proposal = {
    id: "o-pattern", name: "Patrón O", groups: "AB", rows: ["NOOLLLL", "DDDDDDD"],
    startDate: "2027-01-04", admin: { enabled: false },
  };
  const imported = proposalsFromJson(JSON.stringify(proposal))[0];
  expect(imported.rows[0]).toBe("NOOLLLL");
  const schedule = generateSchedule(imported, "2027-01-10");
  expect(schedule.codes.A.slice(0, 3)).toEqual(["N", "O", "L"]);
  const withoutO = generateSchedule({ ...imported, rows: ["NLLLLLL", "DDDDDDD"] }, "2027-01-10");
  expect(schedule.codes).toEqual(withoutO.codes);
});
