import { DEFAULT_PAY, payApproaches, payMonthly, dayNum, type RulesConfig } from "@rotation/engine";
import type { Analysis } from "./analysis";

export type Status = "pass" | "warn" | "fail" | "info";
export type TabId = "overview" | "calendar" | "pattern" | "checks" | "compare" | "holidays" | "pay" | "trades" | "optimise" | "editor" | "why";

export interface Tile {
  id: string;
  title: string;
  /** The big number or word. */
  value: string;
  /** One plain sentence. */
  detail: string;
  status: Status;
  tab: TabId;
  tabLabel: string;
}

export interface Verdict {
  status: Status;
  headline: string;
  sub: string;
  tiles: Tile[];
  /** Plain-language bullets: what is good, what is not. */
  good: string[];
  /** Things to watch; `fail` = a hard-rule breach, `warn` = a softer concern. */
  bad: { text: string; level: "fail" | "warn" }[];
  caveats: string[];
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const avg = (v: number[]) => v.reduce((a, b) => a + b, 0) / (v.length || 1);

export function buildVerdict(a: Analysis, rules: RulesConfig): Verdict {
  const { check: c, metrics: m } = a;
  const g = m.groups;
  const f = m.fairness;
  const e = c.errorCounts;
  const weeksN = c.completeWeeks;
  const tiles: Tile[] = [];

  // ---- weekly hours ----
  const hrs = e.weeklyHours ?? 0;
  tiles.push({
    id: "hours",
    title: `Weekly hours (cap ${rules.weeklyCap} h)`,
    value: `${c.maxWeekHours} h`,
    detail: hrs ? `${plural(hrs, "group-week")} go over the cap. Peak week: ${c.maxWeekHours} h.` : `No group works more than ${rules.weeklyCap} h in any Mon–Sun week.`,
    status: hrs ? "fail" : "pass",
    tab: "checks",
    tabLabel: "See the weeks",
  });

  // ---- free days ----
  const minFree = Math.min(...g.map((x) => x.freePerWeek.min));
  const fd = e.freeDays ?? 0;
  const pair = avg(g.map((x) => x.consecutivePairShare));
  tiles.push({
    id: "free",
    title: `Free days (min ${rules.minFreeDays} a week)`,
    value: `${minFree} min`,
    detail: fd
      ? `${plural(fd, "group-week")} have fewer than ${rules.minFreeDays} free days.`
      : pair < 1
        ? `Always at least ${rules.minFreeDays}, but only ${pct(pair)} of weeks have two in a row.`
        : `Always at least ${rules.minFreeDays}, and always two in a row.`,
    status: fd ? "fail" : pair < 1 ? "warn" : "pass",
    tab: "checks",
    tabLabel: "See the weeks",
  });

  // ---- rest ----
  const restErr = (e.restAfterNight ?? 0) + (e.restTooShort ?? 0) + (e.sameDay ?? 0);
  const shortN = Object.values(c.shortRests).reduce((x, y) => x + y, 0);
  tiles.push({
    id: "rest",
    title: "Rest between shifts",
    value: restErr ? `${restErr} breaches` : "OK",
    detail: restErr
      ? "Some shifts start too soon after the previous one (24 h are needed after a night)."
      : shortN
        ? `Every night is followed by 24 h of rest. ${plural(shortN, "allowed short rest")} used.`
        : "Every night is followed by at least 24 h of rest; no short rests were needed.",
    status: restErr ? "fail" : "pass",
    tab: "checks",
    tabLabel: "Details",
  });

  // ---- coverage ----
  const cov = (e.coverage ?? 0) + (e.adminCoverage ?? 0);
  tiles.push({
    id: "coverage",
    title: "24/7 coverage",
    value: cov ? `${cov} gaps` : "Full",
    detail: cov
      ? e.adminCoverage && !e.coverage
        ? `Always one day and one night crew, but admin is missing on ${plural(e.adminCoverage, "weekday")}.`
        : `${plural(cov, "day")} without exactly one day and one night crew.`
      : a.schedule.meta.adminEnabled
        ? "One day crew, one night crew and an admin group every weekday."
        : "Exactly one day crew and one night crew every day.",
    status: cov ? "fail" : "pass",
    tab: "checks",
    tabLabel: "Details",
  });

  // ---- holidays ----
  const ms = f.maxStreak;
  const holStatus: Status = ms >= 4 || f.both2431 > 3 ? "fail" : ms >= 3 || f.both2431 > 0 ? "warn" : "pass";
  const top = f.streaks[0];
  tiles.push({
    id: "holidays",
    title: "Holiday fairness",
    value: f.years.length > 1 ? `${ms}-yr streak` : "n/a",
    detail:
      f.years.length < 2
        ? "Widen the interval to several years to judge holiday fairness."
        : `${f.repeats} times a group works the same shift on the same holiday as last year${top ? `; longest run: group ${top.group} on ${top.name}, ${top.fromYear}–${top.toYear}` : ""}.${f.both2431 ? ` The same group works the night of both 24 and 31 Dec ${plural(f.both2431, "time")} (${f.both2431List.slice(0, 3).map((x) => `${x.group} in ${x.year}`).join(", ")}${f.both2431 > 3 ? ", …" : ""}).` : ""}`,
    status: f.years.length < 2 ? "info" : holStatus,
    tab: "holidays",
    tabLabel: "Holiday map",
  });

  // ---- balance ----
  const dn = [...g.map((x) => x.D), ...g.map((x) => x.N)];
  const spread = Math.max(Math.max(...g.map((x) => x.D)) - Math.min(...g.map((x) => x.D)), Math.max(...g.map((x) => x.N)) - Math.min(...g.map((x) => x.N)));
  const rel = spread / (avg(dn) || 1);
  tiles.push({
    id: "balance",
    title: "Day / night balance",
    value: spread === 0 ? "Equal" : `${spread} apart`,
    detail: `Every group gets ${Math.min(...g.map((x) => x.D))}–${Math.max(...g.map((x) => x.D))} day and ${Math.min(...g.map((x) => x.N))}–${Math.max(...g.map((x) => x.N))} night shifts.`,
    status: rel <= 0.02 ? "pass" : rel <= 0.05 ? "warn" : "fail",
    tab: "compare",
    tabLabel: "Per group",
  });

  // ---- weekends ----
  const wk = avg(g.map((x) => x.weekendOffShare));
  tiles.push({
    id: "weekends",
    title: "Full weekends off",
    value: pct(wk),
    detail: `On average a group has Saturday and Sunday both free in ${pct(wk)} of weeks.`,
    status: "info",
    tab: "compare",
    tabLabel: "Per group",
  });

  // ---- longest stretches of work ----
  const wr = c.longestWorkRun;
  const we = c.longestWeekendRun;
  const maxWork = rules.maxConsecutiveWorkDays ?? null;
  const maxWe = rules.maxWeeksWithoutFreeWeekendDay ?? null;
  const workErr = e.workRun ?? 0;
  const weErr = e.weekendRun ?? 0;
  tiles.push({
    id: "stretches",
    title: "Longest stretches without rest",
    value: `${wr.days} work days`,
    detail:
      `Most consecutive work days${wr.group ? ` (group ${wr.group}, from ${wr.from})` : ""}${maxWork !== null ? `, limit ${maxWork}` : ""}. ` +
      `Most weeks in a row with no free Saturday or Sunday: ${we.weeks}${maxWe !== null ? ` (limit ${maxWe})` : ""}.` +
      (maxWork === null && maxWe === null ? " Set limits under “Rules and thresholds” to have them checked." : ""),
    status: workErr || weErr ? "fail" : "info",
    tab: "checks",
    tabLabel: "Details",
  });

  // ---- breaks, heavy stretches ----
  const lr = [Math.min(...g.map((x) => x.longestL)), Math.max(...g.map((x) => x.longestL))];
  const b4 = [Math.min(...g.map((x) => x.breaks4)), Math.max(...g.map((x) => x.breaks4))];
  const b7 = [Math.min(...g.map((x) => x.breaks7)), Math.max(...g.map((x) => x.breaks7))];
  const dense = Math.max(...g.map((x) => x.longestDense.weeks));
  const r2 = (r: number[]) => (r[0] === r[1] ? `${r[0]}` : `${r[0]}–${r[1]}`);
  tiles.push({
    id: "breaks",
    title: "Longest break and heaviest stretch",
    value: `${r2(lr)} days off`,
    detail: `Longest free run per group. Breaks of 4+ days: ${r2(b4)}; of 7+ days: ${r2(b7)}. Longest run of 36 h+ weeks: ${dense} ${dense === 1 ? "week" : "weeks"} in a row.`,
    status: "info",
    tab: "compare",
    tabLabel: "Per group",
  });

  // ---- equality per cycle ----
  const cy = m.cycles;
  if (cy && cy.cycles.length) {
    tiles.push({
      id: "cycles",
      title: `Equality per ${cy.weeks}-week cycle`,
      value: cy.allEqual ? "Identical" : `${cy.equalCount} of ${cy.cycles.length} equal`,
      detail: cy.allEqual
        ? `In each of the ${cy.cycles.length} full cycles every group gets exactly the same day, night and admin shifts and hours.`
        : `Groups differ in ${cy.cycles.length - cy.equalCount} of ${cy.cycles.length} full cycles; the gap evens out only over several cycles.`,
      status: cy.allEqual ? "pass" : "info",
      tab: "compare",
      tabLabel: "Per group",
    });
  }

  // ---- pay ----
  try {
    const mo = payMonthly(a.schedule, DEFAULT_PAY, dayNum(a.from), dayNum(a.to));
    if (mo.months.length) {
      const ap = payApproaches(mo);
      tiles.push({
        id: "pay",
        title: "Extra pay (default legal reading)",
        value: pct(ap.approaches[0].avg),
        detail: `Averaged over everyone and every month, overtime and night premiums add about ${pct(ap.approaches[0].avg)} to base salary. Peak month: ${pct(ap.approaches[1].max)}.`,
        status: "info",
        tab: "pay",
        tabLabel: "Pay detail",
      });
    }
  } catch {
    /* pay is optional context */
  }

  // ---- headline ----
  const hard = [hrs && "weekly hours", fd && "free days", restErr && "rest", cov && "coverage", workErr && "consecutive work days", weErr && "weekends"].filter(Boolean) as string[];
  const status: Status = hard.length ? "fail" : tiles.some((t) => t.status === "warn") ? "warn" : "pass";
  const headline = hard.length
    ? `Does not meet the rules: ${hard.join(", ")}`
    : status === "warn"
      ? "Meets every labour rule, with fairness caveats"
      : "Meets every labour rule";
  const sub = hard.length
    ? `${plural(c.errors, "violation")} across ${plural(weeksN, "complete week")}. The tiles below show which rules fail and by how much.`
    : `Checked ${plural(weeksN, "complete week")} for ${a.schedule.groups.length} groups from ${a.from} to ${a.to}: no group exceeds ${rules.weeklyCap} h, every week has at least ${rules.minFreeDays} free days, and rest rules hold.`;

  const good: string[] = [];
  const bad: { text: string; level: "fail" | "warn" }[] = [];
  if (!hrs) good.push(`Hours stay within ${rules.weeklyCap} h every week (peak rolling 7 days: ${c.maxRolling7Hours} h).`);
  else bad.push({ level: "fail", text: `${plural(hrs, "group-week")} exceed ${rules.weeklyCap} h (peak ${c.maxWeekHours} h).` });
  if (!fd) good.push(`Everyone gets at least ${rules.minFreeDays} free days every week${pair === 1 ? ", always together" : ""}.`);
  else bad.push({ level: "fail", text: `${plural(fd, "group-week")} fall below ${rules.minFreeDays} free days.` });
  if (wk >= 0.4) good.push(`Plenty of weekends: ${pct(wk)} of weeks have Saturday and Sunday free.`);
  if (ms >= 3 && f.years.length > 1) bad.push({ level: "warn", text: `The same group can work the same shift on the same holiday ${ms} years running.` });
  if (f.years.length > 1 && f.both2431 > 0) bad.push({ level: "warn", text: `The same group works the NIGHT of both 24 and 31 Dec in ${plural(f.both2431, "year")}: ${f.both2431List.map((x) => `${x.group} ${x.year}`).join(", ")}.` });
  if (f.years.length > 1 && ms <= 2 && f.both2431 === 0) good.push("No group repeats the same holiday shift more than two years in a row.");
  if (restErr) bad.push({ level: "fail", text: "Some shifts start before the required rest (24 h after a night)." });
  if (workErr) bad.push({ level: "fail", text: `${plural(workErr, "run")} of more than ${maxWork} consecutive work days (longest ${wr.days}).` });
  else if (maxWork !== null) good.push(`No group works more than ${maxWork} days in a row (longest ${wr.days}).`);
  if (weErr) bad.push({ level: "fail", text: `${plural(weErr, "run")} of more than ${maxWe} weeks without a free Saturday or Sunday (longest ${we.weeks}).` });
  else if (maxWe !== null) good.push(`No group goes more than ${maxWe} weeks without a free Saturday or Sunday (longest ${we.weeks}).`);
  if (cov) bad.push({ level: "fail", text: `Coverage gaps on ${plural(cov, "day")}.` });
  if (a.schedule.meta.handovers.length) {
    const sk = m.handovers.mondaySkipped;
    if (sk) bad.push({ level: "warn", text: `${sk} of ${m.handovers.total} admin handovers start on Tuesday because the group comes off a Sunday night.` });
  }

  const caveats: string[] = [];
  if (c.partialWeeks.length) caveats.push("Partial weeks at the edges of the interval are shown but not judged for hours or free days.");
  if (shortN) caveats.push(`${plural(shortN, "allowed short rest")} (for example day → admin after 12 h) are counted, not treated as violations.`);
  caveats.push("The 40 h cap is per calendar week (Mon–Sun) by clock hours; admin counts 8 h. Pay readings must be confirmed with a labour lawyer.");

  return { status, headline, sub, tiles, good, bad, caveats };
}

export interface Ranked {
  a: Analysis;
  errors: number;
  score: number;
}

/** Order proposals: fewest rule errors first, then the lower fairness score. */
export function rank(items: Analysis[]): Ranked[] {
  return items
    .map((a) => ({ a, errors: a.check.errors, score: a.metrics.fairness.score }))
    .sort((x, y) => x.errors - y.errors || x.score - y.score);
}
