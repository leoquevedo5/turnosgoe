import { useMemo, useState } from "react";
import { weekendFreeWeeks, type Proposal, type RulesConfig } from "@rotation/engine";
import type { Analysis } from "../analysis";
import { download } from "../download";
import { avgOf, maxOf, minOf, outOfWeeksEs, pct, plural, rg, spanOf } from "../format";
import { rank } from "../verdict";
import { GroupTable, StintsTable, WeekendTime, weekendSummary } from "./MetricsPanel";
import { annualGap, cycleQuality, GRADE_ES, GRADE_LIMITS, hoursEs, type CycleQuality } from "../cycles";
import { CycleSection } from "./CycleSection";

/** One compared proposal: analysed, or the reason it could not be. */
export type CompareItem = { ok: true; a: Analysis } | { ok: false; proposal: Proposal; error: string };

export interface ComparePageProps {
  items: CompareItem[];
  /** The proposal selected in the sidebar (for the per-group detail when nothing else is picked). */
  current: Analysis | null;
  all: Proposal[];
  compare: string[];
  rules: RulesConfig;
  onSetCompare: (ids: string[]) => void;
  onSelect: (id: string) => void;
}

// ------------------------------------------------------------------------------------------------
// Hero metrics: the few numbers that decide a comparison, big and side by side.
// ------------------------------------------------------------------------------------------------

interface Cell {
  /** Value used to pick the best column; null = not comparable. */
  score: number | null;
  text: string;
  sub?: string;
  title?: string;
  /** Breaks a configured rule. */
  bad?: boolean;
}
interface HeroMetric {
  key: string;
  label: string;
  hint: string;
  /** Which direction is better; null = neither (shown, never starred). */
  better: "low" | "high" | null;
  cell: (a: Analysis, rules: RulesConfig) => Cell;
}

const NA: Cell = { score: null, text: "n/d", sub: "sin semanas completas" };
const pctFine = (x: number) => `${Number((x * 100).toFixed(1))}%`;

const REST_12H_HINT = "Descansos de exactamente 12 horas entre turnos del mismo grupo. Solo se cuentan pares cuyos dos turnos empiezan en el período.";
const REST_12H_RUN_HINT = "Una racha reúne dos o más descansos de 12 h seguidos en el mismo grupo. La racha máxima mide cuántos descansos se encadenan. El porcentaje indica qué parte de los descansos de 12 h está en rachas.";

function twelveHourRestTotals(a: Analysis) {
  const totals = { pairs: 0, count: 0, clusters: 0, clustered: 0, longestRun: 0 };
  for (const { twelveHourRest: rest } of a.metrics.groups) {
    totals.pairs += rest.pairs;
    totals.count += rest.count;
    totals.clusters += rest.clusters;
    totals.clustered += rest.clustered;
    totals.longestRun = Math.max(totals.longestRun, rest.longestRun);
  }
  return totals;
}

function twelveHourRestCell(a: Analysis, showRuns: boolean): Cell {
  const rest = twelveHourRestTotals(a);
  if (!rest.pairs) return { score: null, text: "n/d", sub: "sin pares de turnos en el período" };
  const title = a.metrics.groups.map(({ group, twelveHourRest: g }) => {
    if (!g.pairs) return `${group}: sin pares de turnos`;
    return `${group}: ${g.count} de ${g.pairs} descansos (${pctFine(g.count / g.pairs)}), ${g.clusters} rachas, máximo ${g.longestRun} seguidos`;
  }).join("\n");
  if (!showRuns) {
    return { score: null, text: pctFine(rest.count / rest.pairs), sub: `${rest.count} de ${rest.pairs} descansos`, title };
  }
  if (!rest.count) return { score: null, text: "Sin descansos de 12 h", title };
  return {
    score: null,
    text: `Máximo: ${plural(rest.longestRun, "descanso seguido", "descansos seguidos")}`,
    sub: `${plural(rest.clusters, "racha", "rachas")} · ${pctFine(rest.clustered / rest.count)} de los descansos de 12 h en rachas`,
    title,
  };
}

function shareCell(a: Analysis, key: "consecutivePairShare" | "weekendOffShare"): Cell {
  const g = a.metrics.groups;
  const nW = a.metrics.completeWeeks;
  if (!g.length || !nW) return NA;
  const avg = avgOf(g.map((x) => x[key]))!;
  const sp = spanOf(g.map((x) => x[key]))!;
  const perGroup = g.map((x) => `${x.group}: ${Math.round(x[key] * nW)} de ${nW} semanas (${pct(x[key])})`).join("\n");
  const lo = outOfWeeksEs(sp[0]);
  const hi = outOfWeeksEs(sp[1]);
  return {
    score: avg,
    text: outOfWeeksEs(avg),
    sub: sp[0] === sp[1] ? "igual en todos los grupos" : lo === hi ? "casi igual en todos los grupos" : `según el grupo: de ${lo.replace(/ semanas?$/, "")} a ${hi}`,
    title: `Promedio de los grupos: ${pct(avg)} de las semanas completas.\n${perGroup}`,
  };
}

type RunKey = "longestWork" | "longestNoWeekendFree" | "longestL";
function runCell(a: Analysis, key: RunKey, better: "low" | "high", one: string, many: string, limit?: number | null): Cell {
  const g = a.metrics.groups;
  const vals = g.map((x) => (key === "longestWork" ? x.longestWork.days : key === "longestNoWeekendFree" ? x.longestNoWeekendFree.weeks : x.longestL));
  const sp = spanOf(vals);
  if (!sp) return NA;
  const per = g
    .map((x) => {
      if (key === "longestWork") return `${x.group}: ${x.longestWork.days} días, ${plural(x.longestWork.count, "vez", "veces")}${x.longestWork.start ? ` (${x.longestWork.start} → ${x.longestWork.end})` : ""}`;
      if (key === "longestNoWeekendFree") return `${x.group}: ${x.longestNoWeekendFree.weeks}${x.longestNoWeekendFree.start ? ` (${x.longestNoWeekendFree.start} → ${x.longestNoWeekendFree.end})` : ""}`;
      return `${x.group}: ${x.longestL}`;
    })
    .join("\n");
  return {
    // compare the worst group: the longest run for "low is better", the shortest for "high is better"
    score: better === "low" ? sp[1] : sp[0],
    text: sp[0] === sp[1] ? plural(sp[0], one, many) : `${sp[0]}–${sp[1]} ${many}`,
    sub: key === "longestWork" ? `por grupo: ${rg(spanOf(g.map((x) => x.longestWork.count)))} veces en el período` : sp[0] === sp[1] ? "todos los grupos" : "según el grupo",
    title: `Por grupo:\n${per}`,
    bad: limit != null && sp[1] > limit,
  };
}

const HERO: HeroMetric[] = [
  {
    key: "maxWeek",
    label: "Horas máximas por semana (lun–dom)",
    hint: "La semana más cargada de cualquier grupo, en horas de reloj dentro de la semana.",
    better: "low",
    cell: (a, r) => ({ score: a.check.maxWeekHours, text: `${a.check.maxWeekHours} h`, sub: `límite ${r.weeklyCap} h`, bad: a.check.maxWeekHours > r.weeklyCap }),
  },
  {
    key: "minWeek",
    label: "Horas mínimas por semana (lun–dom)",
    hint: "La semana más ligera de cualquier grupo. Ni mejor ni peor por sí sola: muestra cuánto varía la carga.",
    better: null,
    cell: (a) => {
      const v = a.metrics.completeWeeks ? minOf(a.metrics.groups.map((x) => x.weeklyHours.min)) : null;
      return v === null ? NA : { score: v, text: `${v} h` };
    },
  },
  {
    key: "rolling",
    label: "Horas máximas en 7 días seguidos",
    hint: "El peor tramo de 7 días consecutivos, empiece el día que empiece (no solo de lunes a domingo).",
    better: "low",
    cell: (a) => ({ score: a.check.maxRolling7Hours, text: `${a.check.maxRolling7Hours} h` }),
  },
  {
    key: "minFree",
    label: "Días libres mínimos por semana",
    hint: "La semana con menos días totalmente libres (L), en cualquier grupo.",
    better: "high",
    cell: (a, r) => {
      const v = a.metrics.completeWeeks ? minOf(a.metrics.groups.map((x) => x.freePerWeek.min)) : null;
      return v === null ? NA : { score: v, text: plural(v, "día", "días"), sub: `mínimo exigido ${r.minFreeDays}`, bad: v < r.minFreeDays };
    },
  },
  {
    key: "pair",
    label: "Semanas con dos días libres seguidos",
    hint: "Semanas lun–dom en las que el grupo tiene al menos dos días libres consecutivos. Promedio de los grupos.",
    better: "high",
    cell: (a) => shareCell(a, "consecutivePairShare"),
  },
  {
    key: "weekend",
    label: "Fines de semana libres completos",
    hint: "Semanas en las que sábado y domingo son ambos días libres. Promedio de los grupos.",
    better: "high",
    cell: (a) => shareCell(a, "weekendOffShare"),
  },
  {
    key: "averageShiftRest",
    label: "Descanso promedio entre turnos",
    hint: "Horas entre el final real de un turno y el inicio del siguiente, incluidos turnos administrativos y días libres. Solo se cuentan pares cuyos dos turnos empiezan en el período. Promedio de los grupos con al menos un par; un solapamiento cuenta como tiempo negativo.",
    better: null,
    cell: (a) => {
      const groups = a.metrics.groups.filter((g) => g.averageShiftRest !== null);
      const avg = avgOf(groups.map((g) => g.averageShiftRest!));
      return avg === null ? { score: null, text: "n/d", sub: "sin pares de turnos en el período" } : {
        score: avg,
        text: hoursEs(avg),
        sub: `promedio de ${plural(groups.length, "grupo", "grupos")}`,
        title: a.metrics.groups.map((g) => `${g.group}: ${g.averageShiftRest === null ? "n/d" : hoursEs(g.averageShiftRest)}`).join("\n"),
      };
    },
  },
  {
    key: "twelveHourRest",
    label: "Descansos de 12 h entre turnos",
    hint: REST_12H_HINT,
    better: null,
    cell: (a) => twelveHourRestCell(a, false),
  },
  {
    key: "twelveHourRestRuns",
    label: "Rachas de descansos de 12 h",
    hint: REST_12H_RUN_HINT,
    better: null,
    cell: (a) => twelveHourRestCell(a, true),
  },
  {
    key: "workRun",
    label: "Racha más larga de días de trabajo",
    hint: "Días seguidos sin un día libre (la mañana de salida de una noche cuenta como trabajo). Se compara el peor grupo. Las veces indican cuántas rachas separadas alcanzan el máximo de cada grupo en el período; las rachas en los bordes se cuentan dentro del período.",
    better: "low",
    cell: (a, r) => runCell(a, "longestWork", "low", "día", "días", r.maxConsecutiveWorkDays),
  },
  {
    key: "weekendRun",
    label: "Racha más larga de semanas sin día libre en fin de semana",
    hint: "Semanas completas seguidas en las que ni el sábado ni el domingo es libre. Se compara el peor grupo.",
    better: "low",
    cell: (a, r) => runCell(a, "longestNoWeekendFree", "low", "semana", "semanas", r.maxWeeksWithoutFreeWeekendDay),
  },
  {
    key: "freeRun",
    label: "Racha libre más larga",
    hint: "Días libres seguidos (vacaciones naturales de la rotación). Se compara el grupo con la racha más corta.",
    better: "high",
    cell: (a) => runCell(a, "longestL", "high", "día", "días"),
  },
];

// ------------------------------------------------------------------------------------------------
// Full statistics, in sections.
// ------------------------------------------------------------------------------------------------

const RULE_ES: Record<string, string> = {
  coverage: "cobertura",
  adminCoverage: "cobertura admin",
  weeklyHours: "horas semanales",
  freeDays: "días libres",
  consecutiveFree: "par libre",
  restAfterNight: "descanso tras noche",
  restTooShort: "descanso insuficiente",
  shortRest: "descanso corto",
  sameDay: "dos turnos el mismo día",
  workRun: "racha de trabajo",
  weekendRun: "racha sin fin de semana",
};

interface FullRow {
  section: string;
  label: string;
  hint: string;
  value: (a: Analysis, ctx: Ctx) => string;
  bad?: (a: Analysis, rules: RulesConfig) => boolean;
}
type Ctx = ReturnType<typeof weekendSummary> & { cq: CycleQuality | null; ag: ReturnType<typeof annualGap> };

const TREND_ES = { compensate: "se compensan", partly: "se compensan en parte", accumulate: "se acumulan" } as const;

const gv = (a: Analysis, f: (g: Analysis["metrics"]["groups"][number]) => number) => a.metrics.groups.map(f);
const rangeOf = (a: Analysis, f: (g: Analysis["metrics"]["groups"][number]) => number) => rg(spanOf(gv(a, f)));
const share = (a: Analysis, key: "consecutivePairShare" | "weekendOffShare") => (a.metrics.completeWeeks ? outOfWeeksEs(avgOf(gv(a, (g) => g[key]))) : "n/d");

const FULL: FullRow[] = [
  {
    section: "Reglas",
    label: "Incumplimientos de reglas",
    hint: "Errores encontrados por tipo de regla en la ventana analizada.",
    value: (a) => Object.entries(a.check.errorCounts).map(([k, v]) => `${RULE_ES[k] ?? k}: ${v}`).join(", ") || "ninguno",
    bad: (a) => a.check.errors > 0,
  },
  { section: "Horas", label: "Horas máximas lun–dom", hint: "La semana más cargada de cualquier grupo.", value: (a) => `${a.check.maxWeekHours} h`, bad: (a, r) => a.check.maxWeekHours > r.weeklyCap },
  { section: "Horas", label: "Horas mínimas lun–dom", hint: "La semana más ligera de cualquier grupo.", value: (a) => (a.metrics.completeWeeks ? `${minOf(gv(a, (g) => g.weeklyHours.min)) ?? "n/d"} h` : "n/d") },
  { section: "Horas", label: "Horas máximas en 7 días seguidos", hint: "El peor tramo de 7 días consecutivos, empiece el día que empiece.", value: (a) => `${a.check.maxRolling7Hours} h` },
  { section: "Horas", label: "Racha densa más larga (semanas de 36 h o más)", hint: "Semanas completas seguidas con 36 horas o más, por grupo (mín.–máx.).", value: (a) => rangeOf(a, (g) => g.longestDense.weeks) },
  { section: "Horas", label: "Descanso promedio entre turnos", hint: "Promedio de los grupos con pares de turnos que empiezan en el período; incluye días libres y turnos administrativos.", value: (a) => { const avg = avgOf(a.metrics.groups.flatMap((g) => g.averageShiftRest === null ? [] : [g.averageShiftRest])); return avg === null ? "n/d" : hoursEs(avg); } },
  {
    section: "Horas",
    label: "Descansos de 12 h entre turnos",
    hint: REST_12H_HINT,
    value: (a) => {
      const rest = twelveHourRestTotals(a);
      return rest.pairs ? `${rest.count} de ${rest.pairs} (${pctFine(rest.count / rest.pairs)})` : "n/d";
    },
  },
  {
    section: "Horas",
    label: "Rachas de descansos de 12 h",
    hint: REST_12H_RUN_HINT,
    value: (a) => {
      const { text, sub } = twelveHourRestCell(a, true);
      return sub && text !== "n/d" ? `${text} · ${sub}` : text;
    },
  },
  {
    section: "Días libres",
    label: "Días libres mínimos por semana",
    hint: "La semana con menos días totalmente libres, en cualquier grupo.",
    value: (a) => (a.metrics.completeWeeks ? String(minOf(gv(a, (g) => g.freePerWeek.min)) ?? "n/d") : "n/d"),
    bad: (a, r) => !!a.metrics.completeWeeks && (minOf(gv(a, (g) => g.freePerWeek.min)) ?? r.minFreeDays) < r.minFreeDays,
  },
  { section: "Días libres", label: "Semanas con dos días libres seguidos", hint: "Promedio de los grupos.", value: (a) => share(a, "consecutivePairShare") },
  { section: "Días libres", label: "Racha libre más larga (días)", hint: "Días libres seguidos, por grupo (mín.–máx.).", value: (a) => rangeOf(a, (g) => g.longestL) },
  { section: "Días libres", label: "Descansos de 4 o más días libres", hint: "Cuántas veces el grupo tiene 4+ días libres seguidos, por grupo (mín.–máx.).", value: (a) => rangeOf(a, (g) => g.breaks4) },
  { section: "Días libres", label: "Descansos de 7 o más días libres", hint: "Cuántas veces el grupo tiene 7+ días libres seguidos, por grupo (mín.–máx.).", value: (a) => rangeOf(a, (g) => g.breaks7) },
  { section: "Fines de semana", label: "Fines de semana libres completos", hint: "Semanas con sábado y domingo libres. Promedio de los grupos.", value: (a) => share(a, "weekendOffShare") },
  { section: "Fines de semana", label: "Tiempo libre sáb–dom (promedio semanal)", hint: "Parte de las 48 horas de sábado y domingo sin turno.", value: (_a, c) => pct(c.satSun) },
  { section: "Fines de semana", label: "Tiempo libre vie–sáb (promedio semanal)", hint: "Parte de las 48 horas de viernes y sábado sin turno.", value: (_a, c) => pct(c.friSat) },
  { section: "Fines de semana", label: "Probabilidad de asistir a un evento de 4 h (sáb–dom)", hint: "Con una hora de inicio al azar dentro de sábado y domingo.", value: (_a, c) => pct(c.satSunAttend) },
  { section: "Fines de semana", label: "Probabilidad de asistir a un evento de 4 h (vie–sáb)", hint: "Con una hora de inicio al azar dentro de viernes y sábado.", value: (_a, c) => pct(c.friSatAttend) },
  { section: "Fines de semana", label: "Tiempo libre sáb–dom por ciclo (promedio por grupo)", hint: "Horas libres de sábado y domingo sumadas en un ciclo completo.", value: (_a, c) => c.satSunCycle ?? "n/d" },
  { section: "Fines de semana", label: "Tiempo libre vie–sáb por ciclo (promedio por grupo)", hint: "Horas libres de viernes y sábado sumadas en un ciclo completo.", value: (_a, c) => c.friSatCycle ?? "n/d" },
  {
    section: "Rachas",
    label: "Racha más larga de días de trabajo",
    hint: "Días seguidos sin día libre, por grupo (mín.–máx.).",
    value: (a) => rangeOf(a, (g) => g.longestWork.days),
    bad: (a, r) => r.maxConsecutiveWorkDays != null && (maxOf(gv(a, (g) => g.longestWork.days)) ?? 0) > r.maxConsecutiveWorkDays,
  },
  {
    section: "Rachas",
    label: "Veces que ocurre la racha de trabajo más larga",
    hint: "Número de rachas separadas que alcanzan el máximo de cada grupo durante el período (mín.–máx.).",
    value: (a) => rangeOf(a, (g) => g.longestWork.count),
  },
  {
    section: "Rachas",
    label: "Racha más larga de semanas sin día libre en fin de semana",
    hint: "Semanas seguidas sin sábado ni domingo libre, por grupo (mín.–máx.).",
    value: (a) => rangeOf(a, (g) => g.longestNoWeekendFree.weeks),
    bad: (a, r) => r.maxWeeksWithoutFreeWeekendDay != null && (maxOf(gv(a, (g) => g.longestNoWeekendFree.weeks)) ?? 0) > r.maxWeeksWithoutFreeWeekendDay,
  },
  {
    section: "Reparto entre grupos",
    label: "Valoración del reparto por ciclo",
    hint: `Idéntico: todos los grupos reciben lo mismo en cada ciclo. Casi idéntico: en el peor ciclo la brecha de horas es ≤ ${GRADE_LIMITS.near * 100}% de las horas de un grupo en el ciclo y como mucho 1 turno D o N de diferencia. Diferencias pequeñas: ≤ ${GRADE_LIMITS.small * 100}%. Desigual: más. n/d = sin ciclo de longitud conocida o sin un ciclo completo en la ventana.`,
    value: (_a, c) => (c.cq ? GRADE_ES[c.cq.grade].label : "n/d"),
    bad: (a) => cycleQuality(a)?.grade === "unequal",
  },
  {
    section: "Reparto entre grupos",
    label: "Ciclos con reparto idéntico",
    hint: "La ventana se divide en ciclos completos de la rotación. En cada ciclo se cuentan los turnos D, N y A y las horas de cada grupo; el ciclo es idéntico si todos los grupos reciben exactamente lo mismo.",
    value: (_a, c) => (c.cq ? `${c.cq.equal === c.cq.count ? "todos" : `${c.cq.equal} de ${c.cq.count}`} (ciclo de ${c.cq.weeks} semanas)` : "n/d"),
  },
  {
    section: "Reparto entre grupos",
    label: "Brecha de horas por ciclo: promedio / peor",
    hint: "Horas entre el grupo más cargado y el menos cargado dentro de un mismo ciclo; entre paréntesis, como parte de las horas de un grupo en el ciclo.",
    value: (_a, c) => (c.cq ? `${hoursEs(c.cq.gapAvg)} / ${hoursEs(c.cq.gapMax)} (${pctFine(c.cq.gapMaxPct)})` : "n/d"),
  },
  {
    section: "Reparto entre grupos",
    label: "Brecha por ciclo, en horas por semana",
    hint: "La peor brecha del ciclo repartida entre sus semanas: cuánto más trabaja, en promedio por semana, el grupo más cargado.",
    value: (_a, c) => (c.cq ? `≈ ${hoursEs(c.cq.gapMax / c.cq.weeks)} por semana` : "n/d"),
  },
  {
    section: "Reparto entre grupos",
    label: "Mayor diferencia de turnos en un ciclo",
    hint: "La mayor diferencia, en número de turnos, entre dos grupos dentro de un mismo ciclo.",
    value: (_a, c) => (c.cq ? `D ${c.cq.shiftGap.D} · N ${c.cq.shiftGap.N} · A ${c.cq.shiftGap.A}` : "n/d"),
  },
  {
    section: "Reparto entre grupos",
    label: "Brecha acumulada al sumar todos los ciclos",
    hint: "Si las diferencias de un ciclo se compensan en el siguiente, la brecha acumulada queda en 0 o cerca; si siempre favorecen al mismo grupo, crece con cada ciclo.",
    value: (_a, c) => (c.cq ? `${hoursEs(c.cq.cumulativeGap)}${c.cq.trend ? ` — ${TREND_ES[c.cq.trend]}` : ""}` : "n/d"),
    bad: (a) => cycleQuality(a)?.trend === "accumulate",
  },
  {
    section: "Reparto entre grupos",
    label: "Mayor brecha de horas en un año natural",
    hint: "Entre el grupo que más y el que menos horas trabaja en un mismo año calendario completo (enero a diciembre dentro de la ventana). No depende del ciclo, así que también sirve para rotaciones con ciclos muy largos.",
    value: (_a, c) => (c.ag ? `${hoursEs(c.ag.gap)} (${c.ag.year}: ${c.ag.most} más que ${c.ag.least})` : "n/d"),
  },
  { section: "Administración y turnos", label: "Relevos / primer día admin omitido", hint: "Cambios de grupo administrativo, y cuántos empiezan un día más tarde porque el grupo entrante sale de una noche.", value: (a) => `${a.metrics.handovers.total} / ${a.metrics.handovers.mondaySkipped}` },
  { section: "Administración y turnos", label: "Semanas admin por grupo", hint: "Mín.–máx. entre grupos.", value: (a) => rg(spanOf(gv(a, (g) => Number(g.adminWeeks.toFixed(1))))) },
  { section: "Administración y turnos", label: "Turnos D por grupo", hint: "Turnos de día, mín.–máx. entre grupos.", value: (a) => rg(a.metrics.fairness.spreads.D) },
  { section: "Administración y turnos", label: "Turnos N por grupo", hint: "Turnos de noche, mín.–máx. entre grupos.", value: (a) => rg(a.metrics.fairness.spreads.N) },
  { section: "Feriados y equidad", label: "Turnos en feriados por grupo", hint: "Turnos D o N que empiezan en un feriado legal, mín.–máx. entre grupos.", value: (a) => rg(a.metrics.fairness.spreads.holidayShifts) },
  { section: "Feriados y equidad", label: "Noches del 24 y 31 de dic. por grupo", hint: "Mín.–máx. entre grupos.", value: (a) => rg(a.metrics.fairness.spreads.eveNights) },
  { section: "Feriados y equidad", label: "Repeticiones de feriado", hint: "Veces que un grupo trabaja el mismo feriado, en el mismo turno, en años consecutivos.", value: (a) => String(a.metrics.fairness.repeats) },
  { section: "Feriados y equidad", label: "Racha máxima en un feriado (pares con 3+ años)", hint: "Años seguidos más largos de un grupo en el mismo feriado; entre paréntesis, cuántos pares grupo–feriado llegan a 3 años o más.", value: (a) => `${a.metrics.fairness.maxStreak} años (${a.metrics.fairness.streaks3})` },
  { section: "Feriados y equidad", label: "24 y 31 dic.: mismo grupo de noche en ambos", hint: "Años-grupo en que el mismo grupo trabaja la noche del 24 y la del 31.", value: (a) => String(a.metrics.fairness.both2431) },
  { section: "Feriados y equidad", label: "Puntuación de equidad (menor = mejor)", hint: "Puntuación compuesta de reparto de feriados, rachas y diferencias entre grupos.", value: (a) => String(a.metrics.fairness.score) },
];

// ------------------------------------------------------------------------------------------------

function errorsChip(a: Analysis) {
  return a.check.errors ? <span className="chip fail">✕ {plural(a.check.errors, "incumplimiento", "incumplimientos")}</span> : <span className="chip pass">✓ cumple las reglas</span>;
}

export function ComparePage({ items, current, all, compare, rules, onSetCompare, onSelect }: ComparePageProps) {
  const [order, setOrder] = useState<"added" | "rank">("added");
  const [onlyDiff, setOnlyDiff] = useState(false);
  const [showHints, setShowHints] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);

  const okItems = items.filter((x): x is Extract<CompareItem, { ok: true }> => x.ok).map((x) => x.a);
  const failed = items.filter((x): x is Extract<CompareItem, { ok: false }> => !x.ok);
  const cols = order === "rank" ? rank(okItems).map((r) => r.a) : okItems;
  const notCompared = all.filter((p) => !compare.includes(p.id));

  const ctx = useMemo(() => {
    const m = new Map<string, Ctx>();
    for (const a of okItems) {
      const safe = <T,>(f: () => T, fallback: T): T => {
        try {
          return f();
        } catch {
          return fallback;
        }
      };
      m.set(a.proposal.id, {
        ...safe(() => weekendSummary(a, weekendFreeWeeks(a.schedule, a.metrics.window)), { satSun: null, friSat: null, satSunAttend: null, friSatAttend: null, satSunCycle: null, friSatCycle: null }),
        cq: safe(() => cycleQuality(a), null),
        ag: safe(() => annualGap(a), null),
      });
    }
    return m;
  }, [items]);

  const hero = HERO.map((m) => {
    const cells = cols.map((a) => {
      try {
        return m.cell(a, rules);
      } catch {
        return NA;
      }
    });
    const scores = cells.map((c) => c.score).filter((s): s is number => s !== null);
    const distinct = new Set(scores.map((s) => s.toFixed(6))).size > 1;
    const best = m.better && distinct ? (m.better === "low" ? Math.min(...scores) : Math.max(...scores)) : null;
    return { m, cells, best };
  });

  const fullRows = FULL.map((row) => ({
    row,
    values: cols.map((a) => {
      try {
        return row.value(a, ctx.get(a.proposal.id)!);
      } catch {
        return "n/d";
      }
    }),
    bad: cols.map((a) => {
      try {
        return row.bad?.(a, rules) ?? false;
      } catch {
        return false;
      }
    }),
  }));
  const visibleRows = onlyDiff && cols.length > 1 ? fullRows.filter((r) => new Set(r.values).size > 1) : fullRows;
  const sections = [...new Set(visibleRows.map((r) => r.row.section))];

  const exportCsv = () => {
    const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
    const lines = [["Sección", "Indicador", ...cols.map((a) => a.proposal.name)].map(esc).join(",")];
    for (const h of hero) lines.push(["Resumen", h.m.label, ...h.cells.map((c) => c.text)].map(esc).join(","));
    for (const r of fullRows) lines.push([r.row.section, r.row.label, ...r.values].map(esc).join(","));
    download("comparacion.csv", "﻿" + lines.join("\n"), "text/csv");
  };

  const detailOptions = [...cols, ...(current && !cols.some((a) => a.proposal.id === current.proposal.id) ? [current] : [])];
  const detail = detailOptions.find((a) => a.proposal.id === detailId) ?? (current && detailOptions.find((a) => a.proposal.id === current.proposal.id)) ?? detailOptions[0] ?? null;

  const move = (id: string, dir: -1 | 1) => {
    const i = compare.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= compare.length) return;
    const next = [...compare];
    [next[i], next[j]] = [next[j], next[i]];
    onSetCompare(next);
  };
  const colIndexInCompare = (id: string) => compare.indexOf(id);

  const head = (
    <tr>
      <th className="cmp-label">Indicador</th>
      {cols.map((a) => {
        const i = colIndexInCompare(a.proposal.id);
        return (
          <th key={a.proposal.id} className="cmp-col" scope="col">
            <button className="link cmp-name" onClick={() => onSelect(a.proposal.id)} title="Abrir esta propuesta">{a.proposal.name}</button>
            <div className="cmp-colmeta">{errorsChip(a)}</div>
            <div className="cmp-colmeta muted small">{a.from} → {a.to}</div>
            <div className="cmp-colactions">
              {order === "added" && (
                <>
                  <button className="icon" disabled={i <= 0} onClick={() => move(a.proposal.id, -1)} aria-label={`Mover ${a.proposal.name} a la izquierda`} title="Mover a la izquierda">←</button>
                  <button className="icon" disabled={i < 0 || i >= compare.length - 1} onClick={() => move(a.proposal.id, 1)} aria-label={`Mover ${a.proposal.name} a la derecha`} title="Mover a la derecha">→</button>
                </>
              )}
              <button className="icon" onClick={() => onSetCompare(compare.filter((x) => x !== a.proposal.id))} aria-label={`Quitar ${a.proposal.name} de la comparación`} title="Quitar de la comparación">✕</button>
            </div>
          </th>
        );
      })}
    </tr>
  );

  return (
    <div className="compare" lang="es">
      <div className="cmp-toolbar card">
        <h2>Comparación de propuestas</h2>
        <span style={{ flex: 1 }} />
        <label className="muted">Añadir
          <select value="" onChange={(e) => e.target.value && onSetCompare([...compare, e.target.value])} disabled={!notCompared.length}>
            <option value="">{notCompared.length ? "Elegir propuesta…" : "Ya están todas"}</option>
            {notCompared.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <div className="seg seg-sm" role="group" aria-label="Orden de columnas">
          <button className={order === "added" ? "on" : ""} aria-pressed={order === "added"} onClick={() => setOrder("added")}>Orden propio</button>
          <button className={order === "rank" ? "on" : ""} aria-pressed={order === "rank"} onClick={() => setOrder("rank")} title="Menos incumplimientos primero; luego menor puntuación de equidad">Mejor primero</button>
        </div>
        <button onClick={exportCsv} disabled={!cols.length}>Exportar CSV</button>
        {compare.length > 0 && <button className="danger" onClick={() => onSetCompare([])}>Vaciar</button>}
      </div>

      {failed.length > 0 && (
        <div className="card warn-box" role="alert">
          <strong>No se pudieron analizar {plural(failed.length, "propuesta", "propuestas")}:</strong>
          <ul className="plain">
            {failed.map((f) => (
              <li key={f.proposal.id}>
                <span><b>{f.proposal.name}</b> — {f.error}</span>
                <button className="link" onClick={() => onSelect(f.proposal.id)}>Abrir</button>
                <button className="link" onClick={() => onSetCompare(compare.filter((x) => x !== f.proposal.id))}>Quitar</button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {cols.length === 0 ? (
        <div className="card empty">
          <p>No hay propuestas en la comparación.</p>
          <p className="muted">Seleccione propuestas para comparar desde la lista o use «Añadir» arriba.</p>
        </div>
      ) : (
        <>
          <section className="card cmp-hero" aria-label="Resumen comparativo">
            <h2>Lo esencial</h2>
            <p className="muted small">
              ★ = mejor valor de la fila. En rojo, lo que incumple una regla configurada. Pasa el cursor sobre una cifra para ver el detalle por grupo.
              {cols.length > 1 && new Set(cols.map((a) => `${a.from}|${a.to}`)).size > 1 && " Cada propuesta se analiza desde su propia fecha de inicio, así que las ventanas pueden diferir."}
            </p>
            <div className="scroll-x">
              <table className="cmp">
                <thead>{head}</thead>
                <tbody>
                  {hero.map(({ m, cells, best }) => (
                    <tr key={m.key}>
                      <th className="cmp-label" scope="row">
                        <div className="cmp-metric">{m.label}</div>
                        <div className="cmp-hint">{m.hint}</div>
                      </th>
                      {cells.map((c, j) => {
                        const isBest = best !== null && c.score !== null && Math.abs(c.score - best) < 1e-9;
                        return (
                          <td key={cols[j].proposal.id} className={`cmp-cell ${isBest ? "best" : ""} ${c.bad ? "bad" : ""}`} title={c.title}>
                            <div className="cmp-big">{c.text}{isBest && <span className="star" aria-label="mejor"> ★</span>}</div>
                            {c.sub && <div className="cmp-sub">{c.sub}</div>}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <CycleSection cols={cols} quality={(id) => ctx.get(id)?.cq ?? null} annual={(id) => ctx.get(id)?.ag ?? null} />

          <section className="card" aria-label="Estadísticas completas">
            <div className="cmp-toolbar-inline">
              <h2>Estadísticas completas</h2>
              <span style={{ flex: 1 }} />
              <label className="muted"><input type="checkbox" checked={showHints} onChange={(e) => setShowHints(e.target.checked)} /> mostrar explicaciones</label>
              {cols.length > 1 && <label className="muted"><input type="checkbox" checked={onlyDiff} onChange={(e) => setOnlyDiff(e.target.checked)} /> solo filas con diferencias</label>}
            </div>
            <div className="scroll-x">
              <table className="t cmp-full sticky-first">
                <thead>
                  <tr><th>Indicador</th>{cols.map((a) => <th key={a.proposal.id}>{a.proposal.name}</th>)}</tr>
                </thead>
                {sections.map((s) => (
                  <tbody key={s}>
                    <tr className="cmp-section"><th colSpan={cols.length + 1}>{s}</th></tr>
                    {visibleRows.filter((r) => r.row.section === s).map((r) => (
                      <tr key={r.row.label}>
                        <th title={r.row.hint}>
                          {r.row.label}
                          {showHints ? <div className="cmp-hint">{r.row.hint}</div> : <span className="info" aria-hidden="true"> ⓘ</span>}
                        </th>
                        {r.values.map((v, j) => <td key={cols[j].proposal.id} className={r.bad[j] ? "err" : ""}>{v}</td>)}
                      </tr>
                    ))}
                  </tbody>
                ))}
              </table>
            </div>
            {visibleRows.length === 0 && <p className="muted">Todas las propuestas coinciden en cada indicador.</p>}
          </section>
        </>
      )}

      {detail && (
        <section className="card" aria-label="Detalle por grupo">
          <div className="cmp-toolbar-inline">
            <h2>Detalle por grupo</h2>
            <span style={{ flex: 1 }} />
            <label className="muted">Propuesta
              <select value={detail.proposal.id} onChange={(e) => setDetailId(e.target.value)}>
                {detailOptions.map((a) => <option key={a.proposal.id} value={a.proposal.id}>{a.proposal.name}</option>)}
              </select>
            </label>
          </div>
          <GroupTable a={detail} />
          <WeekendTime key={detail.proposal.id} a={detail} />
          <StintsTable a={detail} />
        </section>
      )}
    </div>
  );
}
