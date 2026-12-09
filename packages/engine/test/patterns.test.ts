import { describe, expect, it } from "vitest";
import { canonicalPattern, patternPasses, searchPatterns, seedById } from "../src";

describe("pattern search", () => {
  it("4 rotating groups can never meet the rules: the exhaustive search finds nothing", () => {
    const r = searchPatterns({ rows: 4 });
    expect(r.complete).toBe(true);
    expect(r.patterns).toHaveLength(0);
  });

  it("accepts Ritmo 5 and Descanso, rejects the 4+1 pattern", () => {
    expect(patternPasses(seedById("ritmo5-6")!.rows)).toBe(true);
    expect(patternPasses(seedById("descanso-6")!.rows)).toBe(true);
    expect(patternPasses(seedById("cuatro1-3")!.rows)).toBe(false);
  });

  it("R=5 search returns distinct, valid, week-offset patterns", () => {
    const r = searchPatterns({ rows: 5, maxResults: 25 });
    expect(r.patterns).toHaveLength(25);
    expect(new Set(r.patterns.map((p) => p.rows.join("|"))).size).toBe(25);
    for (const p of r.patterns) {
      for (let c = 0; c < 7; c++) {
        expect(p.rows.filter((x) => x[c] === "D")).toHaveLength(1);
        expect(p.rows.filter((x) => x[c] === "N")).toHaveLength(1);
      }
      expect(patternPasses(p.rows)).toBe(true);
    }
  });

  it("the canonical form identifies a seed regardless of row rotation", () => {
    const rows = seedById("descanso-6")!.rows;
    expect(canonicalPattern([...rows.slice(2), ...rows.slice(0, 2)])).toBe(canonicalPattern(rows));
  });
});
