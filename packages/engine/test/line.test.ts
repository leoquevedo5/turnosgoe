import { describe, expect, it } from "vitest";
import {
  changeoverDays,
  computeMetrics,
  dayNum,
  generateSchedule,
  isoOf,
  lineOffsets,
  runChecks,
  seedById,
  validateProposal,
  weekday,
  type Proposal,
} from "../src";

const RITMO_ROWS = seedById("ritmo5-6")!.rows;
const base = { id: "t", name: "t", status: "draft" as const };

/** 5 non-admin rows + one admin week, 6 groups: group g at offset g sees every line week once per 6 weeks. */
const LINE6: Proposal = { ...base, groups: "ABCDEF", rows: [], admin: { enabled: false }, line: { weeks: [...RITMO_ROWS, "A"] } };

describe("line generator", () => {
  it("a line of the Ritmo rows with no admin weeks equals the week-offset pattern", () => {
    const line: Proposal = { ...base, groups: "ABCDE", rows: [], admin: { enabled: false }, line: { weeks: RITMO_ROWS } };
    const pattern: Proposal = { ...base, groups: "ABCDE", rows: RITMO_ROWS, admin: { enabled: false } };
    const a = generateSchedule(line, "2027-12-26");
    const b = generateSchedule(pattern, "2027-12-26");
    for (const g of a.groups) expect(a.raw[g].join("")).toBe(b.raw[g].join(""));
  });

  it("is not rejected by a per-column D/N count: only the generated calendar decides coverage", () => {
    // 3 groups on a 6-week line, spaced 2 weeks apart: each calendar week uses 3 of the 6 line weeks
    const weeks = ["DDDDDDD", "DDDDDDD", "NNNNNNN", "NNNNNNN", "LLLLLLL", "LLLLLLL"];
    const line: Proposal = { ...base, groups: "ABC", rows: [], admin: { enabled: false }, line: { weeks } };
    const v = validateProposal(line);
    expect(v.errors).toEqual([]);
    expect(v.coverage).toEqual([]); // the calendar is fully covered
    // the same rows read as a weekly pattern break the per-column rule (2 D and 2 N in every column)
    const asPattern = validateProposal({ ...base, groups: "ABC", rows: weeks, admin: { enabled: false } });
    expect(asPattern.coverage.length).toBeGreaterThan(0);
    const s = generateSchedule(line, "2027-03-28");
    expect(runChecks(s, "2027-01-04", "2027-03-28").errorCounts.coverage ?? 0).toBe(0);
  });

  it("checks coverage on the generated calendar: every day has 1 D and 1 N, one group on admin each weekday", () => {
    const s = generateSchedule(LINE6, "2028-12-31");
    const c = runChecks(s, "2027-01-04", "2028-12-31");
    expect(c.errorCounts.coverage ?? 0).toBe(0);
    expect(c.errorCounts.adminCoverage ?? 0).toBe(0);
    expect(s.meta.adminEnabled).toBe(true);
    expect(s.meta.cycleWeeks).toBe(6);
  });

  it("rejects offsets that put two groups on the same line week, reporting calendar days", () => {
    const bad: Proposal = { ...LINE6, line: { ...LINE6.line!, offsets: { A: 0, B: 0, C: 2, D: 3, E: 4, F: 5 } } };
    const v = validateProposal(bad);
    expect(v.errors).toEqual([]);
    expect(v.coverage.length).toBeGreaterThan(0);
    expect(v.coverage[0]).toMatch(/Calendar week \d+ of 6/);
  });

  it("default offsets follow the admin order × stint length", () => {
    const p: Proposal = { ...LINE6, admin: { enabled: false, order: "ABDECF" } };
    expect(lineOffsets(p)).toEqual({ A: 0, B: 1, D: 2, E: 3, C: 4, F: 5 });
    const q: Proposal = { ...LINE6, line: { ...LINE6.line!, stintLength: 2 } };
    expect(lineOffsets(q)).toEqual({ A: 0, B: 2, C: 4, D: 0, E: 2, F: 4 });
    expect(lineOffsets({ ...LINE6, line: { ...LINE6.line!, offsets: { C: 5 } } }).C).toBe(5);
  });

  it("reports stints and handovers read off the generated admin weeks", () => {
    const s = generateSchedule(LINE6, "2027-03-28");
    expect(s.meta.stints.slice(0, 3).map((t) => [t.group, t.weeks])).toEqual([["F", 1], ["E", 1], ["D", 1]]);
    expect(s.meta.handovers.length).toBeGreaterThan(5);
  });

  it("per-cycle equality: every group does exactly the same work in each 6-week cycle", () => {
    const s = generateSchedule(LINE6, "2028-12-31");
    const m = computeMetrics(s, { from: "2027-01-04", to: "2028-12-31" });
    expect(m.cycles).not.toBeNull();
    expect(m.cycles!.weeks).toBe(6);
    expect(m.cycles!.cycles.length).toBeGreaterThanOrEqual(17);
    expect(m.cycles!.allEqual).toBe(true);
    const t = m.cycles!.cycles[0].groups;
    expect(t.A).toEqual(t.F);
    expect(t.A.A).toBe(5); // one admin week of 5 days per cycle
  });
});

describe("calendar-date admin changes", () => {
  const monthly = (day: number): Proposal => ({
    ...seedById("ritmo5-6")!,
    admin: { enabled: true, order: "ABDECF", stints: { type: "monthly", day }, handover: "skipMondayAfterNight" },
  });

  it("changeover days fall on the 1st of each month, mid-week included", () => {
    const days = changeoverDays({ type: "monthly", day: 1 }, dayNum("2027-01-04"), 400);
    const dates = days.map((i) => isoOf(dayNum("2027-01-04") + i));
    expect(dates.slice(0, 4)).toEqual(["2027-02-01", "2027-03-01", "2027-04-01", "2027-05-01"]);
    expect(dates.some((d) => weekday(dayNum(d)) !== 0)).toBe(true);
    expect(changeoverDays({ type: "monthly", day: 31 }, dayNum("2027-01-04"), 120).map((i) => isoOf(dayNum("2027-01-04") + i))).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
    expect(changeoverDays({ type: "monthly", day: 1, everyMonths: 3 }, dayNum("2027-01-04"), 400).length).toBe(4);
    expect(changeoverDays({ type: "dates", dates: ["2027-02-10", "2027-03-17"] }, dayNum("2027-01-04"), 400).length).toBe(2);
  });

  it("generates stints that start on the 1st, keeps exactly one D and N a day, and covers admin every weekday", () => {
    const s = generateSchedule(monthly(1), "2028-12-31");
    for (const st of s.meta.stints.slice(1, 12)) expect(st.from.endsWith("-01")).toBe(true);
    expect(s.meta.stints.some((t) => !Number.isInteger(t.weeks))).toBe(true);
    const c = runChecks(s, "2027-01-04", "2028-12-31");
    expect(c.errorCounts.coverage ?? 0).toBe(0);
    expect(c.errorCounts.adminCoverage ?? 0).toBe(0);
    expect(c.errorCounts.restAfterNight ?? 0).toBe(0);
    expect(c.errorCounts.restTooShort ?? 0).toBe(0);
    expect(c.errorCounts.sameDay ?? 0).toBe(0);
    // a handover on a weekday that is not Monday exists and is reported with its weekday
    expect(s.meta.handovers.some((h) => h.weekday > 0 && h.weekday < 5)).toBe(true);
  });

  it("a mid-week changeover after a night starts admin the next day (not a rest violation)", () => {
    const s = generateSchedule(monthly(1), "2029-12-31");
    const skipped = s.meta.handovers.filter((h) => h.mondaySkipped && h.weekday >= 1 && h.weekday <= 3);
    expect(skipped.length).toBeGreaterThan(0);
    const h = skipped[0];
    const i = dayNum(h.date) - s.startDay;
    expect(s.codes[h.out][i]).toBe("O");
    expect(s.codes[h.out][i + 1]).toBe("A");
    expect(s.meta.stints.find((t) => t.group === h.out && t.from === h.date)!.startsOn).not.toBe(weekdayName(weekday(dayNum(h.date))));
  });

  it("admin weeks per group are fractional but add up to the elapsed time", () => {
    const s = generateSchedule(monthly(1), "2028-01-02");
    const m = computeMetrics(s, { from: "2027-01-04", to: "2028-01-02" });
    const total = m.groups.reduce((a, g) => a + g.adminWeeks, 0);
    expect(total).toBeCloseTo(52, 1);
  });
});

const weekdayName = (i: number) => ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][i];

describe("time-off and load metrics", () => {
  const mk = (weeks: string[]): Proposal => ({ ...base, groups: "A", rows: [], admin: { enabled: false }, line: { weeks } });

  it("counts breaks of 4+ and 7+ days and the longest free run", () => {
    // D Monday then 12 free days, then D Sunday: two such runs in 4 weeks
    const s = generateSchedule(mk(["DLLLLLL", "LLLLLLD"]), "2027-01-31");
    const g = computeMetrics(s, { from: "2027-01-04", to: "2027-01-31" }).groups[0];
    expect(g.longestL).toBe(12);
    expect(g.breaks4).toBe(2);
    expect(g.breaks7).toBe(2);
  });

  it("distinguishes 4+ from 7+", () => {
    // weeks: D then 6 free (run 6 across to next Monday's D) → breaks4 but not breaks7
    const s = generateSchedule(mk(["DLLLLLL"]), "2027-01-31");
    const g = computeMetrics(s, { from: "2027-01-04", to: "2027-01-31" }).groups[0];
    expect(g.longestL).toBe(6);
    expect(g.breaks4).toBe(4);
    expect(g.breaks7).toBe(0);
  });

  it("finds the longest dense stretch (consecutive weeks of 36 h or more)", () => {
    // three 36 h weeks then a 12 h week, repeating
    const s = generateSchedule(mk(["DLDLDLL", "DLDLDLL", "DLDLDLL", "DLLLLLL"]), "2027-03-28");
    const g = computeMetrics(s, { from: "2027-01-04", to: "2027-03-28" }).groups[0];
    expect(g.longestDense).toEqual({ weeks: 3, start: "2027-01-04" });
    // a higher threshold finds none
    const h = computeMetrics(s, { from: "2027-01-04", to: "2027-03-28", denseHours: 40 }).groups[0];
    expect(h.longestDense.weeks).toBe(0);
  });

  it("matches an independent count on a real proposal", () => {
    const s = generateSchedule(seedById("descanso-6")!, "2028-01-02");
    const m = computeMetrics(s, { from: "2027-01-04", to: "2028-01-02" });
    for (const g of m.groups) {
      const runs: number[] = [];
      let cur = 0;
      for (let d = dayNum("2027-01-04"); d <= dayNum("2028-01-02"); d++) {
        if (s.codes[g.group][d - s.startDay] === "L") cur++;
        else { if (cur) runs.push(cur); cur = 0; }
      }
      if (cur) runs.push(cur);
      expect(g.breaks4).toBe(runs.filter((r) => r >= 4).length);
      expect(g.breaks7).toBe(runs.filter((r) => r >= 7).length);
      expect(g.longestL).toBe(Math.max(...runs));
    }
  });

  it("cycle equality is reported for pattern proposals too (their full admin rotation cycle)", () => {
    const s = generateSchedule(seedById("ritmo5-6")!, "2037-01-04");
    const m = computeMetrics(s, { from: "2027-01-04", to: "2037-01-04" });
    expect(m.cycles!.weeks).toBe(180);
    expect(m.cycles!.cycles).toHaveLength(2);
    expect(typeof m.cycles!.allEqual).toBe("boolean");
  });
});
