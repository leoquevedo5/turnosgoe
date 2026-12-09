import { DEFAULT_RULES } from "./defaults";
import { generateSchedule } from "./generate";
import { runChecks } from "./checks";
import type { Proposal, RulesConfig } from "./types";

export interface PatternSearchOptions {
  /** Number of rows = number of rotating groups (default 5). */
  rows?: number;
  rules?: RulesConfig;
  /** Stop after this many valid patterns (default 200). */
  maxResults?: number;
  /** Hard cap on search nodes, as a safety net (default 5 million). */
  maxNodes?: number;
}

export interface FoundPattern {
  rows: string[];
  weekendsOff: number;
}

export interface PatternSearchResult {
  patterns: FoundPattern[];
  nodes: number;
  /** True if the search finished; false if it stopped at `maxResults` or `maxNodes`. */
  complete: boolean;
}

/** Is a pattern valid for R rotating groups with no admin group (steady state, full rule check)? */
export function patternPasses(rows: string[], rules: RulesConfig = DEFAULT_RULES): boolean {
  const R = rows.length;
  const letters = "ABCDEFGH".slice(0, R);
  const p: Proposal = { id: "probe", name: "probe", groups: letters, rows, admin: { enabled: false } };
  const weeks = 2 * R + 3;
  const s = generateSchedule(p, new Date(Date.UTC(2027, 0, 4 + weeks * 7 - 1)).toISOString().slice(0, 10));
  // skip the first week (no pre-schedule night tail) and the last
  const r = runChecks(s, s.startDay + 7, s.endDay - 7, { ...rules, checkAdminCoverage: false });
  return r.errors === 0;
}

/**
 * Backtracking search over columns for week-offset patterns: for each weekday, choose which row has the D
 * and which has the N, pruning rows that break rest rules, then confirm each candidate with the real checker.
 * Canonical form: the D of Monday sits in row 1 (rotating the rows gives the same rotation).
 */
export function searchPatterns(opts: PatternSearchOptions = {}): PatternSearchResult {
  const R = opts.rows ?? 5;
  const rules = opts.rules ?? DEFAULT_RULES;
  const maxResults = opts.maxResults ?? 200;
  const maxNodes = opts.maxNodes ?? 5_000_000;
  const cols: string[][] = Array.from({ length: R }, () => []);
  const hours = new Array(R).fill(0);
  const shifts = new Array(R).fill(0);
  const nonSunNights = new Array(R).fill(0);
  const seen = new Set<string>();
  const patterns: FoundPattern[] = [];
  let nodes = 0;
  let stopped = false;

  // Hours a shift adds to its own Mon–Sun week (12 h; a Sunday night only 4 h). The tail a previous row's
  // Sunday night spills into Monday is not known here, so the final checker has the last word.
  const hoursOf = (c: number, code: "D" | "N") => (code === "N" && c === 6 ? 4 : 12);
  const place = (c: number, r: number, code: "D" | "N"): boolean => {
    const prev = c > 0 ? cols[r][c - 1] : "";
    if (prev === "N") return false; // a night needs 24 h before anything else
    if (prev === "D" && code === "D") return false; // no short D→D
    if (hours[r] + hoursOf(c, code) > rules.weeklyCap * 60 / 60) return false;
    // free days: shifts and the morning after a (non-Sunday) night are not free
    const used = shifts[r] + 1 + nonSunNights[r] + (code === "N" && c < 6 ? 1 : 0);
    return 7 - used >= rules.minFreeDays;
  };

  const dfs = (c: number) => {
    if (stopped) return;
    if (++nodes > maxNodes) { stopped = true; return; }
    if (c === 7) {
      const rows = cols.map((col) => col.map((x) => (x === "D" || x === "N" ? x : "L")).join(""));
      const key = rows.join("|");
      if (seen.has(key)) return;
      seen.add(key);
      if (!patternPasses(rows, rules)) return;
      const weekendsOff = rows.filter((r) => r[5] === "L" && r[6] === "L" && !/N/.test(r[4]) && !/N/.test(r[5])).length;
      patterns.push({ rows, weekendsOff });
      if (patterns.length >= maxResults) stopped = true;
      return;
    }
    for (let dr = 0; dr < R; dr++) {
      if (c === 0 && dr !== 0) continue;
      if (!place(c, dr, "D")) continue;
      for (let nr = 0; nr < R; nr++) {
        if (nr === dr || !place(c, nr, "N")) continue;
        for (let r = 0; r < R; r++) cols[r][c] = r === dr ? "D" : r === nr ? "N" : "-";
        const nSun = c < 6 ? 1 : 0;
        hours[dr] += hoursOf(c, "D"); hours[nr] += hoursOf(c, "N");
        shifts[dr]++; shifts[nr]++; nonSunNights[nr] += nSun;
        dfs(c + 1);
        hours[dr] -= hoursOf(c, "D"); hours[nr] -= hoursOf(c, "N");
        shifts[dr]--; shifts[nr]--; nonSunNights[nr] -= nSun;
        if (stopped) return;
      }
    }
    for (let r = 0; r < R; r++) cols[r].length = Math.min(cols[r].length, c);
  };
  dfs(0);
  return { patterns, nodes, complete: !stopped };
}

/** The D/N skeleton of rows, rotated so that Monday's D is in row 1: a canonical form for comparing patterns. */
export function canonicalPattern(rows: string[]): string {
  const skel = rows.map((r) => r.replace(/[^DN]/g, "L"));
  const start = skel.findIndex((r) => r[0] === "D");
  const rot = start > 0 ? [...skel.slice(start), ...skel.slice(0, start)] : skel;
  return rot.join("|");
}
