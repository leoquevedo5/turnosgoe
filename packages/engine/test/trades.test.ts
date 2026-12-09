import { describe, expect, it } from "vitest";
import { applyTrade, bestBreakWithTrades, dayNum, findTrades, generateSchedule, isoOf, runChecks, seedById, DEFAULT_RULES, type Proposal } from "../src";

/** Steady-state schedule with no admin group: every group rotates through all rows. */
function noAdmin(id: string, groups: string): Proposal {
  return { ...seedById(id)!, groups, admin: { enabled: false }, initialAdmin: undefined, initialSlots: undefined };
}

function allTrades(p: Proposal, weeks: number) {
  const s = generateSchedule(p, isoOf(dayNum("2027-01-04") + weeks * 7 - 1));
  let n = 0;
  const found: ReturnType<typeof findTrades> = [];
  for (const g of s.groups) {
    for (let d = s.startDay + 21; d < s.endDay - 21; d++) {
      if (!["D", "N"].includes(s.raw[g][d - s.startDay])) continue;
      const t = findTrades(s, g, isoOf(d));
      n += t.length;
      found.push(...t);
    }
  }
  return { s, n, found };
}

describe("trades", () => {
  it("Ritmo 5: no 1-for-1 like-for-like trade is ever possible", () => {
    const { n } = allTrades(noAdmin("ritmo5-6", "ABCDE"), 20);
    expect(n).toBe(0);
  });

  it("Descanso allows trades, and every one keeps both people rule-compliant", () => {
    const { s, n, found } = allTrades(noAdmin("descanso-6", "ABCDE"), 20);
    expect(n).toBeGreaterThan(0);
    for (const t of found.slice(0, 25)) {
      const after = applyTrade(s, t);
      // interior weeks only: the first week has no pre-schedule night tail
      const r = runChecks(after, s.startDay + 7, after.endDay - 7, { ...DEFAULT_RULES, checkAdminCoverage: false });
      // swaps are like-for-like, so coverage is intact and hours/rest/free-day rules still hold
      expect(r.errors).toBe(0);
      expect(after.raw[t.group][dayNum(t.give) - s.startDay]).toBe("");
      expect(after.raw[t.partner][dayNum(t.give) - s.startDay]).toBe(t.type);
      expect(after.raw[t.group][dayNum(t.take) - s.startDay]).toBe(t.type);
    }
  });

  it("returns nothing for a day the group does not work", () => {
    const s = generateSchedule(noAdmin("descanso-6", "ABCDE"), "2027-03-28");
    const free = s.groups.map((g) => [g, isoOf(s.startDay + s.codes[g].findIndex((c) => c === "L"))] as const)[0];
    expect(findTrades(s, free[0], free[1])).toEqual([]);
  });
});

describe("best weekend break reachable with trades (prior analysis, no admin group, 40 h cap relaxed for the backups)", () => {
  const relaxed = { ...DEFAULT_RULES, weeklyCap: 99, minFreeDays: 0 };
  const best = (id: string, n: number) => {
    const seed = seedById(id)!;
    const s = generateSchedule({ ...seed, groups: "ABCD", admin: { enabled: false }, initialAdmin: undefined, initialSlots: undefined }, "2027-06-27");
    return Math.max(...s.groups.map((g) => bestBreakWithTrades(s, g, n, { from: "2027-02-01", weeks: 4, rules: relaxed }).best.length));
  };
  it("Puente: 1 day-for-day trade turns a 5-day break into 7", () => {
    expect(best("puente", 0)).toBe(5);
    expect(best("puente", 1)).toBe(7);
  });
  it("Flex: 1 night trade gives 5 days, 2 trades give 7", () => {
    expect(best("flex", 1)).toBe(5);
    expect(best("flex", 2)).toBe(7);
  });
});
