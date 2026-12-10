import { useState } from "react";
import { dayNum, generateSchedule, isoOf, splitWeeks, weekMinutes, type DayCode, type Proposal, type Schedule } from "@rotation/engine";
import type { Analysis } from "../analysis";

interface SummaryRow { label: string; codes: DayCode[]; hours: number; free: number }

function row(s: Schedule, group: string, monday: number, label: string): SummaryRow {
  const codes = s.codes[group].slice(monday - s.startDay, monday - s.startDay + 7);
  return { label, codes, hours: weekMinutes(s, group, monday) / 60, free: codes.filter((c) => c === "L").length };
}

/** Generate a steady-state pattern without separate admin handovers or date-specific exceptions. */
function patternRows(p: Proposal): SummaryRow[] {
  const count = p.rows.length;
  const groups = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".slice(0, count);
  const start = "2027-01-04";
  const probe: Proposal = { id: "pattern-summary", name: "Pattern", groups, rows: p.rows, admin: { enabled: false }, startDate: start, shiftTypes: p.shiftTypes };
  const schedule = generateSchedule(probe, isoOf(dayNum(start) + count * 14 - 1));
  return p.rows.map((_, i) => row(schedule, groups[0], schedule.startDay + (count + i) * 7, `Semana ${i + 1}`));
}

export function PatternSummary({ a }: { a: Analysis }) {
  const [group, setGroup] = useState(a.schedule.groups[0]);
  const [page, setPage] = useState(0);
  const g = a.schedule.groups.includes(group) ? group : a.schedule.groups[0];
  const isPattern = !a.proposal.line && a.proposal.rows.length > 0;
  const weeks = splitWeeks({ from: Math.max(a.schedule.startDay, dayNum(a.from)), to: Math.min(a.schedule.endDay, dayNum(a.to)) }).complete;
  const pageSize = 20;
  const maxPage = Math.max(0, Math.ceil(weeks.length / pageSize) - 1);
  const currentPage = Math.min(page, maxPage);
  const rows = isPattern ? patternRows(a.proposal) : weeks.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map((m) => row(a.schedule, g, m, isoOf(m)));
  return <div className="card">
    <h2>{a.proposal.name} — {isPattern ? `${a.proposal.rows.length} grupos rotativos` : "horario semanal"}</h2>
    {isPattern ? <p className="muted">Filas de rotación en régimen estable, de lunes a domingo. Las horas incluyen noches que cruzan el límite entre semanas; los días libres se derivan de las horas trabajadas. No incluye cambios administrativos ni ajustes o excepciones por fecha; consulta el calendario para ver las asignaciones reales.</p> : <>
      <p className="muted">Semanas completas del período seleccionado según el horario generado. Un horario por fechas o una secuencia específica por grupo no puede reducirse a filas compartidas sin perder información.</p>
      <div className="bar"><label>Grupo <select value={g} onChange={(e) => { setGroup(e.target.value); setPage(0); }}>{a.schedule.groups.map((x) => <option key={x}>{x}</option>)}</select></label>
        <button disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Anterior</button><span>Página {currentPage + 1} de {maxPage + 1}</span><button disabled={currentPage >= maxPage} onClick={() => setPage(currentPage + 1)}>Siguiente</button></div>
    </>}
    <div className="scroll-x"><table className="pattern-summary"><thead><tr><th>Semana</th>{["LUN", "MAR", "MIÉ", "JUE", "VIE", "SÁB", "DOM"].map((d) => <th key={d}>{d}</th>)}<th>Horas</th><th>Libres</th></tr></thead><tbody>
      {rows.map((r) => <tr key={r.label}><th scope="row">{r.label}</th>{r.codes.map((c, i) => <td key={i} className={`c-${c}`}>{c}</td>)}<td className="n">{Number(r.hours.toFixed(2))}</td><td className="n">{r.free}</td></tr>)}
    </tbody></table></div>
    {!rows.length && <p className="muted">No hay semanas completas en el período seleccionado.</p>}
    <p className="muted">D = día · N = noche · A = administrativo · O = salida de noche (no libre) · L = día completamente libre</p>
  </div>;
}
