import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { DEFAULT_RULES, computeMetrics, generateSchedule, normalizeProposal, proposalsFromJson, runChecks, seedById, validateProposal } from "../src";
import { exampleProposals } from "../../../apps/web/src/import-guide";

// the reference figures in the file use the "any shift on 24/31 Dec" reading
const FILE = new URL("../../../fixtures/long-rotations.json", import.meta.url);
const raw = JSON.parse(fs.readFileSync(FILE, "utf8"));

describe("long-rotations.json (wrapper + compact line form)", () => {
  const list = proposalsFromJson(fs.readFileSync(FILE, "utf8"));

  it("imports all four proposals as valid lines", () => {
    expect(list.map((p) => p.id)).toEqual(["linea-24", "linea-20", "linea-20-v1", "colega-20"]);
    for (const p of list) expect(validateProposal(p)).toEqual({ errors: [], coverage: [] });
  });

  it("reproduces the file's own reference figures for every proposal", () => {
    list.forEach((p, i) => {
      const r = raw.proposals[i].reference;
      const s = generateSchedule(p, "2037-01-04");
      const c = runChecks(s, "2027-01-04", "2037-01-04", DEFAULT_RULES);
      const m = computeMetrics(s, { from: "2027-01-04", to: "2037-01-04", holidays: { eveNightsOnly: false, sameShiftRepeats: false } });
      const f = m.fairness;
      const avg = m.groups.reduce((a, x) => a + x.weeklyHours.avg, 0) / m.groups.length;
      expect(+avg.toFixed(1)).toBe(r.avg);
      expect(c.maxWeekHours).toBe(r.max);
      expect(f.maxStreak).toBe(r.streak);
      expect(f.streaks3).toBe(r.streaks3);
      expect(f.repeats).toBe(r.repeats);
      expect(f.both2431).toBe(r.both);
      expect(f.spreads.holidayShifts).toEqual(r.hol);
      expect(f.spreads.eveNights).toEqual(r.eve);
      expect(f.spreads.D).toEqual(r.D);
      expect(f.spreads.N).toEqual(r.N);
      expect(f.spreads.adminWeeks).toEqual(r.adm);
      expect(Math.max(...m.groups.map((g) => g.longestL))).toBe(r.longfree);
      expect(Math.max(...m.groups.map((g) => g.longestNoL))).toBe(r.nofree);
    });
  });

  it("linea-24 meets every rule and is the seed", () => {
    const s = generateSchedule(list[0], "2037-01-04");
    expect(runChecks(s, "2027-01-04", "2037-01-04", DEFAULT_RULES).errors).toBe(0);
    const seed = seedById("linea-24")!;
    expect(seed.line).toEqual(list[0].line);
  });

  it("still accepts native proposals, arrays and the wrapper around them", () => {
    const native = seedById("ritmo5-6")!;
    expect(proposalsFromJson(JSON.stringify(native))[0].id).toBe("ritmo5-6");
    expect(proposalsFromJson(JSON.stringify({ proposals: [native, native] }))).toHaveLength(2);
  });

  it("explains what is wrong with a malformed entry", () => {
    expect(() => normalizeProposal({ id: "x" }, 2)).toThrow(/Propuesta 3.*necesita/);
    expect(() => normalizeProposal({ line: ["DNOLLDN"], groups: "AB", groupStartWeek: { Z: 1 } })).toThrow(/grupo desconocido Z/);
    expect(() => normalizeProposal({ line: ["DNOLLDN"] })).toThrow(/falta "groups"/);
    expect(() => proposalsFromJson(JSON.stringify({ proposals: [] }))).toThrow(/no contiene propuestas/);
  });

  it("rechaza estructura y referencias inválidas con la ruta del campo", () => {
    const base = { id: "x", name: "X", groups: "AB", rows: ["DLLLLLL", "NOLLLLL"], startDate: "2027-01-04", admin: { enabled: false } };
    expect(() => normalizeProposal({ ...base, startDate: "2027-02-30" })).toThrow(/startDate/);
    expect(() => normalizeProposal({ ...base, rows: [3] })).toThrow(/rows\[0\]/);
    expect(() => normalizeProposal({ ...base, explicit: [{ date: "2027-01-05", group: "Z", code: "D" }] })).toThrow(/explicit\[0\]\.group/);
    expect(() => normalizeProposal({ ...base, shiftTypes: { D: { start: "25:00", hours: 8 } } })).toThrow(/shiftTypes\.D\.start/);
    expect(() => normalizeProposal({ ...base, admin: { enabled: true, stints: { type: "fixed", first: 0, length: 2 } } })).toThrow(/admin\.stints\.first/);
  });

  it("acepta cobertura imperfecta para analizarla y conserva horarios fechados", () => {
    const p = normalizeProposal({ id: "x", name: "X", groups: "AB", rows: [], admin: { enabled: false }, startDate: "2027-01-04", explicit: [{ date: "2027-01-05", group: "A", code: "D" }] });
    expect(proposalsFromJson(JSON.stringify(p))[0]).toEqual(p);
    const badCoverage = normalizeProposal({ id: "y", name: "Y", groups: "AB", rows: ["LLLLLLL", "LLLLLLL"], admin: { enabled: false } });
    expect(validateProposal(badCoverage).coverage.length).toBeGreaterThan(0);
  });

  it("importa los ejemplos descargables y conserva su calendario al exportar de nuevo", () => {
    const examples = proposalsFromJson(JSON.stringify(exampleProposals));
    expect(examples).toHaveLength(3);
    for (const proposal of examples) {
      const roundTrip = proposalsFromJson(JSON.stringify(proposal))[0];
      expect(generateSchedule(roundTrip, "2027-01-17").codes).toEqual(generateSchedule(proposal, "2027-01-17").codes);
    }
  });
});
