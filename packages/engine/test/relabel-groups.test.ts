import { describe, expect, it } from "vitest";
import { generateSchedule, rotateGroupLabels, seedById, type Proposal } from "../src";

describe("rotateGroupLabels", () => {
  const examples: Proposal[] = [
    seedById("actual")!,
    { id: "line", name: "line", groups: "ABC", rows: [], admin: { enabled: false, order: "ABC" }, line: { weeks: ["DDDDDDD", "NNNNNNN", "A"], offsets: { A: 0, B: 1, C: 2 } }, explicit: [{ date: "2027-01-05", group: "A", code: "N" }], overrides: [{ date: "2027-01-06", group: "B", code: "L" }] },
    { id: "embedded", name: "embedded", groups: "ABC", rows: ["DDDDDDD", "NNNNNNN", "AAAAAAA"], admin: { enabled: true, embedded: true }, adjustments: [{ year: 2027, monday: "2027-01-11", delta: 0, codes: { A: "NNNNNNN", B: "AAAAAAA", C: "DDDDDDD" } }] },
  ];
  for (const proposal of examples) it(`preserves schedules when relabeling ${proposal.id}`, () => {
    const changed = rotateGroupLabels(proposal, "A", "B");
    const before = generateSchedule(proposal, "2027-06-30");
    const after = generateSchedule(changed, "2027-06-30");
    for (let i = 0; i < before.groups.length; i++) {
      const newName = before.groups[(i + 1) % before.groups.length];
      expect(after.raw[newName]).toEqual(before.raw[before.groups[i]]);
    }
  });
});
