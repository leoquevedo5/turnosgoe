import { describe, expect, it } from "vitest";
import {
  DEFAULT_PAY,
  benefitsOffset,
  generateSchedule,
  jornadaPay,
  jornadasOf,
  payApproaches,
  payMonthly,
  pctOfSalary,
  perShiftPay,
  seedById,
} from "../src";

const H = (h: number) => h * 60;
/** The specification's reference values divide the daily salary by 8 for every jornada. */
const SPEC_PAY = { ...DEFAULT_PAY, hourDivisor: "eight" as const };

describe("pay: per-shift extra pay in base-hours (specification reading, hour = daily ÷ 8)", () => {
  it("12 h day 08–20 = 8.25 (3 h OT day + 1 h OT night)", () => {
    expect(jornadaPay(H(8), H(20), SPEC_PAY).extra).toBeCloseTo(8.25, 6);
  });
  it("12 h night 20–08 = 12.5", () => {
    const j = jornadaPay(H(20), H(32), SPEC_PAY);
    expect(j.nightJornada).toBe(true);
    expect(j.extra).toBeCloseTo(12.5, 6);
  });
  it("4 rotation weeks (7 D + 7 N) = 145.25 base-hours = 64.8% of salary for 28 days", () => {
    const total = 7 * 8.25 + 7 * 12.5;
    expect(total).toBe(145.25);
    expect(pctOfSalary(total, 28)).toBeCloseTo(0.648, 3);
  });
  it("baseline 16 h night: 20.75 as one jornada, 6.75 as two separate 8 h shifts", () => {
    expect(jornadaPay(H(16), H(32), SPEC_PAY).extra).toBeCloseTo(20.75, 6);
    const sep = jornadaPay(H(16), H(24), SPEC_PAY).extra + jornadaPay(H(24), H(32), SPEC_PAY).extra;
    expect(sep).toBeCloseTo(6.75, 6);
  });
  it("night overtime defaults to 225% (flagged)", () => {
    expect(DEFAULT_PAY.otNightMultiplier).toBe(2.25);
  });
});

describe("pay: default hour divisor (Art. 142 B) 2): daily ÷ 8 by day, ÷ 7 in a night jornada)", () => {
  it("a day jornada is unchanged: 12 h day 08–20 = 8.25", () => {
    const j = jornadaPay(H(8), H(20), DEFAULT_PAY);
    expect(j.hourValue).toBe(1);
    expect(j.extra).toBeCloseTo(8.25, 6);
  });
  it("a night jornada's hours are worth 8/7 base-hours: 12 h night 20–08 = 12.5 × 8/7 = 100/7", () => {
    const j = jornadaPay(H(20), H(32), DEFAULT_PAY);
    expect(j.hourValue).toBeCloseTo(8 / 7, 12);
    expect(j.extra).toBeCloseTo(100 / 7, 6);
  });
  it("4 rotation weeks (7 D + 7 N) = 157.75 base-hours = 70.4% of salary for 28 days", () => {
    const total = 7 * jornadaPay(H(8), H(20), DEFAULT_PAY).extra + 7 * jornadaPay(H(20), H(32), DEFAULT_PAY).extra;
    expect(total).toBeCloseTo(157.75, 6);
    expect(pctOfSalary(total, 28)).toBeCloseTo(0.704, 3);
  });
  it("the holiday surcharge in a night jornada uses the same 8/7 hour", () => {
    const j = jornadaPay(H(20), H(27), DEFAULT_PAY, () => true);
    // 20–27 h: 7 ordinary night hours × 1.25 × 100% × 8/7
    expect(j.holidayExtra).toBeCloseTo(7 * 1.25 * (8 / 7), 6);
  });
  it("hourDivisor 'eight' reproduces the specification", () => {
    expect(jornadaPay(H(20), H(32), { ...DEFAULT_PAY, hourDivisor: "eight" }).extra).toBeCloseTo(12.5, 6);
  });
});

describe("pay: shifts and holidays", () => {
  it("perShiftPay reads the proposal's shift types, with both baseline readings", () => {
    const s = generateSchedule(seedById("actual")!, "2026-12-27");
    expect(perShiftPay(s, SPEC_PAY)[1].extra).toBeCloseTo(20.75, 6);
    expect(perShiftPay(s, { ...SPEC_PAY, separate8h: true })[1].extra).toBeCloseTo(6.75, 6);
  });
  it("holiday surcharge adds multiplier × surcharge for each hour on the holiday date", () => {
    const j = jornadaPay(H(8), H(16), DEFAULT_PAY, () => true);
    expect(j.holidayExtra).toBeCloseTo(8, 6); // 8 ordinary day hours × 1 × 100%
    const j2 = jornadaPay(H(8), H(16), { ...DEFAULT_PAY, holidaySurcharge: 2 }, () => true);
    expect(j2.holidayExtra).toBeCloseTo(16, 6);
  });
});

describe("pay: jornadas", () => {
  it("touching blocks of the same group merge into one jornada", () => {
    const s = generateSchedule(seedById("actual")!, "2026-12-27");
    // baseline blocks are already one 16 h block; splitting must give 8 h pieces
    const bl = s.blocks["A"];
    const merged = jornadasOf(bl, DEFAULT_PAY);
    const split = jornadasOf(bl, { ...DEFAULT_PAY, separate8h: true });
    expect(split.length).toBeGreaterThan(merged.length);
  });
});

describe("pay: monthly and approaches", () => {
  const s = generateSchedule(seedById("ritmo5-6")!, "2028-12-31");
  const m = payMonthly(s, DEFAULT_PAY);
  it("covers complete months only", () => {
    expect(m.months[0]).toBe("2027-02");
    expect(m.months.at(-1)).toBe("2028-12");
  });
  it("produces the five approaches", () => {
    const a = payApproaches(m);
    expect(a.approaches.map((x) => x.id)).toEqual(["flat", "worked", "rotation", "hybrid", "compliant"]);
    const worked = a.approaches[1];
    const compliant = a.approaches[4];
    expect(compliant.avg).toBeCloseTo(worked.max, 9);
    expect(worked.min).toBe(0); // admin months pay no extra
  });
});

describe("pay: benefits offset", () => {
  it("defaults: 60.5 days above minimum = 16.8% of salary per month", () => {
    const b = benefitsOffset(0.648);
    expect(b.daysAbove).toBeCloseTo(60.5, 6);
    expect(b.offsetPct).toBeCloseTo(0.168, 3);
    expect(b.netFlatPct).toBeCloseTo(0.648 - 0.168, 3);
    expect(b.gapVsCurrent).toBeCloseTo(0.648 - 0.168 - 0.1, 3);
  });
});

describe("pay breakdown by cause", () => {
  it("splits the monthly extra into night, overtime day, overtime night and holiday that add up exactly", async () => {
    const { generateSchedule, seedById, payMonthly, payApproaches, payBreakdown, dayNum } = await import("../src");
    const s = generateSchedule(seedById("ritmo5-6")!, "2037-01-04");
    const m = payMonthly(s, undefined, dayNum("2027-01-04"), dayNum("2037-01-04"));
    for (const g of Object.keys(m.cells)) {
      for (const k of m.months) {
        const c = m.cells[g][k];
        expect(c.night + c.otDay + c.otNight).toBeCloseTo(c.regular, 9);
      }
    }
    const bd = payBreakdown(m);
    expect(bd.total).toBeCloseTo(payApproaches(m).approaches[0].avg, 9);
    expect(bd.night).toBeGreaterThan(0);
    expect(bd.otDay).toBeGreaterThan(0);
    expect(bd.otNight).toBeGreaterThan(0);
    expect(bd.holiday).toBeGreaterThan(0);
  });
});
