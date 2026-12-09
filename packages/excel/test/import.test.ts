import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { generateSchedule, runChecks, dayNum, isoOf, seedById, type DayCode } from "@rotation/engine";
import { exportProposalXlsx, importSchedule, parseSheetDate } from "../src";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = path.resolve(here, "../../../fixtures/HORARIO_5GRUPOS_SAMPLE.xlsx");
const buf = new Uint8Array(fs.readFileSync(fixture));

describe("parseSheetDate", () => {
  it("handles serials, ISO and Spanish text", () => {
    expect(parseSheetDate("10-ago-26")).toBe(dayNum("2026-08-10"));
    expect(parseSheetDate("1-sept-26")).toBe(dayNum("2026-09-01"));
    expect(parseSheetDate("4-ene-27")).toBe(dayNum("2027-01-04"));
    expect(parseSheetDate(46328)).toBe(dayNum("2026-11-02"));
    expect(parseSheetDate("2027-01-04")).toBe(dayNum("2027-01-04"));
    expect(parseSheetDate("hola")).toBeNull();
  });
});

describe("import HORARIO_5GRUPOS_SAMPLE.xlsx", () => {
  const r = importSchedule(buf, { id: "sample", name: "Sample" });
  const s = generateSchedule(r.proposal, "2027-02-21");
  // schedule index 0 is the prelude week; real data starts at analysisFrom
  const off = dayNum(r.proposal.analysisFrom!) - s.startDay;
  const week = (g: string, k: number) => s.codes[g].slice(off + k * 7, off + k * 7 + 7).join("");
  const pattern = (g: string, w0: number) => Array.from({ length: 4 }, (_, k) => week(g, w0 + k));

  it("reads 16 weeks, 2 Nov 2026 – 21 Feb 2027, with the right admin groups", () => {
    expect(r.weeks).toHaveLength(16);
    expect(r.weeks[0].monday).toBe("2026-11-02");
    expect(r.weeks.map((w) => w.admin)).toEqual(["C","C","C","C","A","A","A","A","B","B","B","B","D","D","D","D"]);
    expect(isoOf(s.endDay)).toBe("2027-02-21");
  });
  it("derives the 8 h D / 16 h N shift types", () => {
    expect(r.proposal.shiftTypes).toMatchObject({ D: { start: "08:00", hours: 8 }, N: { start: "16:00", hours: 16 } });
  });
  it("each rotating group works 7 × 8 h days and 7 × 16 h nights per 4 rotation weeks", () => {
    // group A rotates in weeks 0–3 and 12–15 (admin 4–7); take the first 4 weeks
    for (const g of ["A", "D", "B", "E"]) {
      const codes = Array.from({ length: 4 }, (_, k) => week(g, k)).join("");
      expect(codes.split("").filter((c) => c === "D")).toHaveLength(7);
      expect(codes.split("").filter((c) => c === "N")).toHaveLength(7);
    }
    const blocksA = s.blocks["A"].filter((b) => b.day < dayNum("2026-11-30"));
    expect(blocksA.filter((b) => b.type === "D").every((b) => b.end - b.start === 480)).toBe(true);
    expect(blocksA.filter((b) => b.type === "N").every((b) => b.end - b.start === 960)).toBe(true);
  });
  it("minimum gap between a group's shifts is 24 h", () => {
    let min = Infinity;
    for (const g of s.groups) {
      const bl = s.blocks[g];
      for (let i = 1; i < bl.length; i++) {
        if (bl[i].type === "A" && bl[i - 1].type === "A") continue; // admin→admin is always fine
        min = Math.min(min, (bl[i].start - bl[i - 1].restEnd) / 60);
      }
    }
    expect(min).toBe(24);
  });
  it("group B finishes a night at 08:00 Mon 28 Dec 2026 and starts admin on Tuesday", () => {
    const mon = dayNum("2026-12-28");
    const nightSun = s.blocks["B"].find((b) => b.type === "N" && b.day === mon - 1)!;
    expect(nightSun.end).toBe(mon * 1440 + 480);
    expect(s.codes["B"][mon - s.startDay]).toBe("O");
    expect(s.codes["B"][mon + 1 - s.startDay]).toBe("A");
  });
  it("derives the 4-week pattern DNODNOL / NOLNODN / ODNOLLD / LLDLDNO", () => {
    expect(pattern("A", 0)).toEqual(["DNODNOL", "NOLNODN", "ODNOLLD", "LLDLDNO"]);
  });
  it("week 1: A on row 1, D on row 2, B on row 3, E on row 4, C on admin", () => {
    const rows = ["DNODNOL", "NOLNODN", "ODNOLLD", "LLDLDNO"];
    const wk1 = (g: string) => week(g, 0);
    expect([wk1("A"), wk1("D"), wk1("B"), wk1("E")]).toEqual([rows[0], rows[1], rows[2], rows[3]]);
    expect(wk1("C")).toBe("AAAAALL");
  });
  it("matches the 'actual' seed week by week", () => {
    const seed = generateSchedule(seedById("actual")!, "2027-02-21");
    const sOff = dayNum(r.proposal.analysisFrom!) - seed.startDay;
    for (const g of s.groups) {
      const a = s.codes[g].slice(off, off + 16 * 7);
      const b = seed.codes[g].slice(sOff, sOff + 16 * 7);
      // the seed starts Mon 2 Nov 2026 with no pre-sheet night, so only the first Monday may differ
      expect(a.slice(1).join("")).toBe((b as DayCode[]).slice(1).join(""));
    }
  });
  it("has coverage on every day and no rest violations; weekly hours reach 48 h", () => {
    const c = runChecks(s, r.proposal.analysisFrom, "2027-02-21");
    expect(c.errorCounts.coverage ?? 0).toBe(0);
    expect(c.errorCounts.restAfterNight ?? 0).toBe(0);
    expect(c.errorCounts.restTooShort ?? 0).toBe(0);
    expect(c.maxWeekHours).toBe(48);
  });
});

describe("export back to their layout", () => {
  it("round-trips a 12 h proposal through xlsx", () => {
    const p = seedById("ritmo5-6")!;
    const bytes = exportProposalXlsx(p, "2027-01-04", "2027-03-28");
    const back = importSchedule(bytes, { id: "rt" });
    expect(back.weeks).toHaveLength(12);
    const s0 = generateSchedule(p, "2027-03-28");
    const s1 = generateSchedule(back.proposal, "2027-03-28");
    for (const g of s0.groups) {
      // compare start codes (the exported sheet ends the last night at the week edge)
      expect(s1.raw[g].slice(0, 84).join("")).toBe(s0.raw[g].slice(0, 84).join(""));
    }
  });
});
