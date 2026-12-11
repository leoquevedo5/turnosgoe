import { DEFAULT_PAY, payApproaches, payMonthly, dayNum, type RulesConfig } from "@rotation/engine";
import type { Analysis } from "./analysis";

export type Status = "pass" | "warn" | "fail" | "info";
export type TabId = "overview" | "calendar" | "pattern" | "checks" | "compare" | "rolling" | "holidays" | "pay" | "trades" | "optimise" | "editor" | "why";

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
const plural = (n: number, w: string) => `${n} ${n === 1 ? w : ({ "grupo-semana": "grupos-semana", "descanso corto permitido": "descansos cortos permitidos", "día hábil": "días hábiles", "día": "días", "vez": "veces" } as Record<string, string>)[w] ?? `${w}s`}`;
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
    title: `Horas semanales (límite ${rules.weeklyCap} h)`,
    value: `${c.maxWeekHours} h`,
    detail: hrs ? `${plural(hrs, "grupo-semana")} supera${hrs === 1 ? "" : "n"} el límite. Semana máxima: ${c.maxWeekHours} h.` : `Ningún grupo supera ${rules.weeklyCap} h en una semana de lunes a domingo.`,
    status: hrs ? "fail" : "pass",
    tab: "checks",
    tabLabel: "Ver semanas",
  });

  // ---- free days ----
  const minFree = Math.min(...g.map((x) => x.freePerWeek.min));
  const fd = e.freeDays ?? 0;
  const pair = avg(g.map((x) => x.consecutivePairShare));
  tiles.push({
    id: "free",
    title: `Días libres (mín. ${rules.minFreeDays} por semana)`,
    value: `${minFree} min`,
    detail: fd
      ? `${plural(fd, "grupo-semana")} tiene${fd === 1 ? "" : "n"} menos de ${rules.minFreeDays} días libres.`
      : pair < 1
        ? `Siempre hay al menos ${rules.minFreeDays}, pero solo el ${pct(pair)} de las semanas tiene dos seguidos.`
        : `Siempre hay al menos ${rules.minFreeDays}, incluidos dos seguidos.`,
    status: fd ? "fail" : pair < 1 ? "warn" : "pass",
    tab: "checks",
    tabLabel: "Ver semanas",
  });

  // ---- rest ----
  const restErr = (e.restAfterNight ?? 0) + (e.restTooShort ?? 0) + (e.sameDay ?? 0);
  const shortN = Object.values(c.shortRests).reduce((x, y) => x + y, 0);
  tiles.push({
    id: "rest",
    title: "Descanso entre turnos",
    value: restErr ? `${restErr} incumplimientos` : "Cumple",
    detail: restErr
      ? "Algunos turnos empiezan demasiado pronto después del anterior (se requieren 24 h después de una noche)."
      : shortN
        ? `Cada noche va seguida de 24 h de descanso. Se usaron ${plural(shortN, "descanso corto permitido")}.`
        : "Cada noche va seguida de al menos 24 h de descanso; no se necesitaron descansos cortos.",
    status: restErr ? "fail" : "pass",
    tab: "checks",
    tabLabel: "Detalles",
  });

  // ---- coverage ----
  const cov = (e.coverage ?? 0) + (e.adminCoverage ?? 0);
  tiles.push({
    id: "coverage",
    title: "Cobertura continua",
    value: cov ? `${cov} faltantes` : "Completa",
    detail: cov
      ? e.adminCoverage && !e.coverage
        ? `Siempre hay un grupo diurno y uno nocturno, pero falta administración en ${plural(e.adminCoverage, "día hábil")}.`
        : `${plural(cov, "día")} sin exactamente un grupo diurno y uno nocturno.`
      : a.schedule.meta.adminEnabled
        ? "Un grupo diurno y uno nocturno cada día, y un grupo administrativo cada día hábil."
        : "Exactamente un grupo diurno y uno nocturno cada día.",
    status: cov ? "fail" : "pass",
    tab: "checks",
    tabLabel: "Detalles",
  });

  // ---- holidays ----
  const ms = f.maxStreak;
  const holStatus: Status = ms >= 4 || f.both2431 > 3 ? "fail" : ms >= 3 || f.both2431 > 0 ? "warn" : "pass";
  const top = f.streaks[0];
  tiles.push({
    id: "holidays",
    title: "Reparto de festivos",
    value: f.years.length > 1 ? `Racha de ${ms} años` : "n/d",
    detail:
      f.years.length < 2
        ? "Amplía el intervalo a varios años para evaluar el reparto de festivos."
        : `${f.repeats} veces un grupo trabaja el mismo turno en el mismo festivo que el año anterior${top ? `; racha más larga: grupo ${top.group} en ${top.name}, ${top.fromYear}–${top.toYear}` : ""}.${f.both2431 ? ` Un mismo grupo trabaja las noches del 24 y 31 de diciembre ${plural(f.both2431, "vez")} (${f.both2431List.slice(0, 3).map((x) => `${x.group} en ${x.year}`).join(", ")}${f.both2431 > 3 ? ", …" : ""}).` : ""}`,
    status: f.years.length < 2 ? "info" : holStatus,
    tab: "holidays",
    tabLabel: "Mapa de festivos",
  });

  // ---- balance ----
  const dn = [...g.map((x) => x.D), ...g.map((x) => x.N)];
  const spread = Math.max(Math.max(...g.map((x) => x.D)) - Math.min(...g.map((x) => x.D)), Math.max(...g.map((x) => x.N)) - Math.min(...g.map((x) => x.N)));
  const rel = spread / (avg(dn) || 1);
  tiles.push({
    id: "balance",
    title: "Equilibrio día / noche",
    value: spread === 0 ? "Igual" : `${spread} de diferencia`,
    detail: `Cada grupo tiene entre ${Math.min(...g.map((x) => x.D))} y ${Math.max(...g.map((x) => x.D))} turnos diurnos y entre ${Math.min(...g.map((x) => x.N))} y ${Math.max(...g.map((x) => x.N))} nocturnos.`,
    status: rel <= 0.02 ? "pass" : rel <= 0.05 ? "warn" : "fail",
    tab: "compare",
    tabLabel: "Por grupo",
  });

  // ---- weekends ----
  const wk = avg(g.map((x) => x.weekendOffShare));
  tiles.push({
    id: "weekends",
    title: "Fines de semana completos libres",
    value: pct(wk),
    detail: `En promedio, un grupo tiene libre sábado y domingo en el ${pct(wk)} de las semanas.`,
    status: "info",
    tab: "compare",
    tabLabel: "Por grupo",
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
    title: "Períodos más largos sin descanso",
    value: `${wr.days} días de trabajo`,
    detail:
      `Máximo de días de trabajo consecutivos${wr.group ? ` (grupo ${wr.group}, desde ${wr.from})` : ""}${maxWork !== null ? `, límite ${maxWork}` : ""}. ` +
      `Máximo de semanas seguidas sin sábado ni domingo libre: ${we.weeks}${maxWe !== null ? ` (límite ${maxWe})` : ""}.` +
      (maxWork === null && maxWe === null ? " Configura límites en «Reglas y umbrales» para verificarlos." : ""),
    status: workErr || weErr ? "fail" : "info",
    tab: "checks",
    tabLabel: "Detalles",
  });

  // ---- breaks, heavy stretches ----
  const lr = [Math.min(...g.map((x) => x.longestL)), Math.max(...g.map((x) => x.longestL))];
  const b4 = [Math.min(...g.map((x) => x.breaks4)), Math.max(...g.map((x) => x.breaks4))];
  const b7 = [Math.min(...g.map((x) => x.breaks7)), Math.max(...g.map((x) => x.breaks7))];
  const dense = Math.max(...g.map((x) => x.longestDense.weeks));
  const r2 = (r: number[]) => (r[0] === r[1] ? `${r[0]}` : `${r[0]}–${r[1]}`);
  tiles.push({
    id: "breaks",
    title: "Descanso más largo y período más cargado",
    value: `${r2(lr)} días libres`,
    detail: `Mayor racha libre por grupo. Descansos de 4 o más días: ${r2(b4)}; de 7 o más: ${r2(b7)}. Racha máxima de semanas de 36 h o más: ${dense} ${dense === 1 ? "semana" : "semanas"} seguidas.`,
    status: "info",
    tab: "compare",
    tabLabel: "Por grupo",
  });

  // ---- equality per cycle ----
  const cy = m.cycles;
  if (cy && cy.cycles.length) {
    tiles.push({
      id: "cycles",
      title: `Igualdad por ciclo de ${cy.weeks} semanas`,
      value: cy.allEqual ? "Idénticos" : `${cy.equalCount} de ${cy.cycles.length} iguales`,
      detail: cy.allEqual
        ? `En cada uno de los ${cy.cycles.length} ciclos completos, todos los grupos tienen exactamente los mismos turnos y horas.`
        : `Los grupos difieren en ${cy.cycles.length - cy.equalCount} de ${cy.cycles.length} ciclos completos; la diferencia se compensa solo después de varios ciclos.`,
      status: cy.allEqual ? "pass" : "info",
      tab: "compare",
      tabLabel: "Por grupo",
    });
  }

  // ---- pay ----
  try {
    const mo = payMonthly(a.schedule, DEFAULT_PAY, dayNum(a.from), dayNum(a.to));
    if (mo.months.length) {
      const ap = payApproaches(mo);
      tiles.push({
        id: "pay",
        title: "Pago adicional (interpretación legal predeterminada)",
        value: pct(ap.approaches[0].avg),
        detail: `En promedio para todos los grupos y meses, las horas extra y los recargos nocturnos suman aproximadamente ${pct(ap.approaches[0].avg)} al salario base. Mes máximo: ${pct(ap.approaches[1].max)}.`,
        status: "info",
        tab: "pay",
        tabLabel: "Detalle de pago",
      });
    }
  } catch {
    /* pay is optional context */
  }

  // ---- headline ----
  const hard = [hrs && "horas semanales", fd && "días libres", restErr && "descanso", cov && "cobertura", workErr && "días de trabajo consecutivos", weErr && "fines de semana"].filter(Boolean) as string[];
  const status: Status = hard.length ? "fail" : tiles.some((t) => t.status === "warn") ? "warn" : "pass";
  const headline = hard.length
    ? `No cumple las reglas: ${hard.join(", ")}`
    : status === "warn"
      ? "Cumple las reglas evaluadas, con observaciones sobre el reparto"
      : "Cumple todas las reglas evaluadas";
  const sub = hard.length
    ? `${c.errors} incumplimientos en ${weeksN} semanas completas. Las tarjetas muestran qué reglas fallan y por cuánto.`
    : `Se revisaron ${weeksN} semanas completas para ${a.schedule.groups.length} grupos, del ${a.from} al ${a.to}: ningún grupo supera ${rules.weeklyCap} h, todas las semanas tienen al menos ${rules.minFreeDays} días libres y se cumplen las reglas de descanso.`;

  const good: string[] = [];
  const bad: { text: string; level: "fail" | "warn" }[] = [];
  if (!hrs) good.push(`Las horas se mantienen dentro de ${rules.weeklyCap} h cada semana (máximo en 7 días móviles: ${c.maxRolling7Hours} h).`);
  else bad.push({ level: "fail", text: `${hrs} grupos-semana superan ${rules.weeklyCap} h (máximo ${c.maxWeekHours} h).` });
  if (!fd) good.push(`Todos tienen al menos ${rules.minFreeDays} días libres cada semana${pair === 1 ? ", siempre consecutivos" : ""}.`);
  else bad.push({ level: "fail", text: `${fd} grupos-semana tienen menos de ${rules.minFreeDays} días libres.` });
  if (wk >= 0.4) good.push(`Buenos descansos de fin de semana: el ${pct(wk)} de las semanas tiene sábado y domingo libres.`);
  if (ms >= 3 && f.years.length > 1) bad.push({ level: "warn", text: `Un mismo grupo puede trabajar el mismo turno en el mismo festivo ${ms} años seguidos.` });
  if (f.years.length > 1 && f.both2431 > 0) bad.push({ level: "warn", text: `Un mismo grupo trabaja las NOCHES del 24 y 31 de diciembre en ${f.both2431} casos: ${f.both2431List.map((x) => `${x.group} ${x.year}`).join(", ")}.` });
  if (f.years.length > 1 && ms <= 2 && f.both2431 === 0) good.push("Ningún grupo repite el mismo turno en un festivo más de dos años seguidos.");
  if (restErr) bad.push({ level: "fail", text: "Algunos turnos empiezan antes del descanso requerido (24 h después de una noche)." });
  if (workErr) bad.push({ level: "fail", text: `${workErr} rachas de más de ${maxWork} días de trabajo consecutivos (máximo ${wr.days}).` });
  else if (maxWork !== null) good.push(`Ningún grupo trabaja más de ${maxWork} días seguidos (máximo ${wr.days}).`);
  if (weErr) bad.push({ level: "fail", text: `${weErr} rachas de más de ${maxWe} semanas sin sábado ni domingo libre (máximo ${we.weeks}).` });
  else if (maxWe !== null) good.push(`Ningún grupo pasa más de ${maxWe} semanas sin sábado ni domingo libre (máximo ${we.weeks}).`);
  if (cov) bad.push({ level: "fail", text: `Hay ${cov} faltantes de cobertura.` });
  if (a.schedule.meta.handovers.length) {
    const sk = m.handovers.mondaySkipped;
    if (sk) bad.push({ level: "warn", text: `${sk} de ${m.handovers.total} relevos administrativos comienzan el martes porque el grupo sale de una noche de domingo.` });
  }

  const caveats: string[] = [];
  if (c.partialWeeks.length) caveats.push("Las semanas parciales de los extremos se muestran, pero no se evalúan sus horas ni días libres.");
  if (shortN) caveats.push(`Se contabilizan ${shortN} descansos cortos permitidos (por ejemplo, día → administración después de 12 h); no se consideran incumplimientos.`);
  caveats.push("El límite de 40 h corresponde a la semana natural, de lunes a domingo; administración cuenta como 8 h. Las interpretaciones de pago deben confirmarse con un abogado laboralista.");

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
