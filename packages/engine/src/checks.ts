import { DEFAULT_RULES } from "./defaults";
import { dayNum, fmtEs, isoOf, weekday } from "./dates";
import { clampWindow, splitWeeks, weekMinutes } from "./schedule";
import type { RulesConfig, Schedule, Window } from "./types";

export type RuleId =
  | "coverage"
  | "adminCoverage"
  | "weeklyHours"
  | "freeDays"
  | "consecutiveFree"
  | "restAfterNight"
  | "restTooShort"
  | "shortRest"
  | "sameDay"
  | "workRun"
  | "weekendRun";

export type Severity = "error" | "warn" | "info";

export interface Violation {
  date: string;
  day: number;
  group: string | null;
  rule: RuleId;
  severity: Severity;
  detail: string;
}

export interface CheckResult {
  window: Window;
  from: string;
  to: string;
  violations: Violation[];
  /** Count of `error` violations by rule. */
  errorCounts: Partial<Record<RuleId, number>>;
  errors: number;
  warnings: number;
  /** Short rests used (allowed exceptions), by type. */
  shortRests: Record<string, number>;
  completeWeeks: number;
  partialWeeks: { start: string; end: string; days: number }[];
  /** Max Mon–Sun hours across groups in complete weeks. */
  maxWeekHours: number;
  /** Max hours in any rolling 7 calendar days across groups. */
  maxRolling7Hours: number;
  /** Longest run of consecutive work days (days that are not L) over all groups, with where it happens. */
  longestWorkRun: { days: number; group: string | null; from: string | null; to: string | null };
  /** Longest run of consecutive complete weeks without a free Saturday or Sunday, over all groups. */
  longestWeekendRun: { weeks: number; group: string | null; from: string | null; to: string | null };
}

/** A maximal run: epoch days `from`..`to` inclusive, `length` days (work runs) or weeks (weekend runs). */
export interface Run {
  length: number;
  from: number;
  to: number;
}

/** Maximal runs of consecutive work days (code is not L) of group `g` inside the window. */
export function workRuns(s: Schedule, g: string, w: Window): Run[] {
  const runs: Run[] = [];
  let start = -1;
  for (let d = w.from; d <= w.to + 1; d++) {
    const work = d <= w.to && s.codes[g][d - s.startDay] !== "L";
    if (work && start < 0) start = d;
    else if (!work && start >= 0) {
      runs.push({ length: d - start, from: start, to: d - 1 });
      start = -1;
    }
  }
  return runs;
}

/**
 * Maximal runs of consecutive complete weeks in which the group has no free day on the weekend (Saturday and Sunday
 * both worked). `mondays` are the complete weeks in order; `from`/`to` are the first Monday and the last Sunday.
 */
export function weekendRuns(s: Schedule, g: string, mondays: number[]): Run[] {
  const runs: Run[] = [];
  let first = -1;
  let n = 0;
  const flush = (lastMonday: number) => {
    if (n > 0) runs.push({ length: n, from: first, to: lastMonday + 6 });
    n = 0;
  };
  let prev = -1;
  for (const m of mondays) {
    const i = m - s.startDay;
    const none = s.codes[g][i + 5] !== "L" && s.codes[g][i + 6] !== "L";
    if (none && (n === 0 || m - prev === 7)) {
      if (n === 0) first = m;
      n++;
    } else {
      flush(prev);
      if (none) {
        first = m;
        n = 1;
      }
    }
    prev = m;
  }
  flush(prev);
  return runs;
}

export function rolling7MaxMinutes(s: Schedule, g: string, w: Window): number {
  const m = s.minutes[g];
  let sum = 0;
  let best = 0;
  for (let d = w.from; d <= w.to; d++) {
    sum += m[d - s.startDay];
    if (d - 7 >= w.from) sum -= m[d - 7 - s.startDay];
    if (d - w.from >= 6 && sum > best) best = sum;
  }
  return best;
}

export function runChecks(
  s: Schedule,
  from?: string | number,
  to?: string | number,
  rules: RulesConfig = DEFAULT_RULES,
): CheckResult {
  const toDay = (v: string | number | undefined) =>
    v === undefined ? undefined : typeof v === "number" ? v : dayNum(v);
  const w = clampWindow(s, toDay(from), toDay(to));
  const out: Violation[] = [];
  const add = (day: number, group: string | null, rule: RuleId, severity: Severity, detail: string) =>
    out.push({ date: isoOf(day), day, group, rule, severity, detail });

  // ---- coverage (every day: exactly 1 D and 1 N starting) ----
  for (let d = w.from; d <= w.to; d++) {
    let nd = 0;
    let nn = 0;
    for (const g of s.groups) {
      const c = s.codes[g][d - s.startDay];
      if (c === "D") nd++;
      else if (c === "N") nn++;
    }
    if (nd !== 1) add(d, null, "coverage", "error", `${nd} turnos de día (se necesita 1)`);
    if (nn !== 1) add(d, null, "coverage", "error", `${nn} turnos de noche (se necesita 1)`);
  }

  // ---- admin coverage Mon–Fri (exception: outgoing group's Monday after a Sunday night) ----
  if (rules.checkAdminCoverage && s.meta.adminEnabled) {
    const skipped = new Set(s.meta.handovers.filter((h) => h.mondaySkipped).map((h) => h.date));
    // Allowed exception, also recognised in schedules without handover metadata (imports):
    // a weekday (usually Monday) whose would-be admin group is coming off a night and starts admin the next day.
    const excused = (d: number) =>
      skipped.has(isoOf(d)) ||
      s.groups.some((g) => {
        const i = d - s.startDay;
        return s.codes[g][i] === "O" && s.codes[g][i + 1] === "A" && s.codes[g][i - 1] === "N";
      });
    for (let d = w.from; d <= w.to; d++) {
      if (weekday(d) > 4) continue;
      const anyAdmin = s.groups.some((g) => s.codes[g][d - s.startDay] === "A");
      if (!anyAdmin && !excused(d)) add(d, null, "adminCoverage", "error", "nadie en administración");
    }
  }

  // ---- weekly hours / free days ----
  const weeks = splitWeeks(w);
  let maxWeekMin = 0;
  const considered: { monday: number; partial?: { start: number; end: number } }[] = weeks.complete.map((m) => ({
    monday: m,
  }));
  if (rules.includePartialWeeks) {
    for (const p of weeks.partial) considered.push({ monday: p.start - (weekday(p.start)), partial: p });
  }
  for (const wk of considered) {
    const lo = Math.max(wk.monday, w.from);
    const hi = Math.min(wk.monday + 6, w.to);
    for (const g of s.groups) {
      const min = weekMinutes(s, g, wk.monday);
      // only count hours inside the window for partial weeks
      let mins = min;
      if (wk.partial) {
        mins = 0;
        for (let d = lo; d <= hi; d++) mins += s.minutes[g][d - s.startDay];
      } else if (min > maxWeekMin) maxWeekMin = min;
      if (mins > rules.weeklyCap * 60) {
        add(wk.monday, g, "weeklyHours", "error", `${+(mins / 60).toFixed(2)} h > ${rules.weeklyCap} h (semana del ${fmtEs(wk.monday)})`);
      }
      let free = 0;
      let pair = false;
      let prevL = false;
      for (let d = lo; d <= hi; d++) {
        const isL = s.codes[g][d - s.startDay] === "L";
        if (isL) {
          free++;
          if (prevL) pair = true;
        }
        prevL = isL;
      }
      if (free < rules.minFreeDays) {
        add(wk.monday, g, "freeDays", "error", `${free} días libres < ${rules.minFreeDays} (semana del ${fmtEs(wk.monday)})`);
      } else if (rules.preferConsecutiveFree && !pair) {
        add(wk.monday, g, "consecutiveFree", "warn", `sin 2 días libres consecutivos (semana del ${fmtEs(wk.monday)})`);
      }
    }
  }

  // ---- longest runs of work days / weeks without a free weekend day ----
  let longestWork: CheckResult["longestWorkRun"] = { days: 0, group: null, from: null, to: null };
  let longestWeekend: CheckResult["longestWeekendRun"] = { weeks: 0, group: null, from: null, to: null };
  const maxWork = rules.maxConsecutiveWorkDays ?? null;
  const maxWeekend = rules.maxWeeksWithoutFreeWeekendDay ?? null;
  for (const g of s.groups) {
    for (const r of workRuns(s, g, w)) {
      if (r.length > longestWork.days) longestWork = { days: r.length, group: g, from: isoOf(r.from), to: isoOf(r.to) };
      if (maxWork !== null && r.length > maxWork) {
        add(r.from, g, "workRun", "error", `${r.length} días consecutivos de trabajo (límite ${maxWork}): ${fmtEs(r.from)} → ${fmtEs(r.to)}`);
      }
    }
    for (const r of weekendRuns(s, g, weeks.complete)) {
      if (r.length > longestWeekend.weeks) longestWeekend = { weeks: r.length, group: g, from: isoOf(r.from), to: isoOf(r.to) };
      if (maxWeekend !== null && r.length > maxWeekend) {
        add(r.from, g, "weekendRun", "error", `${r.length} semanas consecutivas sin sábado ni domingo libre (límite ${maxWeekend}): ${fmtEs(r.from)} → ${fmtEs(r.to)}`);
      }
    }
  }

  // ---- rest between shifts ----
  const shortRests: Record<string, number> = {};
  for (const g of s.groups) {
    const bl = s.blocks[g];
    for (let i = 1; i < bl.length; i++) {
      const prev = bl[i - 1];
      const next = bl[i];
      if (next.day < w.from || next.day > w.to) continue;
      const gap = (next.start - prev.restEnd) / 60;
      if (gap < 0) {
        add(next.day, g, "sameDay", "error", `${prev.type} del ${fmtEs(prev.day)} se superpone con ${next.type} del ${fmtEs(next.day)}`);
        continue;
      }
      if (prev.type === "N") {
        if (gap < rules.restAfterNight) {
          add(next.day, g, "restAfterNight", "error", `${gap} h después de una noche (se necesitan ${rules.restAfterNight} h) antes de ${next.type}`);
        }
        continue;
      }
      if (prev.type === "A" && next.type === "A") continue;
      if (gap >= rules.restDefault) continue;
      const key = `${prev.type}>${next.type}`;
      const ex = (rules.shortRests as Record<string, { allowed: boolean; hours: number } | undefined>)[key];
      if (ex && ex.allowed && gap >= ex.hours) {
        shortRests[key] = (shortRests[key] ?? 0) + 1;
        add(next.day, g, "shortRest", "info", `${key} con ${gap} h de descanso`);
      } else {
        add(next.day, g, "restTooShort", "error", `${key} con solo ${gap} h de descanso (se necesitan ${ex?.allowed ? ex.hours : rules.restDefault} h)`);
      }
    }
  }

  let maxRolling = 0;
  for (const g of s.groups) maxRolling = Math.max(maxRolling, rolling7MaxMinutes(s, g, w));

  const errorCounts: CheckResult["errorCounts"] = {};
  let errors = 0;
  let warnings = 0;
  for (const v of out) {
    if (v.severity === "error") {
      errors++;
      errorCounts[v.rule] = (errorCounts[v.rule] ?? 0) + 1;
    } else if (v.severity === "warn") warnings++;
  }
  out.sort((a, b) => a.day - b.day || a.rule.localeCompare(b.rule));
  return {
    window: w,
    from: isoOf(w.from),
    to: isoOf(w.to),
    violations: out,
    errorCounts,
    errors,
    warnings,
    shortRests,
    completeWeeks: weeks.complete.length,
    partialWeeks: weeks.partial.map((p) => ({ start: isoOf(p.start), end: isoOf(p.end), days: p.days })),
    maxWeekHours: maxWeekMin / 60,
    maxRolling7Hours: maxRolling / 60,
    longestWorkRun: longestWork,
    longestWeekendRun: longestWeekend,
  };
}
