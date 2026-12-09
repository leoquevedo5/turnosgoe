#!/usr/bin/env tsx
import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_FAIRNESS_WEIGHTS,
  DEFAULT_RULES,
  SEEDS,
  computeMetrics,
  optimiseStints,
  proposalsFromJson,
  planHolidaySwaps,
  searchPatterns,
  dayNum,
  generateSchedule,
  isoOf,
  runChecks,
  stintTable,
  validateProposal,
  type Proposal,
  type RulesConfig,
} from "@rotation/engine";
import { exportProposalXlsx, importSchedule } from "@rotation/excel";

const HELP = `rotation — define, generate and audit 24/7 shift rotations

Usage
  rotation list                                       list the seeded proposals
  rotation check <proposal.json|seedId|file.xlsx> [options]
  rotation compare <a> <b> [c …] [options]
  rotation import <file.xlsx> [--out proposal.json]   import their Excel layout
  rotation export <proposal.json|seedId> --xlsx out.xlsx [options]
  rotation swaps <proposal.json|seedId> [--allow-44h] [--allow-1free] [--out overrides.json]
                                                      plan holiday swaps year by year
  rotation patterns [--rows 5] [--max 2000] [--top 10]
                                                      search week-offset patterns that satisfy every rule
  rotation optimise <proposal.json|seedId> [--iterations N] [--seed S] [--min 2] [--max 8]
                    [--preferred K] [--repeats-first] [--out proposal.json]
                                                      simulated annealing over admin stint lengths

Options
  --from YYYY-MM-DD     analysis window start (default: the proposal's start date)
  --to YYYY-MM-DD       analysis window end (default: --years/--weeks after --from)
  --years N | --weeks N window length (default: 1 year)
  --json                full result as JSON
  --csv                 per-group metrics as CSV (check) or a comparison table (compare)
  --violations          list every violation (check)
  --cap H               weekly hours cap (default 40)
  --min-free N          minimum free days per week (default 2)
  --max-work-days N     fail runs of more than N consecutive work days (days that are not free; off by default)
  --max-weekend-weeks N fail runs of more than N consecutive weeks with no free Saturday or Sunday (off by default)
  --no-short-rests      treat the 12/12/15 h short-rest exceptions as violations
  --san-salvador        also track 3 and 5 Aug as holidays
  --allow-44h / --allow-1free   (swaps) relax the cap / free days only in swap weeks
  --repeats-first       (optimise) weight consecutive-year repeats over spreads
Exit status of "check" is 1 when the proposal has rule errors (useful in CI).`;

type Args = { _: string[]; [k: string]: string | boolean | string[] };

function parse(argv: string[]): Args {
  const a: Args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t.startsWith("--")) {
      const k = t.slice(2);
      const nx = argv[i + 1];
      if (nx !== undefined && !nx.startsWith("--") && !["json", "csv", "violations", "no-short-rests", "san-salvador", "allow-44h", "allow-1free", "repeats-first"].includes(k)) {
        a[k] = nx;
        i++;
      } else a[k] = true;
    } else a._.push(t);
  }
  return a;
}

function loadProposal(full: string): Proposal {
  const hash = full.lastIndexOf("#");
  const ref = hash > 0 && !fs.existsSync(full) ? full.slice(0, hash) : full;
  const pick = ref !== full ? full.slice(hash + 1) : undefined;
  const seed = SEEDS.find((s) => s.id === ref);
  if (seed) return seed;
  if (!fs.existsSync(ref)) throw new Error(`"${ref}" is neither a seed id (${SEEDS.map((s) => s.id).join(", ")}) nor a file.`);
  if (/\.xlsx?$/i.test(ref)) {
    const r = importSchedule(new Uint8Array(fs.readFileSync(ref)), { id: path.basename(ref).replace(/\.[^.]+$/, ""), name: path.basename(ref) });
    for (const w of r.warnings) console.error("warning:", w);
    return r.proposal;
  }
  const list = proposalsFromJson(fs.readFileSync(ref, "utf8"));
  if (pick) {
    const one = list.find((p) => p.id === pick);
    if (!one) throw new Error(`No proposal "${pick}" in ${ref} (has ${list.map((p) => p.id).join(", ")}).`);
    return one;
  }
  if (list.length > 1) console.error(`note: ${ref} holds ${list.length} proposals (${list.map((p) => p.id).join(", ")}); using the first. Pass "${ref}#<id>" for another.`);
  return list[0];
}

function window(p: Proposal, a: Args) {
  const from = (a.from as string) ?? p.analysisFrom ?? p.startDate ?? "2027-01-04";
  let to = a.to as string | undefined;
  if (!to) {
    const days = a.weeks ? +a.weeks * 7 : a.years ? Math.round(+a.years * 365.25 / 7) * 7 : 364;
    to = isoOf(dayNum(from) + days - 1);
  }
  return { from, to };
}

function rulesOf(a: Args): RulesConfig {
  const r: RulesConfig = JSON.parse(JSON.stringify(DEFAULT_RULES));
  if (a.cap) r.weeklyCap = +a.cap;
  if (a["min-free"]) r.minFreeDays = +a["min-free"];
  if (a["max-work-days"]) r.maxConsecutiveWorkDays = +a["max-work-days"];
  if (a["max-weekend-weeks"]) r.maxWeeksWithoutFreeWeekendDay = +a["max-weekend-weeks"];
  if (a["no-short-rests"]) for (const k of Object.keys(r.shortRests)) (r.shortRests as any)[k].allowed = false;
  return r;
}

const pct = (x: number) => `${(x * 100).toFixed(0)}%`;
const rg = (r: [number, number]) => (r[0] === r[1] ? `${r[0]}` : `${r[0]}–${r[1]}`);
const minmax = (v: number[]): [number, number] => [Math.min(...v), Math.max(...v)];
const csvCell = (v: unknown) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
const toCsv = (rows: unknown[][]) => rows.map((r) => r.map(csvCell).join(",")).join("\n");

function analyse(p: Proposal, a: Args) {
  const problems = validateProposal(p);
  const { from, to } = window(p, a);
  const s = generateSchedule(p, to);
  const check = runChecks(s, from, to, rulesOf(a));
  const metrics = computeMetrics(s, { from, to, holidays: { sanSalvador: !!a["san-salvador"] } });
  return { p, s, check, metrics, problems, from, to };
}

function summaryRow(r: ReturnType<typeof analyse>) {
  const { check: c, metrics: m } = r;
  const g = m.groups;
  const errs = Object.entries(c.errorCounts).map(([k, v]) => `${k}:${v}`).join(" ") || "none";
  return {
    id: r.p.id,
    violations: errs,
    maxWeekHours: c.maxWeekHours,
    maxRolling7: c.maxRolling7Hours,
    minFree: Math.min(...g.map((x) => x.freePerWeek.min)),
    consecutivePair: pct(g.reduce((a, x) => a + x.consecutivePairShare, 0) / g.length),
    weekendsOff: pct(g.reduce((a, x) => a + x.weekendOffShare, 0) / g.length),
    handovers: `${m.handovers.total}/${m.handovers.mondaySkipped}`,
    adminWeeks: rg(minmax(g.map((x) => x.adminWeeks))),
    D: rg(m.fairness.spreads.D),
    N: rg(m.fairness.spreads.N),
    holidayShifts: rg(m.fairness.spreads.holidayShifts),
    eveNights: rg(m.fairness.spreads.eveNights),
    repeats: m.fairness.repeats,
    maxStreak: `${m.fairness.maxStreak} (${m.fairness.streaks3})`,
    longestWorkRun: rg(minmax(g.map((x) => x.longestWork.days))),
    weeksNoFreeWeekendDay: rg(minmax(g.map((x) => x.longestNoWeekendFree.weeks))),
    longestFreeRun: rg(minmax(g.map((x) => x.longestL))),
    breaks4plus: rg(minmax(g.map((x) => x.breaks4))),
    breaks7plus: rg(minmax(g.map((x) => x.breaks7))),
    longestDense: rg(minmax(g.map((x) => x.longestDense.weeks))),
    cycleEquality: m.cycles ? `${m.cycles.equalCount}/${m.cycles.cycles.length} equal (${m.cycles.weeks} wk)` : "n/a",
    both2431: `${m.fairness.both2431} / ${m.fairness.both2431Nights}`,
    score: m.fairness.score,
  };
}

function printCheck(r: ReturnType<typeof analyse>, a: Args) {
  const { p, check: c, metrics: m, s } = r;
  console.log(`\n${p.name}  [${p.id}]`);
  console.log(`window ${r.from} → ${r.to}: ${c.completeWeeks} complete weeks${c.partialWeeks.length ? `, ${c.partialWeeks.length} partial (excluded from weekly checks)` : ""}`);
  for (const e of r.problems.errors) console.log(`  INVALID: ${e}`);
  for (const e of r.problems.coverage) console.log(`  pattern coverage: ${e}`);
  console.log(`\nRules: ${c.errors === 0 ? "all hard rules pass" : `${c.errors} violations`}${c.warnings ? `, ${c.warnings} warnings` : ""}`);
  for (const [k, v] of Object.entries(c.errorCounts)) console.log(`  ✗ ${k}: ${v}`);
  const lim = (v: number | null | undefined) => (v ? `limit ${v}` : "no limit set");
  console.log(`  longest run of work days ${c.longestWorkRun.days}${c.longestWorkRun.group ? ` (group ${c.longestWorkRun.group})` : ""}, ${lim(rulesOf(a).maxConsecutiveWorkDays)}; longest run of weeks with no free weekend day ${c.longestWeekendRun.weeks}${c.longestWeekendRun.group ? ` (group ${c.longestWeekendRun.group})` : ""}, ${lim(rulesOf(a).maxWeeksWithoutFreeWeekendDay)}`);
  for (const [k, v] of Object.entries(c.shortRests)) console.log(`  · short rest ${k}: ${v} (allowed exception)`);
  console.log(`  max Mon–Sun hours ${c.maxWeekHours}, max rolling 7 days ${c.maxRolling7Hours}`);
  console.log(`  handovers ${m.handovers.total}, Monday admin skipped ${m.handovers.mondaySkipped}, short-rest handovers ${m.handovers.shortRest}`);
  console.log(`\nGroup   D    N    A   hrs/wk(avg/max)  free/wk(avg/min)  pair  wkend  adminWk  holiday(nights)  eveN  24+31`);
  for (const g of m.groups) {
    console.log(
      `  ${g.group}  ${String(g.D).padStart(4)} ${String(g.N).padStart(4)} ${String(g.A).padStart(4)}   ` +
        `${g.weeklyHours.avg.toFixed(1).padStart(5)}/${String(g.weeklyHours.max).padEnd(5)}      ` +
        `${g.freePerWeek.avg.toFixed(2)}/${g.freePerWeek.min}        ${pct(g.consecutivePairShare).padStart(4)}  ${pct(g.weekendOffShare).padStart(4)}   ` +
        `${String(g.adminWeeks).padStart(5)}    ${String(g.holidayShifts).padStart(4)} (${g.holidayNights})        ${String(g.eveNights).padStart(3)}   ${g.both2431Years}`,
    );
  }
  console.log(`\nLongest runs (work days in a row / weeks in a row with no free Saturday or Sunday)`);
  for (const g of m.groups) {
    const wd = g.longestWork;
    const we = g.longestNoWeekendFree;
    console.log(`  ${g.group}  ${String(wd.days).padStart(3)} d${wd.start ? ` (${wd.start} → ${wd.end})` : ""} / ${we.weeks} wk${we.start ? ` (${we.start} → ${we.end})` : ""}`);
  }
  console.log(`\nTime off and heavy stretches: longest free run / breaks of 4+ days / breaks of 7+ days / longest dense stretch (weeks of 36 h+)`);
  for (const g of m.groups) {
    const d = g.longestDense;
    console.log(`  ${g.group}  ${String(g.longestL).padStart(3)} d / ${String(g.breaks4).padStart(4)} / ${String(g.breaks7).padStart(4)} / ${d.weeks} wk${d.start ? ` (from ${d.start})` : ""}`);
  }
  if (m.cycles) {
    const cy = m.cycles;
    console.log(`\nEquality per ${cy.weeks}-week cycle: ${cy.equalCount} of ${cy.cycles.length} full cycle(s) give every group identical D, N, A and hours${cy.allEqual ? " (all equal)" : ""}`);
    if (!cy.allEqual) {
      const sc = (x: { spread: { D: number; N: number; A: number } }) => x.spread.D + x.spread.N + x.spread.A;
      const worst = cy.cycles.reduce((a, b) => (sc(b) > sc(a) ? b : a));
      console.log(`  widest gap, cycle ${worst.index} (${worst.from} → ${worst.to}): D ±${worst.spread.D}, N ±${worst.spread.N}, A ±${worst.spread.A}, hours ±${worst.spread.hours}`);
    }
  }
  const f = m.fairness;
  console.log(`\nHoliday fairness (${f.years[0]}–${f.years.at(-1)}): repeats ${f.repeats}, max streak ${f.maxStreak} (${f.streaks3} pairs ≥3), 24+31 Dec ${f.both2431} (both nights ${f.both2431Nights}), score ${f.score}`);
  if (f.both2431List.length) {
    console.log(`  ! SAME GROUP WORKS THE NIGHT OF BOTH 24 AND 31 DEC in ${f.both2431List.length} group-year(s):`);
    for (const x of f.both2431List) console.log(`    ${x.year}  group ${x.group}: 24 Dec ${x.on24 === "N" ? "night" : "day"}, 31 Dec ${x.on31 === "N" ? "night" : "day"}`);
  } else if (f.years.length > 1) console.log(`  ok: no group works the night of both 24 and 31 Dec in the same year (day shifts are not flagged)`);
  for (const t of f.streaks.slice(0, 3)) console.log(`  longest: group ${t.group} works ${t.name} ${t.fromYear}–${t.toYear} (${t.len} years)`);
  if (s.meta.stints.length) {
    console.log(`\nFirst admin stints:`);
    for (const t of stintTable(s, r.from, r.to).slice(0, 4)) console.log(`  ${t.group}  ${t.from} → ${t.to}  ${t.weeks} wk  starts ${t.startsOn}`);
  }
  if (a.violations) {
    console.log("\nViolations:");
    for (const v of c.violations.filter((x) => x.severity !== "info")) console.log(`  ${v.date} ${v.group ?? "-"} ${v.rule}: ${v.detail}`);
  }
}

function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const a = parse(rest);
  if (!cmd || cmd === "help" || a.help) return void console.log(HELP);

  if (cmd === "list") {
    for (const s of SEEDS) console.log(`${s.id.padEnd(15)} ${s.name}${s.status ? `  [${s.status}]` : ""}`);
    return;
  }

  if (cmd === "check") {
    if (!a._[0]) throw new Error("check needs a proposal (file or seed id).");
    const r = analyse(loadProposal(a._[0]), a);
    if (a.json) {
      console.log(JSON.stringify({ proposal: r.p.id, window: { from: r.from, to: r.to }, check: { ...r.check, violations: a.violations ? r.check.violations : undefined }, metrics: r.metrics }, null, 2));
    } else if (a.csv) {
      console.log(toCsv([["group", "D", "N", "A", "hours", "avgWeekHours", "maxWeekHours", "rolling7Max", "avgFree", "minFree", "pairShare", "weekendOffShare", "adminWeeks", "holidayShifts", "holidayNights", "eveNights", "both2431Years"],
        ...r.metrics.groups.map((g) => [g.group, g.D, g.N, g.A, g.hours, g.weeklyHours.avg.toFixed(2), g.weeklyHours.max, g.rolling7Max, g.freePerWeek.avg.toFixed(2), g.freePerWeek.min, g.consecutivePairShare.toFixed(3), g.weekendOffShare.toFixed(3), g.adminWeeks, g.holidayShifts, g.holidayNights, g.eveNights, g.both2431Years])]));
    } else printCheck(r, a);
    process.exitCode = r.check.errors > 0 ? 1 : 0;
    return;
  }

  if (cmd === "compare") {
    if (a._.length < 2) throw new Error("compare needs at least two proposals.");
    const rows = a._.map((x) => summaryRow(analyse(loadProposal(x), a)));
    if (a.json) return void console.log(JSON.stringify(rows, null, 2));
    const keys = Object.keys(rows[0]);
    if (a.csv) return void console.log(toCsv([keys, ...rows.map((r) => keys.map((k) => (r as any)[k]))]));
    const w = Math.max(...keys.map((k) => k.length)) + 2;
    for (const k of keys) console.log(k.padEnd(w) + rows.map((r) => String((r as any)[k]).padEnd(22)).join(""));
    return;
  }

  if (cmd === "import") {
    if (!a._[0]) throw new Error("import needs an .xlsx file.");
    const r = importSchedule(new Uint8Array(fs.readFileSync(a._[0])), { id: path.basename(a._[0]).replace(/\.[^.]+$/, "") });
    for (const w of r.warnings) console.error("warning:", w);
    console.error(`imported ${r.weeks.length} weeks from ${r.weeks[0].monday}; groups ${r.proposal.groups}`);
    const json = JSON.stringify(r.proposal, null, 2);
    if (a.out) fs.writeFileSync(a.out as string, json);
    else console.log(json);
    return;
  }

  if (cmd === "export") {
    if (!a._[0] || !a.xlsx) throw new Error("export needs a proposal and --xlsx <file>.");
    const p = loadProposal(a._[0]);
    const { from, to } = window(p, a);
    fs.writeFileSync(a.xlsx as string, exportProposalXlsx(p, from, to));
    console.error(`wrote ${a.xlsx} (${from} → ${to})`);
    return;
  }
  if (cmd === "swaps") {
    if (!a._[0]) throw new Error("swaps needs a proposal.");
    const p = loadProposal(a._[0]);
    const { from, to } = window(p, { ...a, years: a.years ?? "10" } as Args);
    const s = generateSchedule(p, to);
    const plan = planHolidaySwaps(s, { from, to, allow44h: !!a["allow-44h"], allow1Free: !!a["allow-1free"], rules: rulesOf(a), holidays: { sanSalvador: !!a["san-salvador"] } });
    if (a.out) fs.writeFileSync(a.out as string, JSON.stringify(plan.overrides, null, 2));
    if (a.json) return void console.log(JSON.stringify({ perYear: plan.perYear, before: plan.before, after: plan.after, swaps: plan.swaps, remaining: plan.remaining }, null, 2));
    console.log(`${p.name}: ${plan.swaps.length} swaps; repeats ${plan.before.repeats} → ${plan.after.repeats}, max streak ${plan.before.maxStreak} → ${plan.after.maxStreak}, ${plan.remaining.length} repeats left`);
    console.log("per year:", Object.entries(plan.perYear).map(([y, n]) => `${y}:${n}`).join(" "));
    for (const x of plan.swaps.slice(0, 12)) console.log(`  ${x.year} ${x.name}: ${x.trade.group} gives ${x.trade.type} ${x.trade.give} to ${x.trade.partner}, who gives back ${x.trade.take}`);
    if (plan.swaps.length > 12) console.log(`  … ${plan.swaps.length - 12} more (use --json or --out)`);
    if (plan.swaps.length === 0) console.log("No like-for-like swap is possible under these rules.");
    return;
  }

  if (cmd === "patterns") {
    const R = a.rows ? +a.rows : 5;
    const t0 = Date.now();
    const r = searchPatterns({ rows: R, maxResults: a.max ? +a.max : 2000 });
    const top = [...r.patterns].sort((x, y) => y.weekendsOff - x.weekendsOff).slice(0, a.top ? +a.top : 10);
    if (a.json) return void console.log(JSON.stringify({ rows: R, complete: r.complete, nodes: r.nodes, patterns: top }, null, 2));
    console.log(`${R} rotating groups: ${r.patterns.length} valid pattern(s) ${r.complete ? "(search complete)" : "(stopped at the limit; raise --max for more)"} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    if (r.patterns.length === 0) console.log(`No pattern with ${R} rotating groups meets the 40 h cap, 2 free days and rest rules.`);
    for (const p of top) console.log(`  ${p.rows.join(" / ")}   full weekends off in ${p.weekendsOff} of ${R} rows`);
    return;
  }

  if (cmd === "optimise") {
    if (!a._[0]) throw new Error("optimise needs a proposal.");
    const p = loadProposal(a._[0]);
    const { from, to } = window(p, { ...a, years: a.years ?? "10" } as Args);
    const weights = a["repeats-first"] ? { ...DEFAULT_FAIRNESS_WEIGHTS, holidaySpread: 1, eveSpread: 2, adminWeeksSpread: 1, dnSpread: 0.5 } : undefined;
    const r = optimiseStints(p, to, {
      from, iterations: a.iterations ? +a.iterations : 20000, seed: a.seed ? +a.seed : 1,
      min: a.min ? +a.min : 2, max: a.max ? +a.max : 8, preferred: a.preferred ? +a.preferred : undefined, weights,
      stabilityWeight: a["repeats-first"] ? 0.05 : undefined,
      onProgress: (x) => x.iteration % 2000 === 0 && console.error(`  iter ${x.iteration}: best ${x.best.toFixed(1)}`),
    });
    const out = { ...r.proposal, id: `${p.id}-opt`, name: `${p.name} (optimised stints)` };
    if (a.out) fs.writeFileSync(a.out as string, JSON.stringify(out, null, 2));
    if (a.json) return void console.log(JSON.stringify({ baseline: r.baseline, best: r.best, lengths: r.lengths }, null, 2));
    console.log(`${p.name}: score ${r.baseline.score} → ${r.best.score}; repeats ${r.baseline.repeats} → ${r.best.repeats}; max streak ${r.baseline.maxStreak} → ${r.best.maxStreak}; 24+31 ${r.baseline.both2431} → ${r.best.both2431}`);
    console.log(`stint lengths (weeks): ${r.lengths.join(",")}`);
    return;
  }

  throw new Error(`Unknown command "${cmd}". Run "rotation help".`);
}

try {
  main();
} catch (e) {
  console.error(`error: ${(e as Error).message}`);
  process.exitCode = 2;
}
