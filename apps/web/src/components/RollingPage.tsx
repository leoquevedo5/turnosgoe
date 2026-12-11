import { useMemo, useState, type PointerEvent } from "react";
import { dayNum, fmtEs, isoOf, rollingFreeDays, withoutAdministrativeWork } from "@rotation/engine";
import type { Analysis } from "../analysis";
import { plural } from "../format";

const DAYS = 28;
const NUMBER = new Intl.NumberFormat("es-SV", { maximumFractionDigits: 1 });
const SHARE = new Intl.NumberFormat("es-SV", { style: "percent", maximumFractionDigits: 1 });
const PLOT = { width: 720, height: 242, left: 36, right: 18, top: 12, bottom: 31 };

function FreeDaysPlot({ from, counts, min, max }: { from: number; counts: number[]; min: number; max: number }) {
  const [selected, setSelected] = useState(0);
  const last = counts.length - 1;
  const start = from + selected;
  const lower = Math.max(0, min - 1);
  const upper = Math.min(DAYS, max + 1);
  const { width, height, left, right, top, bottom } = PLOT;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const x = (i: number) => left + (last ? i / last : 0.5) * plotWidth;
  const y = (n: number) => top + ((upper - n) / (upper - lower)) * plotHeight;
  const ticksX = [...new Set([0, Math.floor(last / 2), last])];
  const ticksY = [...new Set(Array.from({ length: 5 }, (_, i) => Math.round(lower + i * (upper - lower) / 4)))];
  const points = useMemo(() => counts.map((n, i) => {
    const plotX = left + (last ? i / last : 0.5) * plotWidth;
    const plotY = top + ((upper - n) / (upper - lower)) * plotHeight;
    return `${plotX.toFixed(2)},${plotY.toFixed(2)}`;
  }).join(" "), [counts, last, left, lower, plotHeight, plotWidth, top, upper]);

  function selectPoint(event: PointerEvent<SVGRectElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    if (!bounds.width) return;
    const position = (event.clientX - bounds.left) / bounds.width;
    setSelected(Math.max(0, Math.min(last, Math.round(position * last))));
  }

  return (
    <section className="card rolling-plot" aria-label="Días libres a lo largo del tiempo">
      <h3>Días libres en cada ventana de 4 semanas</h3>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Gráfico de días libres según la fecha de inicio de la ventana">
        {ticksY.map((n) => (
          <g key={n}>
            <line x1={left} x2={width - right} y1={y(n)} y2={y(n)} className="rolling-gridline" />
            <text x={left - 7} y={y(n)} dy="0.32em" textAnchor="end">{n}</text>
          </g>
        ))}
        {ticksX.map((i) => (
          <text key={i} x={x(i)} y={height - 7} textAnchor={!last || (i !== 0 && i !== last) ? "middle" : i === 0 ? "start" : "end"}>{fmtEs(from + i)}</text>
        ))}
        <polyline points={points} className="rolling-series" />
        <line x1={x(selected)} x2={x(selected)} y1={top} y2={height - bottom} className="rolling-marker" />
        <circle cx={x(selected)} cy={y(counts[selected])} r={4} className="rolling-point" />
        <rect x={left} y={top} width={plotWidth} height={plotHeight} fill="transparent"
          onPointerMove={(event) => { if (event.pointerType === "mouse") selectPoint(event); }}
          onPointerDown={selectPoint}
        />
      </svg>
      <div className="rolling-window">
        <label>Inicio de la ventana <input type="date" min={isoOf(from)} max={isoOf(from + last)} value={isoOf(start)}
          onChange={(event) => {
            if (!event.target.value) return;
            const index = dayNum(event.target.value) - from;
            if (index >= 0 && index <= last) setSelected(index);
          }}
        /></label>
        <output><strong>{plural(counts[selected], "día libre", "días libres")}</strong> · del {fmtEs(start)} al {fmtEs(start + DAYS - 1)}</output>
      </div>
    </section>
  );
}

export function RollingPage({ a }: { a: Analysis }) {
  const schedule = useMemo(() => withoutAdministrativeWork(a.schedule), [a.schedule]);
  const [selectedGroup, setSelectedGroup] = useState(schedule.groups[0]);
  const group = schedule.groups.includes(selectedGroup) ? selectedGroup : schedule.groups[0];
  const { from, counts, frequencies } = useMemo(
    () => rollingFreeDays(schedule, group, a.metrics.window, DAYS),
    [schedule, a.metrics.window, group],
  );
  const n = counts.length;
  const bins = frequencies.flatMap((count, days) => count ? [{ days, count }] : []);

  return (
    <>
      <section className="card">
        <div className="rolling-head">
          <h2>Distribuciones móviles</h2>
          <label>Grupo <select value={group} onChange={(e) => setSelectedGroup(e.target.value)}>
            {schedule.groups.map((g) => <option key={g} value={g}>{g}</option>)}
          </select></label>
        </div>
        <p className="muted">Cada ventana abarca 28 días y avanza un día. Se cuentan los días libres de turnos de día o de noche. Un día solo administrativo cuenta como libre de rotación, salvo si incluye la salida de una noche. Se muestran ventanas completas dentro del intervalo.</p>
        {n > 0 ? (
          <div className="kpi rolling-kpis">
            <div><b>{bins[0].days}</b>Mínimo de días libres</div>
            <div><b>{NUMBER.format(bins.reduce((sum, bin) => sum + bin.days * bin.count, 0) / n)}</b>Promedio de días libres</div>
            <div><b>{bins[bins.length - 1].days}</b>Máximo de días libres</div>
            <div><b>{NUMBER.format(n)}</b>Ventanas completas</div>
          </div>
        ) : <p role="status">El intervalo debe incluir al menos 28 días para mostrar una ventana completa.</p>}
      </section>
      {n > 0 && (
        <div className="rolling-charts">
          <FreeDaysPlot key={`${group}|${from}|${n}`} from={from} counts={counts} min={bins[0].days} max={bins[bins.length - 1].days} />
          <section className="card rolling-distribution">
            <h3>Frecuencia por número de días libres</h3>
            <table className="rolling-frequencies">
              <thead><tr><th scope="col">Días libres</th><th scope="col">Ventanas</th><th scope="col">Porcentaje</th></tr></thead>
              <tbody>
                {bins.map(({ days, count }) => (
                  <tr key={days}>
                    <th scope="row">{days}</th>
                    <td>{NUMBER.format(count)}</td>
                    <td>
                      <div className="rolling-frequency">
                        <span className="rolling-track" aria-hidden="true"><span style={{ width: `${100 * count / n}%` }} /></span>
                        <span>{SHARE.format(count / n)}</span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      )}
    </>
  );
}
