import type { Proposal } from "./types";

type Obj = Record<string, unknown>;
const object = (value: unknown): value is Obj => !!value && typeof value === "object" && !Array.isArray(value);
const isoDate = (value: unknown): value is string => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value;
};

/** Validate shape and references separately from coverage and labour rules. */
export function validateProposalStructure(value: unknown, index = 0): asserts value is Proposal {
  const root = `Propuesta ${index + 1}`;
  const fail = (path: string, detail: string): never => { throw new Error(`${root}, ${path}: ${detail}`); };
  if (!object(value)) return fail("raíz", "debe ser un objeto.");
  const p = value as Obj;
  for (const k of ["id", "name"] as const) if (typeof p[k] !== "string" || !(p[k] as string).trim()) fail(k, "debe ser un texto no vacío.");
  if (!(typeof p.groups === "string" || (Array.isArray(p.groups) && p.groups.every((g) => typeof g === "string")))) fail("groups", "debe contener letras de grupo.");
  const groups: string[] = typeof p.groups === "string" ? [...p.groups] : p.groups as string[];
  if (!groups.length || groups.some((g) => !/^[A-Za-z0-9]$/.test(g)) || new Set(groups).size !== groups.length) fail("groups", "use identificadores únicos de un carácter (por ejemplo ABCDE).");
  const member = (g: unknown, path: string) => { if (typeof g !== "string" || !groups.includes(g)) fail(path, `grupo desconocido: ${String(g)}.`); };
  const date = (d: unknown, path: string) => { if (!isoDate(d)) fail(path, "use una fecha real en formato AAAA-MM-DD."); };
  const posInt = (n: unknown, path: string) => { if (!Number.isInteger(n) || (n as number) < 1) fail(path, "debe ser un entero mayor que cero."); };
  const week = (w: unknown, path: string, shorthand = false) => {
    const normalized = typeof w === "string" && shorthand ? w.trim().toUpperCase() : w;
    if (typeof normalized !== "string" || !(shorthand && normalized === "A") && !/^[DNALO]{7}$/.test(normalized)) fail(path, "use siete códigos D, N, A, L u O, de lunes a domingo.");
  };
  if (!Array.isArray(p.rows)) fail("rows", "debe ser una lista de semanas.");
  (p.rows as unknown[]).forEach((w, i) => week(w, `rows[${i}]`));
  if (p.startDate !== undefined) { date(p.startDate, "startDate"); if (new Date(`${p.startDate}T00:00:00Z`).getUTCDay() !== 1) fail("startDate", "debe ser lunes."); }
  if (p.analysisFrom !== undefined) date(p.analysisFrom, "analysisFrom");
  if (p.status !== undefined && !["recommended", "backup", "draft"].includes(p.status as string)) fail("status", "debe ser recommended, backup o draft.");
  if (p.notes !== undefined && typeof p.notes !== "string") fail("notes", "debe ser texto.");
  if (p.initialAdmin !== undefined) member(p.initialAdmin, "initialAdmin");
  const offsets = (v: unknown, path: string, negative = false) => {
    if (!object(v)) return fail(path, "debe asociar grupos con números enteros.");
    for (const [g, n] of Object.entries(v)) { member(g, `${path}.${g}`); if (!Number.isInteger(n) || (!negative && (n as number) < 0)) fail(`${path}.${g}`, negative ? "debe ser un entero." : "debe ser un entero no negativo."); }
  };
  if (p.initialSlots !== undefined) offsets(p.initialSlots, "initialSlots");
  if (!object(p.admin)) return fail("admin", "debe ser un objeto.");
  const admin = p.admin as Obj;
  if (typeof admin.enabled !== "boolean") fail("admin.enabled", "debe ser true o false.");
  if (admin.embedded !== undefined && typeof admin.embedded !== "boolean") fail("admin.embedded", "debe ser true o false.");
  if (admin.order !== undefined) {
    if (typeof admin.order !== "string") fail("admin.order", "debe ser una secuencia de grupos.");
    for (const g of admin.order as string) member(g, "admin.order");
  }
  if (admin.handover !== undefined && !["skipMondayAfterNight", "returningCoversSunday"].includes(admin.handover as string)) fail("admin.handover", "política desconocida.");
  if (admin.stints !== undefined) {
    if (!object(admin.stints)) return fail("admin.stints", "debe ser un objeto.");
    const st = admin.stints;
    if (st.type === "fixed") { posInt(st.first, "admin.stints.first"); posInt(st.length, "admin.stints.length"); }
    else if (st.type === "list" || st.type === "periodic") {
      if (!Array.isArray(st.lengths) || !st.lengths.length) fail("admin.stints.lengths", "debe ser una lista no vacía.");
      (st.lengths as unknown[]).forEach((v, i) => posInt(v, `admin.stints.lengths[${i}]`));
    } else if (st.type === "monthly") {
      posInt(st.day, "admin.stints.day"); if ((st.day as number) > 31) fail("admin.stints.day", "debe estar entre 1 y 31.");
      if (st.everyMonths !== undefined) posInt(st.everyMonths, "admin.stints.everyMonths");
      if (st.first !== undefined) date(st.first, "admin.stints.first");
    } else if (st.type === "dates") {
      if (!Array.isArray(st.dates)) fail("admin.stints.dates", "debe ser una lista de fechas.");
      (st.dates as unknown[]).forEach((d, i) => date(d, `admin.stints.dates[${i}]`));
    } else fail("admin.stints.type", "tipo de período desconocido.");
  }
  if (p.line !== undefined) {
    if (!object(p.line)) return fail("line", "debe ser un objeto.");
    const line = p.line;
    if (!Array.isArray(line.weeks) || !line.weeks.length) fail("line.weeks", "debe ser una lista no vacía.");
    (line.weeks as unknown[]).forEach((w, i) => week(w, `line.weeks[${i}]`, true));
    if (line.offsets !== undefined) offsets(line.offsets, "line.offsets", true);
    if (line.stintLength !== undefined) posInt(line.stintLength, "line.stintLength");
  }
  if (p.shiftTypes !== undefined) {
    if (!object(p.shiftTypes)) return fail("shiftTypes", "debe ser un objeto.");
    for (const [code, def] of Object.entries(p.shiftTypes)) {
      if (!/[DNA]/.test(code) || code.length !== 1 || !object(def)) fail(`shiftTypes.${code}`, "definición de turno desconocida.");
      const s = def as Obj;
      if (typeof s.start !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(s.start)) fail(`shiftTypes.${code}.start`, "use una hora HH:MM válida.");
      for (const key of ["hours", "span"] as const) if ((key === "hours" || s[key] !== undefined) && (typeof s[key] !== "number" || !Number.isFinite(s[key]) || (s[key] as number) <= 0 || (s[key] as number) > 24)) fail(`shiftTypes.${code}.${key}`, "debe ser un número mayor que 0 y como máximo 24.");
    }
  }
  for (const key of ["explicit", "overrides"] as const) if (p[key] !== undefined) {
    if (!Array.isArray(p[key])) fail(key, "debe ser una lista.");
    (p[key] as unknown[]).forEach((entry, i) => {
      const path = `${key}[${i}]`;
      if (!object(entry)) return fail(path, "debe ser un objeto.");
      date(entry.date, `${path}.date`); member(entry.group, `${path}.group`);
      if (typeof entry.code !== "string" || !/^[DNALO]$/.test(entry.code)) fail(`${path}.code`, "use D, N, A, L u O.");
      if (typeof p.startDate === "string" && typeof entry.date === "string" && entry.date < p.startDate) fail(`${path}.date`, "no puede ser anterior a startDate.");
    });
  }
  if (p.adjustments !== undefined) {
    if (!Array.isArray(p.adjustments)) fail("adjustments", "debe ser una lista.");
    (p.adjustments as unknown[]).forEach((entry, i) => {
      const path = `adjustments[${i}]`;
      if (!object(entry)) return fail(path, "debe ser un objeto.");
      if (!Number.isInteger(entry.year)) fail(`${path}.year`, "debe ser un año entero.");
      if (!Number.isInteger(entry.delta)) fail(`${path}.delta`, "debe ser un entero.");
      date(entry.monday, `${path}.monday`);
      if (new Date(`${entry.monday}T00:00:00Z`).getUTCDay() !== 1) fail(`${path}.monday`, "debe ser lunes.");
      if (!object(entry.codes)) return fail(`${path}.codes`, "debe asociar grupos con semanas.");
      for (const [g, w] of Object.entries(entry.codes)) { member(g, `${path}.codes.${g}`); week(w, `${path}.codes.${g}`); }
    });
  }
}
