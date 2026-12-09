import * as XLSX from "xlsx";
import {
  dayNum,
  fmtEs,
  generateSchedule,
  hhmm,
  isoOf,
  legalHolidays,
  eveHolidays,
  type Proposal,
  type Schedule,
} from "@rotation/engine";

const HEADERS = ["LUN", "MAR", "MIE", "JUE", "VIE", "SAB", "DOM"];
const SHORT = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"];

const hourLabel = (start: string, hours: number) => {
  const a = hhmm(start) / 60;
  const b = (a + hours) % 24;
  return `${a}-${b}`;
};

/** Export a generated schedule in their layout (Spanish). Rows: D, N and the admin row (if the schedule has admin days). */
export function scheduleToSheet(s: Schedule, from?: string, to?: string): XLSX.WorkSheet {
  const first = from ? Math.max(dayNum(from) - ((dayNum(from) + 3) % 7), s.startDay) : s.startDay;
  const last = to ? Math.min(dayNum(to), s.endDay) : s.endDay;
  const hasAdmin = s.groups.some((g) => s.raw[g].includes("A"));
  const dLabel = hourLabel(s.shiftTypes.D.start, s.shiftTypes.D.hours);
  const nLabel = hourLabel(s.shiftTypes.N.start, s.shiftTypes.N.hours);
  const aLabel = hourLabel(s.shiftTypes.A.start, s.shiftTypes.A.span ?? s.shiftTypes.A.hours);

  const years = new Set<number>();
  for (let d = first; d <= last; d++) years.add(+isoOf(d).slice(0, 4));
  const hol = new Map<number, string[]>();
  for (const y of years) {
    for (const h of [...legalHolidays(y), ...eveHolidays(y)]) {
      const l = hol.get(h.day) ?? [];
      l.push(`${h.name.replace(/ \(.*\)$/, "")} (${SHORT[(h.day + 3) % 7]})`);
      hol.set(h.day, l);
    }
  }
  const handoverAt = new Map(s.meta.handovers.map((h) => [dayNum(h.date), h]));

  const aoa: (string | null)[][] = [["HORARIO DEL PERSONAL DE OPERACIÓN"], [], [null, ...HEADERS, "Notas"]];
  const letterAt = (code: "D" | "N" | "A", day: number) => s.groups.filter((g) => s.raw[g][day - s.startDay] === code).join("") || null;
  for (let m = first; m + 6 <= last; m += 7) {
    aoa.push([null, ...Array.from({ length: 7 }, (_, i) => fmtEs(m + i)), null]);
    const notes: string[] = [];
    for (let i = 0; i < 7; i++) for (const n of hol.get(m + i) ?? []) notes.push(n);
    for (let i = 0; i < 7; i++) {
      const h = handoverAt.get(m + i);
      if (!h) continue;
      const when = i === 0 ? "" : ` (${SHORT[i]} ${fmtEs(m + i)})`;
      notes.push(
        h.mondaySkipped
          ? `Cambio${when}: ${h.out} entra a administrativo al día siguiente (sale del ${nLabel}); ${h.in} regresa a rotación`
          : `Cambio${when}: ${h.out} entra a administrativo; ${h.in} regresa a rotación`,
      );
    }
    aoa.push([dLabel, ...Array.from({ length: 7 }, (_, i) => letterAt("D", m + i)), notes.join("; ") || null]);
    aoa.push([nLabel, ...Array.from({ length: 7 }, (_, i) => letterAt("N", m + i)), null]);
    if (hasAdmin) aoa.push([aLabel, ...Array.from({ length: 7 }, (_, i) => letterAt("A", m + i)), null]);
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws["!cols"] = [{ wch: 8 }, ...Array(7).fill({ wch: 11 }), { wch: 70 }];
  return ws;
}

/** Proposal → .xlsx bytes in their layout. */
export function exportProposalXlsx(p: Proposal, from: string, to: string) {
  const s = generateSchedule(p, to);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, scheduleToSheet(s, from, to), p.name.slice(0, 31).replace(/[\\/?*[\]:]/g, " "));
  return new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer);
}
