import { DEFAULT_RULES } from "./defaults";
import { dayNum, isoOf, mondayOf } from "./dates";
import { runChecks, type RuleId } from "./checks";
import { buildSchedule } from "./schedule";
import type { RulesConfig, Schedule } from "./types";

/** A like-for-like swap: `group` gives its `type` shift on `give` to `partner`, who gives a `type` shift back on `take`. */
export interface Trade {
  group: string;
  partner: string;
  type: "D" | "N";
  /** ISO date the group hands over. The partner was free (L) that day. */
  give: string;
  /** ISO date the partner hands back. The group was free (L) that day. */
  take: string;
}

export interface TradeOptions {
  /** Search ± this many days around the date (default 14). */
  window?: number;
  rules?: RulesConfig;
  partners?: string[];
}

function withTrade(raw: Record<string, string[]>, startDay: number, t: Trade): Record<string, string[]> {
  const i = dayNum(t.give) - startDay;
  const j = dayNum(t.take) - startDay;
  const next: Record<string, string[]> = {};
  for (const g of Object.keys(raw)) next[g] = raw[g];
  next[t.group] = [...raw[t.group]];
  next[t.partner] = [...raw[t.partner]];
  next[t.group][i] = "";
  next[t.group][j] = t.type;
  next[t.partner][i] = t.type;
  next[t.partner][j] = "";
  return next;
}

/** The schedule after a trade (the whole schedule is rebuilt, so L/O and hours are recomputed). */
export function applyTrade(s: Schedule, t: Trade): Schedule {
  return buildSchedule(s.groups, s.startDay, withTrade(s.raw, s.startDay, t), s.shiftTypes, s.meta);
}

/** Error counts per rule for two groups over the weeks around the traded days, before vs after the trade. */
function localErrors(s: Schedule, t: Trade, rules: RulesConfig) {
  const i = dayNum(t.give);
  const j = dayNum(t.take);
  const lo = Math.min(i, j);
  const hi = Math.max(i, j);
  // slice with margin so night tails and rest chains at the edges are intact
  const a = Math.max(s.startDay, mondayOf(lo) - 28);
  const b = Math.min(s.endDay, mondayOf(hi) + 6 + 28);
  const slice = (raw: Record<string, string[]>) => {
    const out: Record<string, string[]> = {};
    for (const g of [t.group, t.partner]) out[g] = raw[g].slice(a - s.startDay, b - s.startDay + 1);
    return out;
  };
  const meta = { ...s.meta, handovers: [], stints: [], adjustmentWeeks: [], adminEnabled: false };
  const evalFrom = Math.max(a, mondayOf(lo) - 7);
  const evalTo = Math.min(b, mondayOf(hi) + 6 + 7);
  const run = (raw: Record<string, string[]>) => {
    const mini = buildSchedule([t.group, t.partner], a, slice(raw), s.shiftTypes, meta);
    // coverage is untouched by a like-for-like swap, and a two-group slice cannot judge it
    const r = runChecks(mini, evalFrom, evalTo, { ...rules, checkAdminCoverage: false });
    delete r.errorCounts.coverage;
    return r.errorCounts;
  };
  return { before: run(s.raw), after: run(withTrade(s.raw, s.startDay, t)) };
}

export function tradeIsValid(s: Schedule, t: Trade, rules: RulesConfig = DEFAULT_RULES): boolean {
  const { before, after } = localErrors(s, t, rules);
  for (const k of Object.keys(after) as RuleId[]) if ((after[k] ?? 0) > (before[k] ?? 0)) return false;
  return true;
}

/**
 * Every like-for-like swap for `group`'s shift on `date`: the partner is free that day and gives back a
 * shift of the same type on a day when `group` is free. Both people must still pass every rule
 * (no more violations than before the trade).
 */
export function findTrades(s: Schedule, group: string, date: string, opts: TradeOptions = {}): Trade[] {
  const rules = opts.rules ?? DEFAULT_RULES;
  const win = opts.window ?? 14;
  const i = dayNum(date);
  const type = s.raw[group][i - s.startDay];
  if (type !== "D" && type !== "N") return [];
  const out: Trade[] = [];
  for (const p of opts.partners ?? s.groups) {
    if (p === group || s.codes[p][i - s.startDay] !== "L") continue;
    for (let j = Math.max(s.startDay, i - win); j <= Math.min(s.endDay, i + win); j++) {
      if (j === i) continue;
      if (s.raw[p][j - s.startDay] !== type || s.codes[group][j - s.startDay] !== "L") continue;
      const t: Trade = { group, partner: p, type, give: isoOf(i), take: isoOf(j) };
      if (tradeIsValid(s, t, rules)) out.push(t);
    }
  }
  return out;
}

/** Longest run of L days that contains both a Saturday and the following Sunday, inside [from, to]. */
export function longestWeekendBreak(s: Schedule, group: string, from: number, to: number): { start: number; length: number } {
  let best = { start: from, length: 0 };
  let runStart = -1;
  const consider = (endExcl: number) => {
    if (runStart < 0) return;
    const len = endExcl - runStart;
    let hasWeekend = false;
    for (let d = runStart; d < endExcl - 1; d++) if (((d + 3) % 7 + 7) % 7 === 5) hasWeekend = true; // a Saturday followed by a Sunday in the run
    if (hasWeekend && len > best.length) best = { start: runStart, length: len };
  };
  for (let d = from; d <= to; d++) {
    if (s.codes[group][d - s.startDay] === "L") {
      if (runStart < 0) runStart = d;
    } else {
      consider(d);
      runStart = -1;
    }
  }
  consider(to + 1);
  return best;
}

export interface BreakResult {
  length: number;
  start: string;
  trades: Trade[];
}

/**
 * The longest weekend-containing L block reachable with up to `nTrades` like-for-like trades by `group`,
 * inside [from, from + weeks). Trades are searched on every shift of the group in that range.
 */
export function bestBreakWithTrades(
  s: Schedule,
  group: string,
  nTrades: number,
  opts: { from: string; weeks: number; rules?: RulesConfig; window?: number },
): { baseline: BreakResult; best: BreakResult } {
  const from = dayNum(opts.from);
  const to = from + opts.weeks * 7 - 1;
  const base = longestWeekendBreak(s, group, from, to);
  const baseline: BreakResult = { length: base.length, start: isoOf(base.start), trades: [] };
  let best = baseline;

  const search = (cur: Schedule, left: number, done: Trade[]) => {
    if (left === 0) return;
    for (let d = from; d <= to; d++) {
      if (!["D", "N"].includes(cur.raw[group][d - cur.startDay])) continue;
      for (const t of findTrades(cur, group, isoOf(d), { rules: opts.rules, window: opts.window })) {
        const next = applyTrade(cur, t);
        const b = longestWeekendBreak(next, group, from, to);
        const trades = [...done, t];
        if (b.length > best.length) best = { length: b.length, start: isoOf(b.start), trades };
        search(next, left - 1, trades);
      }
    }
  };
  search(s, nTrades, []);
  return { baseline, best };
}
