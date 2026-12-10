import { DEFAULT_SHIFT_TYPES, DEFAULT_START_DATE } from "./defaults";
import { dayNum, daysInMonth, isMonday, isoOf, mondayOf, weekday } from "./dates";
import { buildSchedule, crossesMidnight } from "./schedule";
import type { Handover, LineConfig, Proposal, Schedule, ShiftTypes, Stint, StintPlan } from "./types";

export function groupList(p: Proposal): string[] {
  return typeof p.groups === "string" ? p.groups.split("") : [...p.groups];
}

export function resolveShiftTypes(p: Proposal): ShiftTypes {
  const t = p.shiftTypes ?? {};
  return {
    D: { ...DEFAULT_SHIFT_TYPES.D, ...t.D },
    N: { ...DEFAULT_SHIFT_TYPES.N, ...t.N },
    A: { ...DEFAULT_SHIFT_TYPES.A, ...t.A },
  };
}

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY_NAMES_ES = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];

// --------------------------------------------------------------------------------------------
// Line generator
// --------------------------------------------------------------------------------------------

/** The 7 codes ("D" "N" "A" or "" per day) of a line week. "A" alone means an admin week (Mon–Fri admin). */
export function lineWeekCodes(week: string): string[] {
  const w = week.trim().toUpperCase();
  const s = w === "A" ? "AAAAALL" : w;
  return s.split("").map((ch) => (ch === "D" || ch === "N" || ch === "A" ? ch : ""));
}

const isAdminLineWeek = (week: string) => lineWeekCodes(week).filter((c) => c === "A").length >= 4;

/** Admin order = admin.order, else the group order. */
function adminOrder(p: Proposal): string[] {
  return (p.admin.order ?? groupList(p).join("")).split("");
}

/** Default spacing of the offsets: the first run of admin weeks, else P ÷ groups (at least 1). */
export function defaultLineStep(line: LineConfig, groupCount: number): number {
  if (line.stintLength && line.stintLength > 0) return line.stintLength;
  const P = line.weeks.length;
  let run = 0;
  let first = 0;
  for (let i = 0; i < P; i++) {
    if (isAdminLineWeek(line.weeks[i])) run++;
    else if (run) {
      first = run;
      break;
    }
  }
  if (!first && run) first = run;
  return first || Math.max(1, Math.round(P / Math.max(1, groupCount)));
}

/** Week offset of each group: explicit `line.offsets`, else (position in the admin order) × step, modulo P. */
export function lineOffsets(p: Proposal): Record<string, number> {
  const line = p.line!;
  const P = line.weeks.length;
  const step = defaultLineStep(line, groupList(p).length);
  const order = adminOrder(p);
  const out: Record<string, number> = {};
  groupList(p).forEach((g, i) => {
    const pos = order.indexOf(g);
    const def = ((pos >= 0 ? pos : i) * step) % Math.max(1, P);
    const given = line.offsets?.[g];
    out[g] = given !== undefined ? ((given % P) + P) % P : def;
  });
  return out;
}

function validateLine(p: Proposal, errors: string[], coverage: string[]) {
  const line = p.line!;
  const groups = groupList(p);
  const P = line.weeks.length;
  if (P === 0) {
    errors.push("La línea no tiene semanas.");
    return;
  }
  line.weeks.forEach((w, i) => {
    const t = w.trim().toUpperCase();
    if (t !== "A" && (t.length !== 7 || /[^DNALO]/.test(t))) errors.push(`La semana ${i + 1} de la línea debe tener 7 códigos (D N A L O) o "A" (tiene "${w}").`);
  });
  if (line.offsets) {
    for (const [g, o] of Object.entries(line.offsets)) {
      if (!groups.includes(g)) errors.push(`La posición inicial corresponde al grupo desconocido ${g}.`);
      if (!Number.isInteger(o)) errors.push(`La posición inicial del grupo ${g} debe ser un número entero de semanas.`);
    }
  }
  if (errors.length) return;
  // Coverage is judged on the generated calendar: simulate one full cycle of P weeks. Because every group
  // follows the same P-week line, the calendar repeats after P weeks, so one cycle covers every combination.
  const off = lineOffsets(p);
  const msgs: string[] = [];
  let bad = 0;
  for (let w = 0; w < P; w++) {
    for (let c = 0; c < 7; c++) {
      let d = 0;
      let n = 0;
      for (const g of groups) {
        const code = lineWeekCodes(line.weeks[(w + off[g]) % P])[c];
        if (code === "D") d++;
        else if (code === "N") n++;
      }
      if (d !== 1 || n !== 1) {
        bad++;
        if (msgs.length < 8) msgs.push(`Semana ${w + 1} de ${P}, ${DAY_NAMES_ES[c]}: ${d} turnos de día y ${n} de noche (se necesita uno de cada uno).`);
      }
    }
  }
  coverage.push(...msgs);
  if (bad > msgs.length) coverage.push(`… y ${bad - msgs.length} días más sin exactamente un turno de día y uno de noche.`);
}

// --------------------------------------------------------------------------------------------
// Validation
// --------------------------------------------------------------------------------------------

export interface Validation {
  /** Structural problems: the schedule cannot be generated. */
  errors: string[];
  /**
   * Coverage problems. For a weekly pattern: every column of the rows needs exactly one D and one N.
   * For a line: checked on the generated calendar over one full cycle (never per column).
   */
  coverage: string[];
}

export function validateProposal(p: Proposal): Validation {
  const errors: string[] = [];
  const coverage: string[] = [];
  const groups = groupList(p);
  if (groups.length === 0) errors.push("No hay grupos definidos.");
  if (new Set(groups).size !== groups.length) errors.push("Hay letras de grupo duplicadas.");
  if (p.startDate && !isMonday(dayNum(p.startDate))) errors.push("La fecha de inicio debe ser lunes.");

  if (p.line) {
    validateLine(p, errors, coverage);
    return { errors, coverage };
  }

  if (p.rows.length > 0) {
    p.rows.forEach((r, i) => {
      if (r.length !== 7) errors.push(`La fila ${i + 1} debe tener 7 códigos (tiene ${r.length}).`);
      if (/[^DNALO]/.test(r)) errors.push(`La fila ${i + 1} contiene códigos inválidos (permitidos: D N A L O).`);
    });
    const R = p.rows.length;
    const rotating = groups.length - (p.admin.enabled && !p.admin.embedded ? 1 : 0);
    if (rotating !== R) errors.push(`${R} filas necesitan ${R} grupos rotativos, pero hay ${rotating}.`);
    for (let c = 0; c < 7; c++) {
      let d = 0;
      let n = 0;
      for (const r of p.rows) {
        if (r[c] === "D") d++;
        if (r[c] === "N") n++;
      }
      const day = DAY_NAMES_ES[c];
      if (d !== 1) coverage.push(`${day}: ${d} turnos de día en las filas (se necesita exactamente 1).`);
      if (n !== 1) coverage.push(`${day}: ${n} turnos de noche en las filas (se necesita exactamente 1).`);
    }
  }
  if (p.admin.enabled && !p.admin.embedded) {
    const order = adminOrder(p);
    if (order.some((g) => !groups.includes(g))) errors.push("El orden administrativo contiene grupos desconocidos.");
    if (!p.admin.stints && p.rows.length > 0) errors.push("La administración está activada pero no tiene un plan de períodos.");
    const st = p.admin.stints;
    if (st?.type === "monthly" && (st.day < 1 || st.day > 31)) errors.push("El día de cambio mensual debe estar entre 1 y 31.");
    if (st?.type === "dates") {
      for (const d of st.dates) if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) errors.push(`La fecha de cambio "${d}" no tiene el formato AAAA-MM-DD.`);
    }
  }
  return { errors, coverage };
}

// --------------------------------------------------------------------------------------------
// Stint plans
// --------------------------------------------------------------------------------------------

/** True for plans measured in whole weeks (fixed / list / periodic). Date-based plans can change mid-week. */
export function isWeekPlan(plan: StintPlan): plan is Extract<StintPlan, { type: "fixed" | "list" | "periodic" }> {
  return plan.type === "fixed" || plan.type === "list" || plan.type === "periodic";
}

/** Changeover weeks (week indices > 0) for a week-based stint plan, up to `totalWeeks`. */
export function changeoverWeeks(plan: StintPlan, totalWeeks: number): number[] {
  const out: number[] = [];
  const push = (w: number) => w > 0 && w < totalWeeks && out.push(w);
  if (!isWeekPlan(plan)) return out;
  if (plan.type === "fixed") {
    const len = Math.max(1, plan.length);
    for (let w = Math.max(1, plan.first); w < totalWeeks; w += len) push(w);
  } else {
    const lens = plan.lengths.map((l) => Math.max(1, l));
    if (lens.length === 0) return out;
    let w = 0;
    let i = 0;
    while (true) {
      const len = plan.type === "periodic" ? lens[i % lens.length] : lens[Math.min(i, lens.length - 1)];
      w += len;
      if (w >= totalWeeks) break;
      push(w);
      i++;
    }
  }
  return out;
}

/**
 * Changeover day indices (relative to the schedule start, > 0) for any stint plan.
 * Week-based plans change on Mondays; "monthly" and "dates" plans change on calendar dates, mid-week included.
 */
export function changeoverDays(plan: StintPlan, startDay: number, totalDays: number): number[] {
  const totalWeeks = Math.ceil(totalDays / 7);
  if (isWeekPlan(plan)) return changeoverWeeks(plan, totalWeeks).map((w) => w * 7);
  const days = new Set<number>();
  const add = (abs: number) => {
    const i = abs - startDay;
    if (i > 0 && i < totalDays) days.add(i);
  };
  if (plan.type === "dates") {
    for (const d of plan.dates) add(dayNum(d));
  } else {
    const every = Math.max(1, plan.everyMonths ?? 1);
    const start = new Date(startDay * 86_400_000);
    let y = start.getUTCFullYear();
    let m = start.getUTCMonth(); // 0-based
    let dom = plan.day;
    if (plan.first) {
      const f = new Date(dayNum(plan.first) * 86_400_000);
      y = f.getUTCFullYear();
      m = f.getUTCMonth();
      dom = f.getUTCDate();
    }
    for (let k = 0; k < 2000; k++) {
      const mm = m + k * every;
      const yy = y + Math.floor(mm / 12);
      const mo = ((mm % 12) + 12) % 12;
      const date = dayNum(`${yy}-${String(mo + 1).padStart(2, "0")}-${String(Math.min(dom, daysInMonth(yy, mo + 1))).padStart(2, "0")}`);
      if (date - startDay >= totalDays) break;
      add(date);
    }
  }
  return [...days].sort((a, b) => a - b);
}

// --------------------------------------------------------------------------------------------
// Generation
// --------------------------------------------------------------------------------------------

/** lcm helper for the cycle length of a fixed arrangement. */
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
const lcm = (a: number, b: number) => (a / gcd(a, b)) * b;

/**
 * Generate a schedule from `startDate` through at least `to` (whole weeks).
 * The analysis window is independent of this: see `runChecks` and `computeMetrics`.
 */
export function generateSchedule(p: Proposal, to: string): Schedule {
  const { errors } = validateProposal(p);
  if (errors.length) throw new Error(`Propuesta inválida "${p.id}": ${errors.join(" ")}`);

  const groups = groupList(p);
  const shiftTypes = resolveShiftTypes(p);
  let startDay = dayNum(p.startDate ?? DEFAULT_START_DATE);
  const toDay = dayNum(to);

  const blankBase = !p.line && p.rows.length === 0;
  // explicit-only proposals: derive the start from the data
  if (!p.startDate && blankBase && p.explicit?.length) {
    startDay = mondayOf(Math.min(...p.explicit.map((e) => dayNum(e.date))));
  }
  const explicitEnd = p.explicit?.length ? Math.max(...p.explicit.map((e) => dayNum(e.date))) : toDay;
  const lastDay = blankBase ? Math.max(explicitEnd, startDay) : toDay;
  const weeks = Math.max(1, Math.ceil((lastDay - startDay + 1) / 7));
  const nDays = weeks * 7;

  const raw: Record<string, string[]> = {};
  for (const g of groups) raw[g] = new Array(nDays).fill("");
  const handovers: Handover[] = [];
  const stints: Stint[] = [];
  const adjustmentWeeks: string[] = [];
  let adminEnabled = p.admin.enabled && !p.admin.embedded;
  let cycleWeeks: number | undefined;
  const R = p.rows.length;
  const rowCode = (r: number, c: number): string => {
    const ch = p.rows[r][c];
    return ch === "D" || ch === "N" || ch === "A" ? ch : "";
  };

  if (p.line) {
    // ---- line: group g on week w does line week (w + offset[g]) mod P ----
    const line = p.line;
    const P = line.weeks.length;
    const off = lineOffsets(p);
    const adminOfWeek: (string | null)[] = [];
    for (let w = 0; w < weeks; w++) {
      let adm: string | null = null;
      for (const g of groups) {
        const lw = line.weeks[(w + off[g]) % P];
        const codes = lineWeekCodes(lw);
        for (let c = 0; c < 7; c++) raw[g][w * 7 + c] = codes[c];
        if (isAdminLineWeek(lw)) adm = g;
      }
      adminOfWeek.push(adm);
    }
    adminEnabled = line.weeks.some(isAdminLineWeek);
    cycleWeeks = P;
    // stints and handovers read off the generated admin weeks
    let from = 0;
    for (let w = 0; w <= weeks; w++) {
      const cur = w < weeks ? adminOfWeek[w] : null;
      const prev = w > 0 ? adminOfWeek[w - 1] : null;
      if (w > 0 && cur !== prev) {
        if (prev) stints.push(makeStint(prev, from * 7, w * 7 - 1, startDay, raw));
        if (cur && prev) {
          const sun = w * 7 - 1;
          const outPrev = raw[cur][sun];
          const mondaySkipped = outPrev === "N" && crossesMidnight(shiftTypes.N) && raw[cur][w * 7] === "" && raw[cur][w * 7 + 1] === "A";
          handovers.push({
            week: w,
            date: isoOf(startDay + w * 7),
            weekday: 0,
            out: cur,
            in: prev,
            slot: -1,
            outSunday: outPrev || "-",
            mondaySkipped,
            shortRest: outPrev === "D" && raw[cur][w * 7] === "A",
          });
        }
        from = w;
      } else if (w === 0) from = 0;
    }
  } else if (R > 0 && p.admin.embedded) {
    // ---- embedded admin: group k on week w does row (w + k + cum(w)) mod R ----
    const adj = (p.adjustments ?? [])
      .map((a) => {
        const d = dayNum(a.monday);
        if (!isMonday(d)) throw new Error(`Ajuste ${a.year}: ${a.monday} no es lunes.`);
        return { ...a, week: (d - startDay) / 7 };
      })
      .sort((a, b) => a.week - b.week);
    let cum = 0;
    for (let w = 0; w < weeks; w++) {
      const a = adj.find((x) => x.week === w);
      groups.forEach((g, k) => {
        for (let c = 0; c < 7; c++) {
          if (a) {
            const ch = a.codes[g]?.[c];
            raw[g][w * 7 + c] = ch === "D" || ch === "N" || ch === "A" ? ch : "";
          } else {
            raw[g][w * 7 + c] = rowCode((((w + k + cum) % R) + R) % R, c);
          }
        }
      });
      if (a) {
        adjustmentWeeks.push(isoOf(startDay + w * 7));
        cum += a.delta; // applies from the following week
      }
    }
  } else if (R > 0) {
    // ---- main model: pattern + slots + admin stints (day-based changeovers) ----
    const adminOn = p.admin.enabled;
    const order = adminOrder(p);
    const policy = p.admin.handover ?? "skipMondayAfterNight";
    let admin: string | null = adminOn ? (p.initialAdmin ?? order[0]) : null;
    const slotOf = new Map<string, number>();
    if (p.initialSlots) {
      for (const [g, s] of Object.entries(p.initialSlots)) slotOf.set(g, s);
    } else {
      groups.filter((g) => g !== admin).forEach((g, i) => slotOf.set(g, i));
    }
    const plan = adminOn ? p.admin.stints : undefined;
    const changeDays = new Set(plan ? changeoverDays(plan, startDay, nDays) : []);
    let stintFrom = 0;
    let skipDay = -1;

    if (plan && isWeekPlan(plan) && plan.type === "fixed") {
      cycleWeeks = lcm(R, Math.max(1, plan.length) * Math.max(1, order.length));
    }

    for (let i = 0; i < nDays; i++) {
      const w = Math.floor(i / 7);
      const c = i % 7;
      if (adminOn && admin && changeDays.has(i)) {
        const out = order[(order.indexOf(admin) + 1) % order.length];
        const inn = admin;
        const slot = slotOf.get(out);
        if (slot === undefined) throw new Error(`Cambio del ${isoOf(startDay + i)}: el grupo ${out} no tiene puesto de rotación.`);
        slotOf.delete(out);
        slotOf.set(inn, slot);
        const prevDay = i - 1;
        const outPrev = raw[out][prevDay];
        const adminDay = c < 5; // admin only runs Mon–Fri
        let mondaySkipped = false;
        let shortRest = false;
        let sundayCoveredBy: string | undefined;
        if (policy === "skipMondayAfterNight") {
          if (outPrev === "N" && crossesMidnight(shiftTypes.N) && adminDay) {
            mondaySkipped = true;
            skipDay = i;
          } else if (outPrev === "D" && adminDay) {
            shortRest = true;
          }
        } else if (policy === "returningCoversSunday" && (outPrev === "D" || outPrev === "N")) {
          raw[inn][prevDay] = outPrev;
          raw[out][prevDay] = "";
          sundayCoveredBy = inn;
        }
        handovers.push({
          week: w,
          date: isoOf(startDay + i),
          weekday: c,
          out,
          in: inn,
          slot,
          outSunday: outPrev || "-",
          mondaySkipped,
          shortRest,
          sundayCoveredBy,
        });
        stints.push(makeStint(inn, stintFrom, i - 1, startDay, raw));
        admin = out;
        stintFrom = i;
      }
      for (const g of groups) {
        if (g === admin) {
          raw[g][i] = c < 5 && i !== skipDay ? "A" : "";
        } else {
          const slot = slotOf.get(g);
          if (slot === undefined) continue;
          raw[g][i] = rowCode((((w + slot) % R) + R) % R, c);
        }
      }
    }
    if (adminOn && admin) stints.push(makeStint(admin, stintFrom, nDays - 1, startDay, raw));
  }

  // Explicit entries, then overrides (trades, swaps), are applied last.
  const apply = (list?: { date: string; group: string; code: string }[]) => {
    for (const e of list ?? []) {
      const i = dayNum(e.date) - startDay;
      if (!raw[e.group] || i < 0 || i >= nDays) continue;
      raw[e.group][i] = e.code === "D" || e.code === "N" || e.code === "A" ? e.code : "";
    }
  };
  apply(p.explicit);
  apply(p.overrides);

  const sched = buildSchedule(groups, startDay, raw, shiftTypes, { handovers, stints, adjustmentWeeks, adminEnabled, cycleWeeks });
  // report the outgoing group's derived Sunday code (L / O) when no shift started that day
  for (const h of handovers) {
    if (h.outSunday === "-") h.outSunday = sched.codes[h.out][(h.week * 7 + h.weekday) - 1] ?? "-";
  }
  return sched;
}

function makeStint(group: string, fromDay: number, toDay: number, startDay: number, raw: Record<string, string[]>): Stint {
  let first = fromDay;
  while (first <= toDay && raw[group][first] !== "A") first++;
  const startsOn = first <= toDay ? DAY_NAMES[weekday(startDay + first)] : DAY_NAMES[weekday(startDay + fromDay)];
  return {
    group,
    fromWeek: Math.floor(fromDay / 7),
    toWeek: Math.floor(toDay / 7),
    from: isoOf(startDay + fromDay),
    to: isoOf(startDay + toDay),
    weeks: Math.round(((toDay - fromDay + 1) / 7) * 100) / 100,
    fromDay,
    toDay,
    startsOn,
  };
}
