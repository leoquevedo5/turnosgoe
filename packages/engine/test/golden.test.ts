import { describe, expect, it } from "vitest";
import { computeMetrics, easter, generateSchedule, isoOf, legalHolidays, runChecks, seedById, validateProposal } from "../src";

/** The specification counts ANY D or N on 24/31 Dec; the default now counts nights only (HolidayOptions.eveNightsOnly). */
const SPEC_HOLIDAYS = { eveNightsOnly: false, sameShiftRepeats: false };
const FROM = "2027-01-04";
const TO = "2037-01-04";

function run(id: string) {
  const p = seedById(id)!;
  const s = generateSchedule(p, TO);
  return { p, s, c: runChecks(s, FROM, TO), m: computeMetrics(s, { from: FROM, to: TO, holidays: SPEC_HOLIDAYS }) };
}
const span = (a: number[]) => [Math.min(...a), Math.max(...a)];

describe("holidays", () => {
  it("Easter 2027 is 28 Mar, Holy Thursday 25 Mar", () => {
    expect(easter(2027)).toEqual([3, 28]);
    const hs = legalHolidays(2027);
    expect(hs).toHaveLength(11);
    expect(hs.find((h) => h.key === "jueves-santo")!.date).toBe("2027-03-25");
    expect(hs.find((h) => h.key === "sabado-santo")!.date).toBe("2027-03-27");
  });
  it("optional San Salvador days add 3 and 5 Aug", () => {
    expect(legalHolidays(2027, { sanSalvador: true })).toHaveLength(13);
  });
});

describe("seeds are structurally valid", () => {
  for (const id of ["ritmo5-6", "descanso-6", "cuatro1-3", "actual", "admin3-nohire", "puente", "flex", "bloques"]) {
    it(id, () => {
      const v = validateProposal(seedById(id)!);
      expect(v.errors).toEqual([]);
      expect(v.coverage).toEqual([]);
    });
  }
});

describe("golden: ritmo5-6", () => {
  const { s, c, m } = run("ritmo5-6");
  it("generates the documented first stints", () => {
    expect(s.meta.stints.slice(0, 3).map((t) => [t.group, t.from])).toEqual([
      ["A", "2027-01-04"],
      ["B", "2027-01-18"],
      ["D", "2027-03-01"],
    ]);
  });
  it("rules and hours", () => {
    expect(c.completeWeeks).toBe(522);
    expect(c.errors).toBe(0);
    expect(c.maxWeekHours).toBe(40);
    expect(c.maxRolling7Hours).toBe(56);
  });
  it("metrics", () => {
    expect(Math.min(...m.groups.map((g) => g.freePerWeek.min))).toBe(2);
    expect(m.groups.every((g) => g.consecutivePairShare === 1)).toBe(true);
    expect(m.groups.reduce((a, g) => a + g.weekendOffShare, 0) / 6).toBeCloseTo(1 / 3, 2);
    expect(m.handovers).toMatchObject({ total: 87, mondaySkipped: 17 });
    expect(span(m.groups.map((g) => g.adminWeeks))).toEqual([84, 90]);
    expect(span(m.groups.map((g) => g.D))).toEqual([605, 613]);
    expect(span(m.groups.map((g) => g.N))).toEqual([605, 613]);
    expect(span(m.groups.map((g) => g.holidayShifts))).toEqual([31, 40]);
    expect(span(m.groups.map((g) => g.eveNights))).toEqual([2, 5]);
  });
  it("fairness", () => {
    expect(m.fairness.repeats).toBe(36);
    expect(m.fairness.maxStreak).toBe(3);
    expect(m.fairness.streaks3).toBe(2);
    expect(m.fairness.both2431).toBe(0);
    expect(m.fairness.both2431Nights).toBe(0);
    const top = m.fairness.streaks.filter((x) => x.len === 3).map((x) => `${x.group}/${x.key}/${x.fromYear}-${x.toYear}`);
    expect(top).toContain("D/trabajo/2034-2036");
    expect(top).toContain("B/difuntos/2034-2036");
  });
});

describe("golden: descanso-6", () => {
  const { s, c, m } = run("descanso-6");
  it("first stints", () => {
    expect(s.meta.stints.slice(0, 3).map((t) => t.from)).toEqual(["2027-01-04", "2027-01-25", "2027-03-08"]);
  });
  it("rules and hours", () => {
    expect(c.errors).toBe(0);
    expect(c.maxWeekHours).toBe(40);
    expect(c.maxRolling7Hours).toBe(56);
  });
  it("metrics", () => {
    expect(m.groups.reduce((a, g) => a + g.weekendOffShare, 0) / 6).toBeCloseTo(0.5, 2);
    expect(m.handovers).toMatchObject({ total: 87, mondaySkipped: 35 });
    expect(span(m.groups.map((g) => g.adminWeeks))).toEqual([84, 90]);
    expect(span(m.groups.map((g) => g.D))).toEqual([605, 614]);
    expect(span(m.groups.map((g) => g.N))).toEqual([604, 614]);
    expect(span(m.groups.map((g) => g.holidayShifts))).toEqual([35, 39]);
    expect(span(m.groups.map((g) => g.eveNights))).toEqual([2, 4]);
  });
  it("fairness", () => {
    expect(m.fairness.repeats).toBe(61);
    expect(m.fairness.maxStreak).toBe(5);
    expect(m.fairness.streaks3).toBe(9);
    expect(m.fairness.both2431).toBe(4);
    expect(m.fairness.both2431Nights).toBe(0);
    expect(m.fairness.streaks[0]).toMatchObject({ group: "E", key: "ano-nuevo", fromYear: 2031, toYear: 2035 });
  });
});

describe("golden: cuatro1-3", () => {
  const { c, m } = run("cuatro1-3");
  it("only weekly-hours and free-days violations", () => {
    expect(c.errorCounts).toEqual({ weeklyHours: 999, freeDays: 522 });
    expect(c.maxWeekHours).toBe(48);
    expect(c.maxRolling7Hours).toBe(60);
  });
  it("metrics", () => {
    expect(Math.min(...m.groups.map((g) => g.freePerWeek.min))).toBe(1);
    expect(m.groups[0].consecutivePairShare).toBeCloseTo(0.8, 1);
    expect(m.groups.reduce((a, g) => a + g.weekendOffShare, 0) / 5).toBeCloseTo(0.4, 2);
    expect(m.handovers).toMatchObject({ total: 173, mondaySkipped: 44 });
    expect(span(m.groups.map((g) => g.adminWeeks))).toEqual([102, 105]);
    expect(span(m.groups.map((g) => g.D))).toEqual([729, 735]);
    expect(span(m.groups.map((g) => g.N))).toEqual([729, 735]);
    expect(span(m.groups.map((g) => g.holidayShifts))).toEqual([40, 49]);
    expect(span(m.groups.map((g) => g.eveNights))).toEqual([1, 6]);
  });
  it("fairness", () => {
    expect(m.fairness.repeats).toBe(77);
    expect(m.fairness.maxStreak).toBe(5);
    expect(m.fairness.streaks3).toBe(17);
    expect(m.fairness.both2431).toBe(4);
    expect(m.fairness.both2431Nights).toBe(0);
  });
});

describe("reference: admin3-nohire (embedded admin + annual adjustments)", () => {
  const { s, c, m } = run("admin3-nohire");
  it("has 0 errors and the documented fairness numbers", () => {
    expect(c.errors).toBe(0);
    expect(s.meta.adjustmentWeeks).toHaveLength(8);
    expect(m.fairness.repeats).toBe(76);
    expect(m.fairness.maxStreak).toBe(3);
    expect(m.fairness.both2431).toBe(6);
    expect(span(m.groups.map((g) => g.holidayShifts))).toEqual([42, 47]);
    expect(span(m.groups.map((g) => g.eveNights))).toEqual([2, 5]);
    expect(m.groups.reduce((a, g) => a + g.weeklyHours.avg, 0) / 5).toBeCloseTo(38.4, 1);
  });
});

describe("reference: annual hours per person, 2028–2035", () => {
  const within = (id: string, lo: number, hi: number) => {
    const { m } = run(id);
    for (const g of m.groups) for (let y = 2028; y <= 2035; y++) {
      expect(g.annualHours[y]).toBeGreaterThanOrEqual(lo);
      expect(g.annualHours[y]).toBeLessThanOrEqual(hi);
    }
  };
  it("6-group options ≈ 1,776–1,840", () => { within("ritmo5-6", 1776, 1840); within("descanso-6", 1776, 1840); });
  it("4+1 ≈ 2,148–2,192", () => within("cuatro1-3", 2148, 2192));
  it("admin3-nohire ≈ 1,992–2,024", () => within("admin3-nohire", 1992, 2024));
});

describe("window independence", () => {
  it("works for a window starting mid-cycle / mid-week and reports partial weeks", () => {
    const s = generateSchedule(seedById("ritmo5-6")!, "2028-06-30");
    const c = runChecks(s, "2027-05-12", "2027-06-23");
    expect(c.partialWeeks.length).toBe(2);
    expect(c.errors).toBe(0);
    expect(c.from).toBe("2027-05-12");
    expect(isoOf(c.window.to)).toBe("2027-06-23");
  });
});
