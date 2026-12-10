import * as XLSX from "xlsx";
import { dayNum, isoOf, weekday, type Override, type Proposal, type ShiftTypeDef } from "@rotation/engine";

export interface ImportOptions {
  id?: string;
  name?: string;
  /** Sheet name; default = first sheet. */
  sheet?: string;
}

export interface ImportedWeek {
  monday: string;
  /** Admin group named in the week (notes `TURNO "X"` or the 8-17 row), if any. */
  admin?: string;
  notes: string[];
}

export interface ImportResult {
  proposal: Proposal;
  weeks: ImportedWeek[];
  warnings: string[];
}

const MONTHS: Record<string, number> = {
  ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, sept: 9, set: 9, oct: 10, nov: 11, dic: 12,
  jan: 1, apr: 4, aug: 8, dec: 12,
};

/** Excel serial / ISO / "10-ago-26" / "1-sept-26" → epoch day, or null. */
export function parseSheetDate(v: unknown): number | null {
  if (typeof v === "number" && v > 20000 && v < 80000) return Math.floor(v) - 25569;
  if (v instanceof Date) return Math.floor((v.getTime() - v.getTimezoneOffset() * 60000) / 86400000);
  if (typeof v !== "string") return null;
  const s = v.trim().toLowerCase();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return dayNum(s.slice(0, 10));
  const m = /^(\d{1,2})[-/ .]+([a-záéíóú]+)\.?[-/ .]+(\d{2,4})$/.exec(s);
  if (m) {
    const mon = MONTHS[m[2].slice(0, 4)] ?? MONTHS[m[2].slice(0, 3)];
    if (!mon) return null;
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
    return dayNum(`${y}-${String(mon).padStart(2, "0")}-${String(+m[1]).padStart(2, "0")}`);
  }
  return null;
}

const DAY_HEADERS = ["LUN", "MAR", "MIE", "JUE", "VIE", "SAB", "DOM"];
const norm = (v: unknown) => String(v ?? "").trim().toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

interface Cell {
  group: string;
  start: number; // absolute minutes
  end: number;
  admin: boolean;
}

/** Import their "HORARIO DEL PERSONAL DE OPERACIÓN" layout into an explicit-schedule proposal. */
export function importSchedule(data: Uint8Array | ArrayBuffer, opts: ImportOptions = {}): ImportResult {
  const wb = XLSX.read(data, { type: "array", cellDates: false });
  const ws = wb.Sheets[opts.sheet ?? wb.SheetNames[0]];
  if (!ws) throw new Error("No se encontró la hoja de cálculo.");
  const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null });
  const warnings: string[] = [];

  // locate the header row (LUN MAR … in B–H)
  const hdr = rows.findIndex((r) => DAY_HEADERS.every((h, i) => norm(r[i + 1]) === h));
  if (hdr < 0) throw new Error("No se encontró la fila de encabezados LUN MAR MIE JUE VIE SAB DOM en las columnas B–H.");

  const cells: Cell[] = [];
  const weeks: ImportedWeek[] = [];
  let cur: { days: number[]; week: ImportedWeek } | null = null;
  const letters = new Set<string>();

  for (let r = hdr + 1; r < rows.length; r++) {
    const row = rows[r];
    const dates = [1, 2, 3, 4, 5, 6, 7].map((c) => parseSheetDate(row[c]));
    if (dates.every((d) => d !== null)) {
      const days = dates as number[];
      if (weekday(days[0]) !== 0) warnings.push(`Fila ${r + 1}: la semana no comienza en lunes (${isoOf(days[0])}).`);
      cur = { days, week: { monday: isoOf(days[0]), notes: [] } };
      weeks.push(cur.week);
      continue;
    }
    if (!cur) continue;
    const label = String(row[0] ?? "").trim();
    const note = String(row[8] ?? "").trim();
    if (note) {
      cur.week.notes.push(note);
      const t = /TURNO\s*["“”']?\s*([A-Z])\b/i.exec(note);
      if (t) cur.week.admin = t[1].toUpperCase();
    }
    const lm = /^(\d{1,2})\s*-\s*(\d{1,2})$/.exec(label);
    if (!lm) continue;
    const a = +lm[1];
    let b = +lm[2];
    if (b <= a) b += 24;
    const admin = a === 8 && b === 17;
    for (let c = 0; c < 7; c++) {
      const g = String(row[c + 1] ?? "").trim().toUpperCase();
      if (!g) continue;
      if (!/^[A-Z]$/.test(g)) {
        warnings.push(`Fila ${r + 1}, columna ${"BCDEFGH"[c]}: "${g}" no es una sola letra de grupo; se omitió.`);
        continue;
      }
      letters.add(g);
      cells.push({ group: g, start: cur.days[c] * 1440 + a * 60, end: cur.days[c] * 1440 + b * 60, admin });
      if (admin) cur.week.admin = g;
    }
  }
  if (weeks.length === 0) throw new Error("No se encontraron bloques semanales (filas con fechas).");

  // notes-based admin (8 h format): Mon–Fri A for the TURNO group, unless an 8-17 row already supplies it
  const hasAdminRow = cells.some((c) => c.admin);
  const adminCells: Cell[] = [];
  if (!hasAdminRow) {
    for (const w of weeks) {
      if (!w.admin) continue;
      const mon = dayNum(w.monday);
      letters.add(w.admin);
      // coming off a night that ends Monday morning → admin starts Tuesday (skipMondayAfterNight)
      const offNight = cells.some((c) => !c.admin && c.group === w.admin && c.start === mon * 1440);
      for (let i = offNight ? 1 : 0; i < 5; i++) adminCells.push({ group: w.admin, start: (mon + i) * 1440 + 480, end: (mon + i) * 1440 + 480 + 540, admin: true });
    }
  }

  // merge touching rotation blocks of the same group into one jornada
  const rotation = cells.filter((c) => !c.admin);
  const firstDay = dayNum(weeks[0].monday);
  const merged: Cell[] = [];
  for (const g of [...letters].sort()) {
    const mine = rotation.filter((c) => c.group === g).sort((x, y) => x.start - y.start);
    for (const c of mine) {
      const last = merged[merged.length - 1];
      if (last && last.group === g && last.end === c.start) last.end = c.end;
      else merged.push({ ...c });
    }
  }

  const explicit: Override[] = [];
  const preludeNights: string[] = [];
  const dur: Record<"D" | "N", Record<string, number>> = { D: {}, N: {} };
  const startOf: Record<"D" | "N", Record<string, number>> = { D: {}, N: {} };
  for (const m of merged) {
    const day = Math.floor(m.start / 1440);
    const startMin = m.start - day * 1440;
    const hours = (m.end - m.start) / 60;
    if (startMin < 240) {
      if (day === firstDay && startMin === 0) {
        // tail of a night that started the evening before the sheet: model it as that night (prelude week)
        preludeNights.push(m.group);
        continue;
      }
      warnings.push(`${isoOf(day)} ${m.group}: el turno que empieza a las ${String(startMin / 60)} h no se puede asignar a D/N/A; se omitió.`);
      continue;
    }
    const type: "D" | "N" = startMin < 14 * 60 ? "D" : "N";
    explicit.push({ date: isoOf(day), group: m.group, code: type });
    dur[type][String(hours)] = (dur[type][String(hours)] ?? 0) + 1;
    startOf[type][String(startMin)] = (startOf[type][String(startMin)] ?? 0) + 1;
  }
  for (const c of [...cells.filter((x) => x.admin), ...adminCells]) {
    const day = Math.floor(c.start / 1440);
    explicit.push({ date: isoOf(day), group: c.group, code: "A" });
  }

  const most = (o: Record<string, number>, fallback: number) =>
    Object.entries(o).sort((a, b) => b[1] - a[1])[0]?.[0] ?? String(fallback);
  const mk = (t: "D" | "N", fbStart: number, fbHours: number): ShiftTypeDef => {
    const st = +most(startOf[t], fbStart);
    const h = +most(dur[t], fbHours);
    const distinct = Object.keys(dur[t]).length;
    if (distinct > 1) {
      // sheet-edge cuts are expected (one extra duration); more than that is worth a warning
      const total = Object.values(dur[t]).reduce((a, b) => a + b, 0);
      const minor = total - Math.max(...Object.values(dur[t]));
      if (minor > 2) warnings.push(`Los turnos ${t} tienen distintas duraciones (${JSON.stringify(dur[t])}); se usan ${h} h.`);
    }
    return { start: `${String(Math.floor(st / 60)).padStart(2, "0")}:${String(st % 60).padStart(2, "0")}`, hours: h };
  };
  const D = mk("D", 480, 12);
  const N = mk("N", 1200, 12);

  const groups = [...letters].sort();
  const monday0 = weeks[0].monday;
  // the pre-sheet night started on the previous Sunday, in a prelude week before the first Monday
  for (const g of preludeNights) explicit.push({ date: isoOf(firstDay - 1), group: g, code: "N" });
  const startDate = preludeNights.length ? isoOf(firstDay - 7) : monday0;
  const proposal: Proposal = {
    id: opts.id ?? "imported",
    name: opts.name ?? "Horario importado",
    status: "draft",
    groups,
    rows: [],
    shiftTypes: { D, N },
    startDate,
    analysisFrom: monday0,
    admin: { enabled: explicit.some((e) => e.code === "A") },
    explicit,
    notes: `Importado de la hoja "${opts.sheet ?? wb.SheetNames[0]}": ${weeks.length} semanas desde ${monday0}.`,
  };
  return { proposal, weeks, warnings };
}
