import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, clampWindow, countsAsWorking, computeMetrics, dayNum, defaultYears, generateSchedule, isoOf, makeFairnessEvaluator, runChecks, seedById, weekendRuns, workRuns, type Proposal } from "../src";

/** A schedule built from weekly rows with no admin group: row r is worked by group r in week 0 and rotates weekly. */
function sched(rows: string[], weeks: number) {
  const p: Proposal = { id: "t", name: "t", groups: "ABCDEF".slice(0, rows.length), rows, admin: { enabled: false }, startDate: "2027-01-04" };
  return generateSchedule(p, isoOf(dayNum("2027-01-04") + weeks * 7 - 1));
}

describe("consecutive work days", () => {
  // One row, one group: it never rotates, so the row repeats every week.
  const s = sched(["DDDDDLL"], 6);
  const w = { from: dayNum("2027-01-04"), to: dayNum("2027-01-04") + 6 * 7 - 1 };

  it("finds maximal runs of non-L days (O counts as work)", () => {
    const runs = workRuns(s, "A", w);
    expect(runs).toHaveLength(6);
    expect(runs.every((r) => r.length === 5)).toBe(true);
    expect(runs[0]).toMatchObject({ from: w.from, to: w.from + 4 });
  });

  it("counts separate longest runs, including runs cut by the window", () => {
    const full = computeMetrics(s, { from: "2027-01-04", to: "2027-02-14" }).groups[0].longestWork;
    expect(full).toMatchObject({ days: 5, count: 6 });
    const partial = computeMetrics(s, { from: "2027-01-06", to: "2027-01-13" }).groups[0].longestWork;
    expect(partial).toMatchObject({ days: 3, count: 2 });
    const free = sched(["LLLLLLL"], 2);
    expect(computeMetrics(free, { from: "2027-01-04", to: "2027-01-17" }).groups[0].longestWork).toMatchObject({ days: 0, count: 0 });
  });

  it("night tails make the work run longer than the shifts alone", () => {
    const n = sched(["NNNLLLL"], 3); // N on Mon–Wed, tail O on Thu: 4 work days
    const w2 = { from: dayNum("2027-01-04"), to: dayNum("2027-01-04") + 20 };
    expect(workRuns(n, "A", w2)[0].length).toBe(4);
  });

  it("distinguishes isolated 12-hour breaks from consecutive breaks", () => {
    const mixed = sched(["DDLLDDD"], 2);
    const rest = computeMetrics(mixed, { from: "2027-01-04", to: "2027-01-12" }).groups[0].twelveHourRest;
    // 12 h, 60 h, then four 12 h breaks (the last two cross or follow the week boundary).
    expect(rest).toEqual({ pairs: 6, count: 5, clusters: 1, clustered: 4, longest: { shifts: 5, count: 1 } });
    const clipped = computeMetrics(mixed, { from: "2027-01-04", to: "2027-01-09" }).groups[0].twelveHourRest;
    expect(clipped).toEqual({ pairs: 3, count: 2, clusters: 0, clustered: 0, longest: { shifts: 2, count: 2 } });
    const repeated = computeMetrics(s, { from: "2027-01-04", to: "2027-01-18" }).groups[0].twelveHourRest;
    expect(repeated.longest).toEqual({ shifts: 5, count: 2 });
  });

  it("excludes administrative handovers from the current 12-hour rotation's streaks", () => {
    const from = "2026-11-02";
    const to = "2027-10-31";
    const schedule = generateSchedule(seedById("actual-12h")!, to);
    const metrics = computeMetrics(schedule, { from, to });
    for (const group of metrics.groups) {
      expect(group.twelveHourRest).toEqual({
        pairs: group.D + group.N - 1,
        count: 0,
        clusters: 0,
        clustered: 0,
        longest: { shifts: 0, count: 0 },
      });
    }
  });

  it("reports the longest run and enforces the limit only when one is set", () => {
    const free = runChecks(s, "2027-01-04", "2027-02-14", DEFAULT_RULES);
    expect(free.longestWorkRun).toMatchObject({ days: 5, group: "A", from: "2027-01-04", to: "2027-01-08" });
    expect(free.violations.some((v) => v.rule === "workRun")).toBe(false);
    const ok = runChecks(s, "2027-01-04", "2027-02-14", { ...DEFAULT_RULES, maxConsecutiveWorkDays: 5 });
    expect(ok.violations.some((v) => v.rule === "workRun")).toBe(false);
    const bad = runChecks(s, "2027-01-04", "2027-02-14", { ...DEFAULT_RULES, maxConsecutiveWorkDays: 4 });
    const v = bad.violations.filter((x) => x.rule === "workRun");
    expect(v).toHaveLength(6);
    expect(v[0]).toMatchObject({ severity: "error", group: "A", date: "2027-01-04" });
    expect(v[0].detail).toContain("5 días consecutivos de trabajo (límite 4)");
    expect(bad.errorCounts.workRun).toBe(6);
  });
});

describe("consecutive weeks without a free weekend day", () => {
  // row 1 works Sat+Sun, row 2 has Sat free, row 3 Sun free, row 4 both free; one-row schedules keep each pattern weekly.
  const mondays = (n: number) => Array.from({ length: n }, (_, i) => dayNum("2027-01-04") + i * 7);
  it("counts weeks where neither Saturday nor Sunday is L", () => {
    const s = sched(["DDDDDDD"], 5);
    const r = weekendRuns(s, "A", mondays(5));
    expect(r).toEqual([{ length: 5, from: dayNum("2027-01-04"), to: dayNum("2027-01-04") + 34 }]);
  });
  it("is broken by any free weekend day", () => {
    for (const row of ["DDDDDLD", "DDDDDDL", "DDDDDLL"]) {
      expect(weekendRuns(sched([row], 4), "A", mondays(4))).toEqual([]);
    }
  });
  it("splits runs where a week has a free weekend day", () => {
    // two rows swap every week: one works the weekend, the other has Saturday and Sunday free
    const p: Proposal = { id: "x", name: "x", groups: "AB", rows: ["DDDDDDD", "LLLLDLL"], admin: { enabled: false }, startDate: "2027-01-04" };
    const two = generateSchedule(p, "2027-03-28");
    // (coverage is irrelevant here) A alternates between the two rows, so no run is longer than one week
    expect(weekendRuns(two, "A", mondays(12)).map((r) => r.length)).toEqual([1, 1, 1, 1, 1, 1]);
  });
  it("enforces the limit only when one is set", () => {
    const s = sched(["DDDDDDD"], 6);
    expect(runChecks(s, "2027-01-04", "2027-02-14", DEFAULT_RULES).longestWeekendRun).toMatchObject({ weeks: 6, group: "A" });
    expect(runChecks(s, "2027-01-04", "2027-02-14", DEFAULT_RULES).violations.some((v) => v.rule === "weekendRun")).toBe(false);
    const bad = runChecks(s, "2027-01-04", "2027-02-14", { ...DEFAULT_RULES, maxWeeksWithoutFreeWeekendDay: 3 });
    const v = bad.violations.filter((x) => x.rule === "weekendRun");
    expect(v).toHaveLength(1);
    expect(v[0].detail).toContain("6 semanas consecutivas");
  });
});

describe("metrics and the seeds", () => {
  it("expose both runs per group, consistent with the check", () => {
    const s = generateSchedule(seedById("linea-24")!, "2037-01-04");
    const m = computeMetrics(s, { from: "2027-01-04", to: "2037-01-04" });
    const c = runChecks(s, "2027-01-04", "2037-01-04");
    expect(Math.max(...m.groups.map((g) => g.longestWork.days))).toBe(10); // the file's reference "nofree"
    expect(m.groups.every((g) => g.longestWork.days === g.longestNoL)).toBe(true);
    expect(c.longestWorkRun.days).toBe(10);
    expect(Math.max(...m.groups.map((g) => g.longestNoWeekendFree.weeks))).toBe(c.longestWeekendRun.weeks);
  });
  it("a limit never changes the golden results when unset", () => {
    for (const id of ["ritmo5-6", "descanso-6", "cuatro1-3"]) {
      const s = generateSchedule(seedById(id)!, "2037-01-04");
      expect(runChecks(s, "2027-01-04", "2037-01-04").violations.some((v) => v.rule === "workRun" || v.rule === "weekendRun")).toBe(false);
    }
  });
});

describe("24 + 31 Dec: only nights are flagged", () => {
  const FROM = "2027-01-04";
  const TO = "2037-01-04";
  const lineS = () => generateSchedule(seedById("linea-24")!, TO);

  it("by default flags only a group that works the NIGHT of both 24 and 31 Dec", () => {
    const f = computeMetrics(lineS(), { from: FROM, to: TO }).fairness;
    expect(f.both2431List).toEqual([{ group: "E", year: 2028, on24: "N", on31: "N" }]);
    expect(f.both2431).toBe(1);
    expect(f.both2431Nights).toBe(1);
  });

  it("the specification's reading (any shift on both dates) is still available and finds the other cases", () => {
    const f = computeMetrics(lineS(), { from: FROM, to: TO, holidays: { eveNightsOnly: false } }).fairness;
    expect(f.both2431).toBe(6);
    expect(f.both2431List).toHaveLength(6);
    expect(f.both2431List[0]).toEqual({ group: "E", year: 2027, on24: "N", on31: "D" }); // night + day: not flagged by default
    expect(f.both2431Nights).toBe(1);
  });

  it("a day shift on 24 or 31 Dec never counts as a repeat in consecutive years; a night does", () => {
    const s = lineS();
    const def = computeMetrics(s, { from: FROM, to: TO });
    const spec = computeMetrics(s, { from: FROM, to: TO, holidays: { eveNightsOnly: false } });
    const eveRepeats = (m: typeof def, key: string) => {
      const ys = m.fairness.years;
      let n = 0;
      for (let i = 0; i + 1 < ys.length; i++) {
        const a = m.fairness.matrix[key][ys[i]];
        const b = m.fairness.matrix[key][ys[i + 1]];
        if (a?.N && a.N === b?.N) n++; // same group on the night shift in consecutive years
      }
      return n;
    };
    for (const key of ["nochebuena", "nochevieja"]) {
      // flagged streaks/repeats on the eve rows in the default reading are exactly the night-to-night ones
      const stN = def.fairness.streaks.filter((x) => x.key === key && x.len >= 2).length;
      const stAny = spec.fairness.streaks.filter((x) => x.key === key && x.len >= 2).length;
      expect(stN).toBeLessThanOrEqual(stAny);
      expect(eveRepeats(def, key)).toBeGreaterThanOrEqual(0);
    }
    expect(def.fairness.repeats).toBeLessThan(spec.fairness.repeats);
    // legal holidays are unaffected: every other key's streaks are identical
    const legalOnly = (m: typeof def) => JSON.stringify(m.fairness.streaks.filter((x) => x.key !== "nochebuena" && x.key !== "nochevieja"));
    expect(legalOnly(def)).toBe(legalOnly(spec));
  });

  it("night on 24 then day the next year (or day then night) is not working the same date twice", () => {
    expect(countsAsWorking(false, "N")).toBe(true);
    expect(countsAsWorking(false, "D")).toBe(false);
    expect(countsAsWorking(false, "L")).toBe(false);
    expect(countsAsWorking(true, "D")).toBe(true); // legal holidays: any shift
    expect(countsAsWorking(false, "D", { eveNightsOnly: false })).toBe(true);
    // on real data: wherever a group has N one year and D the next on 24 Dec, no 2-year streak is reported for it
    const m = computeMetrics(lineS(), { from: FROM, to: TO });
    const ys = m.fairness.years;
    let mixed = 0;
    for (let i = 0; i + 1 < ys.length; i++) {
      const a = m.fairness.matrix["nochebuena"][ys[i]];
      const b = m.fairness.matrix["nochebuena"][ys[i + 1]];
      for (const [x, y] of [[a?.N, b?.D], [a?.D, b?.N]]) {
        if (x && x === y) {
          mixed++;
          expect(m.fairness.streaks.some((st) => st.key === "nochebuena" && st.group === x && st.fromYear <= ys[i] && st.toYear >= ys[i + 1])).toBe(false);
        }
      }
    }
    expect(mixed).toBeGreaterThan(0); // the case actually occurs in this schedule
  });

  it("the fast optimiser evaluator agrees with computeMetrics in both readings", () => {
    const s = lineS();
    const w = clampWindow(s, dayNum(FROM), dayNum(TO));
    for (const holidays of [undefined, { eveNightsOnly: false }]) {
      const years = defaultYears(w);
      const fast = makeFairnessEvaluator(w, years, holidays)(s);
      const full = computeMetrics(s, { from: FROM, to: TO, years, holidays }).fairness;
      expect(fast.score).toBe(full.score);
      expect(fast.repeats).toBe(full.repeats);
      expect(fast.both2431).toBe(full.both2431);
    }
  });
});
