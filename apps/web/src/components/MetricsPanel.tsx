import { useMemo, useState } from "react";
import { weekendFreeWeeks, type WeekendFreeWeek } from "@rotation/engine";
import type { Analysis } from "../analysis";
import { avgOf, outOfWeeksEs, pct } from "../format";

export const freeDisplay = (hours: number, weeks = 1) => `${Number(hours.toFixed(1))} / ${48 * weeks} h (${pct(hours / (48 * weeks))})`;

/** Weekend free-time numbers shared by the comparison summary and the weekend card. */
export function weekendSummary(a: Analysis, weeks: WeekendFreeWeek[]) {
  const avgHours = (key: "satSunHours" | "friSatHours") => avgOf(weeks.map((w) => w[key] / 48));
  const avgAttend = (key: "satSunAttendance" | "friSatAttendance") => avgOf(weeks.map((w) => w[key]));
  const perCycle = (key: "satSunHours" | "friSatHours") => {
    const cycles = a.metrics.cycles;
    if (!cycles) return null;
    const values = cycles.cycles.flatMap((c) =>
      a.schedule.groups.map((g) => weeks.filter((w) => w.group === g && w.monday >= c.from && w.monday <= c.to).reduce((sum, w) => sum + w[key], 0)),
    );
    const avg = avgOf(values);
    return avg === null ? null : freeDisplay(avg, cycles.weeks);
  };
  return {
    satSun: avgHours("satSunHours"),
    friSat: avgHours("friSatHours"),
    satSunAttend: avgAttend("satSunAttendance"),
    friSatAttend: avgAttend("friSatAttendance"),
    satSunCycle: perCycle("satSunHours"),
    friSatCycle: perCycle("friSatHours"),
  };
}

const span = (start: string | null, end: string | null) => (start ? `${start} → ${end}` : "");

export function GroupTable({ a }: { a: Analysis }) {
  const complete = a.metrics.completeWeeks > 0;
  const dash = "—";
  return (
    <div className="scroll-x">
      <table className="t sticky-first">
        <thead>
          <tr>
            <th>Grupo</th><th title="Turnos de día">D</th><th title="Turnos de noche">N</th><th>Horas</th>
            <th>h/sem prom.</th><th>h/sem mín.</th><th>h/sem máx.</th><th title="Máximo de horas en cualquier ventana de 7 días seguidos">Máx. 7 días</th>
            <th>Libres/sem prom.</th><th>Libres/sem mín.</th>
            <th title="Semanas con dos días libres seguidos dentro de la misma semana lun–dom">Par libre</th>
            <th title="Semanas con sábado y domingo libres">Fin de semana libre</th>
            <th>Racha libre más larga (días)</th><th>Descansos 4+</th><th>Descansos 7+</th><th title="Semanas seguidas de 36 h o más">Racha densa (sem)</th>
            <th>Racha de trabajo más larga (días)</th><th>Semanas sin día libre en fin de semana</th>
            <th>Feriados (noches)</th><th>Noches 24/31</th><th>Años 24+31</th><th>Racha en un feriado</th><th>Semanas sin día libre</th>
          </tr>
        </thead>
        <tbody>
          {a.metrics.groups.map((g) => (
            <tr key={g.group}>
              <th>{g.group}</th>
              <td className="n">{g.D}</td><td className="n">{g.N}</td>
              <td className="n">{Math.round(g.hours)}</td>
              <td className="n">{complete ? g.weeklyHours.avg.toFixed(1) : dash}</td>
              <td className="n">{complete ? g.weeklyHours.min : dash}</td>
              <td className="n">{complete ? g.weeklyHours.max : dash}</td>
              <td className="n">{g.rolling7Max}</td>
              <td className="n">{complete ? g.freePerWeek.avg.toFixed(2) : dash}</td>
              <td className="n">{complete ? g.freePerWeek.min : dash}</td>
              <td className="n" title={complete ? `${Math.round(g.consecutivePairShare * a.metrics.completeWeeks)} de ${a.metrics.completeWeeks} semanas (${pct(g.consecutivePairShare)})` : ""}>{complete ? outOfWeeksEs(g.consecutivePairShare) : dash}</td>
              <td className="n" title={complete ? `${Math.round(g.weekendOffShare * a.metrics.completeWeeks)} de ${a.metrics.completeWeeks} semanas (${pct(g.weekendOffShare)})` : ""}>{complete ? outOfWeeksEs(g.weekendOffShare) : dash}</td>
              <td className="n">{g.longestL}</td><td className="n">{g.breaks4}</td><td className="n">{g.breaks7}</td>
              <td className="n" title={g.longestDense.start ? `desde ${g.longestDense.start}` : ""}>{g.longestDense.weeks}</td>
              <td className="n" title={span(g.longestWork.start, g.longestWork.end)}>{g.longestWork.days}</td>
              <td className="n" title={span(g.longestNoWeekendFree.start, g.longestNoWeekendFree.end)}>{g.longestNoWeekendFree.weeks}</td>
              <td className="n">{g.holidayShifts} ({g.holidayNights})</td>
              <td className="n">{g.eveNights}</td><td className="n">{g.both2431Years}</td>
              <td className="n">{g.longestHolidayStreak ? `${g.longestHolidayStreak.len} (${g.longestHolidayStreak.holiday})` : dash}</td>
              <td className="n">{g.weeksNoL}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function WeekendTime({ a }: { a: Analysis }) {
  const [eventHours, setEventHours] = useState(4);
  const weeks = useMemo(() => weekendFreeWeeks(a.schedule, a.metrics.window, eventHours), [a.schedule, a.metrics.window, eventHours]);
  const [selected, setSelected] = useState(a.schedule.groups[0]);
  const [page, setPage] = useState(0);
  const [cycleIndex, setCycleIndex] = useState(0);
  const group = a.schedule.groups.includes(selected) ? selected : a.schedule.groups[0];
  const rows = weeks.filter((w) => w.group === group);
  const PAGE = 20;
  const lastPage = Math.max(0, Math.ceil(rows.length / PAGE) - 1);
  const currentPage = Math.min(page, lastPage);
  const cycles = a.metrics.cycles;
  const ci = cycles ? Math.min(cycleIndex, cycles.cycles.length - 1) : 0;
  const cycle = cycles?.cycles[ci];
  return (
    <div className="card">
      <h3>Probabilidad de asistir a un evento en fin de semana</h3>
      <p>¿Qué tan probable es que un grupo esté libre durante todo el evento, si no controla la hora de inicio?</p>
      <label>Duración del evento <select value={eventHours} onChange={(e) => setEventHours(+e.target.value)}>{[1, 2, 4, 6, 8, 12, 24].map((h) => <option key={h} value={h}>{h} {h === 1 ? "hora" : "horas"}</option>)}</select></label>
      <p className="muted">Estimación: toda hora de inicio que permita terminar el evento dentro de los dos días elegidos es igual de probable. Asistir significa que todo el evento evita los turnos programados; no se incluyen traslados, sueño ni compromisos personales. El resumen comparativo usa un evento de 4 horas. Los porcentajes por ciclo promedian las horas de inicio posibles de todas sus semanas.</p>
      <p className="muted">Cada par va de medianoche a medianoche de los dos días nombrados: 48 horas equivalen al 100% libre. El tiempo de turno se descuenta por su duración de reloj, incluidas las colas nocturnas y el tiempo no pagado dentro del turno. Solo semanas completas de lunes a domingo; la parte de una noche de domingo después de medianoche queda fuera de sábado–domingo. El tiempo anterior al inicio del horario no se conoce.</p>
      <h3>Por ciclo de rotación</h3>
      {cycle && cycles ? (
        <>
          <p className="muted">Ciclo completo de {cycles.weeks} semanas, contado desde el inicio del horario. Totales por grupo, según el horario generado real, con relevos y excepciones incluidos.</p>
          <label>Ciclo <select value={ci} onChange={(e) => setCycleIndex(+e.target.value)}>{cycles.cycles.map((c, i) => <option key={c.from} value={i}>{c.from} a {c.to}</option>)}</select></label>
          <div className="scroll-x">
            <table className="t">
              <thead><tr><th>Grupo</th><th>Sábado–domingo libre</th><th>Asistencia sáb–dom</th><th>Viernes–sábado libre</th><th>Asistencia vie–sáb</th></tr></thead>
              <tbody>
                {a.schedule.groups.map((g) => {
                  const inCycle = weeks.filter((w) => w.group === g && w.monday >= cycle.from && w.monday <= cycle.to);
                  return (
                    <tr key={g}>
                      <th>{g}</th>
                      <td>{freeDisplay(inCycle.reduce((sum, w) => sum + w.satSunHours, 0), cycles.weeks)}</td>
                      <td>{pct(avgOf(inCycle.map((w) => w.satSunAttendance)))}</td>
                      <td>{freeDisplay(inCycle.reduce((sum, w) => sum + w.friSatHours, 0), cycles.weeks)}</td>
                      <td>{pct(avgOf(inCycle.map((w) => w.friSatAttendance)))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="muted">No hay ningún ciclo completo de longitud conocida en el intervalo elegido.</p>
      )}
      <h3>Por semana</h3>
      <div className="bar">
        <label>Grupo <select value={group} onChange={(e) => { setSelected(e.target.value); setPage(0); }}>{a.schedule.groups.map((g) => <option key={g}>{g}</option>)}</select></label>
        <button disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Anterior</button>
        <span>Página {currentPage + 1} de {lastPage + 1}</span>
        <button disabled={currentPage >= lastPage} onClick={() => setPage(currentPage + 1)}>Siguiente</button>
      </div>
      <div className="scroll-x">
        <table className="t">
          <thead><tr><th>Semana del</th><th>Sábado–domingo libre</th><th>Asistencia sáb–dom</th><th>Viernes–sábado libre</th><th>Asistencia vie–sáb</th></tr></thead>
          <tbody>
            {rows.slice(currentPage * PAGE, (currentPage + 1) * PAGE).map((w) => (
              <tr key={w.monday}><th>{w.monday}</th><td>{freeDisplay(w.satSunHours)}</td><td>{pct(w.satSunAttendance)}</td><td>{freeDisplay(w.friSatHours)}</td><td>{pct(w.friSatAttendance)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <p className="muted">No hay semanas completas en el intervalo elegido.</p>}
    </div>
  );
}
