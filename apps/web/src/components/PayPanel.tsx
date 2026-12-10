import { useMemo, useState } from "react";
import { LegalBasis } from "./LegalBasis";
import {
  DEFAULT_BENEFITS,
  DEFAULT_PAY,
  benefitsOffset,
  dayNum,
  payApproaches,
  payBreakdown,
  payMonthly,
  type PayPartId,
  type BenefitsParams,
  type PayParams,
} from "@rotation/engine";
import type { Analysis } from "../analysis";
import { GroupChip, groupColor } from "./GroupChip";

const pc = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
const MONTHS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const monthLabel = (k: string) => `${MONTHS[+k.slice(5) - 1]} ${k.slice(0, 4)}`;

/** Pay components: categorical slots 1–4, in order, always named in the legend. */
const PARTS = [
  { id: "night", name: "Recargo nocturno", color: "#257de0", hint: "Las horas ordinarias nocturnas llevan un recargo del 25 %." },
  { id: "otDay", name: "Horas extra diurnas", color: "#f47230", hint: "Las horas fuera de la jornada ordinaria se pagan al doble (+100 %)." },
  { id: "otNight", name: "Horas extra nocturnas ⚑", color: "#00b894", hint: "Las horas extra nocturnas se pagan al 225 % (100 % por horas extra y 25 % nocturno). El Código de Trabajo no precisa cómo se combinan; otra interpretación es 250 %." },
  { id: "holiday", name: "Festivo trabajado", color: "#f2a600", hint: "Cada hora trabajada en un festivo legal recibe un recargo adicional." },
] as const;

const APPROACH_TEXT: Record<string, { short: string; plain: string }> = {
  flat: { short: "Un adicional fijo para todos", plain: "El mismo porcentaje para cada grupo y mes, calculado con el promedio de todos los meses, incluidos los administrativos." },
  worked: { short: "Pagar lo realmente trabajado", plain: "El adicional sigue los turnos reales de cada mes: es variable, pero exacto." },
  rotation: { short: "Fijo en rotación, sin adicional en administración", plain: "Un porcentaje fijo en meses de rotación; los festivos se pagan cuando se trabajan." },
  hybrid: { short: "Fijo por horas extra y noche, más festivos", plain: "Un porcentaje fijo por horas extra y trabajo nocturno; los festivos se pagan por separado." },
  compliant: { short: "Fijo según el mes de mayor carga", plain: "Un porcentaje fijo suficiente para cubrir el cálculo del mes más exigente." },
};

function Num(props: { label: string; value: number; step?: number; onChange: (v: number) => void }) {
  return (
    <label className="field">
      <span>{props.label}</span>
      <input type="number" step={props.step ?? 1} value={props.value} onChange={(e) => props.onChange(+e.target.value)} />
    </label>
  );
}

export function PayPanel({ a }: { a: Analysis }) {
  const [pay, setPay] = useState<PayParams>(DEFAULT_PAY);
  const [ben, setBen] = useState<BenefitsParams>(DEFAULT_BENEFITS);
  const groups = a.metrics.groups.map((g) => g.group);
  const [sel, setSel] = useState<string>(groups[0]);
  const [hover, setHover] = useState<string | null>(null);
  const set = (patch: Partial<PayParams>) => setPay({ ...pay, ...patch });
  const group = groups.includes(sel) ? sel : groups[0];

  const monthly = useMemo(() => payMonthly(a.schedule, pay, dayNum(a.from), dayNum(a.to)), [a.schedule, pay, a.from, a.to]);
  const res = useMemo(() => (monthly.months.length ? payApproaches(monthly) : null), [monthly]);
  // illustrative dollar values for a 30-day month; the monthly % uses each month's real number of days (Art. 142 A) 2))
  const hourly = pay.salary / 30 / 8;
  const nightHourly = pay.hourDivisor === "eight" ? hourly : pay.salary / 30 / pay.ordinaryNightHours;
  const otNightFlag = (
    <div className="pay-flag" role="note">
      <span aria-hidden="true">⚑</span>
      <span>
        <b>Las horas extra nocturnas se pagan al {Math.round(pay.otNightMultiplier * 100)}%</b>{Math.abs(pay.otNightMultiplier - 2.25) < 1e-9 ? " (100% por horas extra + 25% nocturno)" : ""}.
        Esta es nuestra interpretación: el Código de Trabajo establece ambos recargos (arts. 168 y 169), pero no cómo se combinan; otra interpretación común es 250%. Confírmalo con un abogado laboralista.
      </span>
    </div>
  );
  const usd = (frac: number) => `$${Math.round(frac * pay.salary).toLocaleString("es-SV")}`;

  // Per-month view: every group-month's extra pay as a share of that month's salary, split by cause.
  type Parts = Record<PayPartId, number>;
  const monthBars = useMemo(() => {
    const all: { k: string; g: string; parts: Parts; admin: boolean; base: number }[] = [];
    for (const g of Object.keys(monthly.cells)) {
      for (const k of monthly.months) {
        const c = monthly.cells[g][k];
        const base = c.days * 8;
        all.push({ k, g, admin: monthly.adminMonth[g][k], base, parts: { night: c.night / base, otDay: c.otDay / base, otNight: c.otNight / base, holiday: c.holiday / base } });
      }
    }
    const total = (r: { parts: Parts }) => r.parts.night + r.parts.otDay + r.parts.otNight + r.parts.holiday;
    const avgOf = (rows: typeof all): Parts => {
      const sumBase = rows.reduce((x, r) => x + r.base, 0) || 1;
      const out: Parts = { night: 0, otDay: 0, otNight: 0, holiday: 0 };
      for (const r of rows) for (const id of Object.keys(out) as PayPartId[]) out[id] += r.parts[id] * r.base;
      for (const id of Object.keys(out) as PayPartId[]) out[id] /= sumBase;
      return out;
    };
    const rot = all.filter((r) => !r.admin);
    const out: { label: string; note: string; parts: Parts }[] = [];
    if (all.length) out.push({ label: "Mes promedio, todos los grupos", note: `${all.length} grupos-mes, incluidos meses administrativos`, parts: avgOf(all) });
    if (rot.length && rot.length !== all.length) out.push({ label: "Mes promedio de rotación", note: `${rot.length} grupos-mes en rotación`, parts: avgOf(rot) });
    if (rot.length) {
      const hi = rot.reduce((m, r) => (total(r) > total(m) ? r : m));
      const lo = rot.reduce((m, r) => (total(r) < total(m) ? r : m));
      out.push({ label: "Mes de mayor carga", note: `${monthLabel(hi.k)}, grupo ${hi.g}`, parts: hi.parts });
      if (total(lo) < total(hi) - 1e-9) out.push({ label: "Mes de rotación más liviano", note: `${monthLabel(lo.k)}, grupo ${lo.g}`, parts: lo.parts });
    }
    if (all.some((r) => r.admin)) out.push({ label: "Mes administrativo", note: "sin horas extra ni recargo nocturno", parts: { night: 0, otDay: 0, otNight: 0, holiday: 0 } });
    return out;
  }, [monthly]);
  const maxMonthBar = Math.max(0.01, ...monthBars.map((r) => r.parts.night + r.parts.otDay + r.parts.otNight + r.parts.holiday));

  if (!res) {
    return (
      <div>
        <div className="hero warn"><div className="hero-icon">!</div><div><div className="hero-title">No hay ningún mes completo en el intervalo</div><div className="hero-sub">Amplía el intervalo (por ejemplo, a un año) para ver el pago mensual.</div></div></div>
      </div>
    );
  }

  const flat = res.approaches[0];
  const bd = payBreakdown(monthly);
  const worked = res.approaches[1];
  const off = benefitsOffset(flat.avg, ben);
  const gap = flat.avg - ben.currentFlat;
  const level = gap > 0.005 ? "warn" : "pass";

  // ---- monthly chart for the selected group ----
  const rows = monthly.months.map((k) => {
    const c = monthly.cells[group][k];
    const base = c.days * 8;
    const parts = { night: c.night / base, otDay: c.otDay / base, otNight: c.otNight / base, holiday: c.holiday / base };
    return { k, reg: c.regular / base, hol: c.holiday / base, parts, admin: monthly.adminMonth[group][k] };
  });
  const maxM = Math.max(0.05, ...rows.map((r) => r.reg + r.hol));
  const axisMax = Math.ceil(maxM * 20) / 20;
  const BW = 8;
  const H = 150;
  const W = rows.length * BW + 40;
  const adminMonths = rows.filter((r) => r.admin).length;
  const hr = hover ? rows.find((r) => r.k === hover) : null;
  const peak = rows.reduce((m, r) => (r.reg + r.hol > m.reg + m.hol ? r : m), rows[0]);

  // ---- approaches axis ----
  const apMax = Math.max(...res.approaches.map((x) => x.max), 0.01);

  const wf = [
    { label: "Pago adicional generado por el horario (promedio fijo)", v: flat.avg, color: "#257de0" },
    { label: "Prestaciones pagadas por encima del mínimo legal", v: off.offsetPct, color: "#00b894" },
    { label: "Pendiente de pago como adicional fijo", v: Math.max(0, off.netFlatPct), color: "#f47230" },
    { label: "Adicional fijo pagado actualmente", v: ben.currentFlat, color: "#8a8a8a" },
  ];
  const wfMax = Math.max(flat.avg, ben.currentFlat, 0.01);

  return (
    <div>
      <div className={`hero ${level}`}>
        <div className="hero-icon">$</div>
        <div>
          <div className="hero-kicker">Pago · {monthly.months.length} meses completos · salario ${pay.salary}/mes</div>
          <div className="hero-title">
            El pago adicional promedio de la rotación es +{pc(flat.avg)} del salario, aproximadamente {usd(flat.avg)} al mes
          </div>
          <div className="hero-sub">
            Si se paga exactamente lo trabajado, varía entre <b>{usd(worked.min)}</b> ({worked.min < 0.005 ? "meses administrativos" : "mes de menor carga"}) y <b>{usd(worked.max)}</b> (mes de mayor carga).{" "}
            {Math.abs(gap) <= 0.005
              ? `Coincide con el adicional fijo actual de ${pc(ben.currentFlat, 0)}.`
              : gap > 0
                ? `Un fijo de ${pc(ben.currentFlat, 0)} (${usd(ben.currentFlat)}) queda corto por aproximadamente ${pc(gap)} (${usd(gap)}) al mes.`
                : `Un fijo de ${pc(ben.currentFlat, 0)} (${usd(ben.currentFlat)}) supera el monto generado por aproximadamente ${pc(-gap)} (${usd(-gap)}) al mes.`}{" "}
            <span className="muted">No constituye asesoría legal.</span>
          </div>
          <div className="hero-break">
            <div className="stack" role="img" aria-label="Pago adicional mensual por causa">
              {PARTS.map((x) => (bd[x.id] > 0 ? <div key={x.id} title={`${x.name}: ${pc(bd[x.id])} del salario mensual (${usd(bd[x.id])})`} style={{ flex: bd[x.id], background: x.color }} /> : null))}
            </div>
            <div className="break-legend">
              {PARTS.map((x) => (
                <div key={x.id} title={x.hint}>
                  <span className="sw" style={{ background: x.color }} />
                  <span className="bl-name">{x.name}</span>
                  <b>{pc(bd[x.id])}</b>
                  <span className="muted">{usd(bd[x.id])}</span>
                </div>
              ))}
              <div className="bl-total"><span className="bl-name">Total mensual</span><b>{pc(bd.total)}</b><span className="muted">{usd(bd.total)}</span></div>
            </div>
            <div className="muted" style={{ fontSize: 12 }}>Promedio de todos los grupos y meses, como proporción del salario mensual.</div>
            {otNightFlag}
          </div>
        </div>
      </div>

      <div className="card">
        <h2>¿Por qué hay pago adicional?</h2>
        <div className="explain">
          El salario cubre una jornada ordinaria: <b>{pay.ordinaryDayHours} h diurnas</b> o <b>{pay.ordinaryNightHours} h nocturnas</b>. Un turno de 12 horas supera esa jornada: las horas adicionales son extra y las horas nocturnas llevan recargo.
          {pay.hourDivisor === "eight"
            ? <>Cada hora base vale <b>${hourly.toFixed(2)}</b> (salario ÷ 30 días ÷ 8).</>
            : <>La hora base es el salario diario dividido entre las horas de la jornada: <b>${hourly.toFixed(2)}</b> en jornada diurna (÷ {pay.ordinaryDayHours}) y <b>${nightHourly.toFixed(2)}</b> en jornada nocturna (÷ {pay.ordinaryNightHours}), en un mes de 30 días. Cada recargo nocturno se calcula sobre la hora base nocturna.</>}{" "}
          Cada barra muestra el pago adicional de un mes como proporción del salario mensual, desglosado por causa.
        </div>
        <div className="legend">
          {PARTS.map((x) => <span key={x.id} title={x.hint}><span className="sw" style={{ background: x.color }} />{x.name}</span>)}
        </div>
        {monthBars.map((r) => {
          const tot = r.parts.night + r.parts.otDay + r.parts.otNight + r.parts.holiday;
          return (
            <div className="shiftrow" key={r.label}>
              <span>{r.label}<span className="muted"> · {r.note}</span></span>
              <div>
                <div className="stack" style={{ width: `${(tot / maxMonthBar) * 100}%`, minWidth: 4 }}>
                  {PARTS.map((x) => (r.parts[x.id] > 0 ? <div key={x.id} title={`${x.name}: ${pc(r.parts[x.id])} del salario mensual (${usd(r.parts[x.id])})`} style={{ flex: r.parts[x.id], background: x.color }} /> : null))}
                </div>
                <div className="parts-line">
                  {PARTS.filter((x) => r.parts[x.id] > 0).map((x) => (
                    <span key={x.id}><span className="sw" style={{ background: x.color }} />{x.name.replace(", ", " ").toLowerCase()} <b>{pc(r.parts[x.id])}</b></span>
                  ))}
                </div>
              </div>
              <span><b>{pc(tot)}</b> <span className="muted">del salario mensual · {usd(tot)}</span></span>
            </div>
          );
        })}
        <p className="muted">Los valores son por mes natural, como proporción del salario mensual (${pay.salary}). Cada mes suma todos los turnos del grupo.</p>
      </div>

      <div className="card">
        <h2>Cinco formas de pagarlo</h2>
        <p className="muted" style={{ marginTop: 0 }}>Cada barra va del mes más bajo al más alto de cualquier grupo; la marca negra es el promedio. Los montos mensuales corresponden a un salario de ${pay.salary}.</p>
        <div className="big-grid">
          {res.approaches.map((x) => {
            const t = APPROACH_TEXT[x.id];
            return (
              <div className={`acard${x.id === "flat" ? " main" : ""}`} key={x.id} title={t.short}>
                <h4>{x.name.split(".")[0]}. {t.short}</h4>
                <div className="why">{t.plain}</div>
                <div className="num">{usd(x.avg)} <small>al mes · {pc(x.avg)}</small></div>
                <div className="track" role="img" aria-label={`${t.short}: de ${usd(x.min)} a ${usd(x.max)}, promedio ${usd(x.avg)}`}>
                  <div className="span" style={{ left: `${(x.min / apMax) * 100}%`, width: `${Math.max(1, ((x.max - x.min) / apMax) * 100)}%` }} />
                  <div className="avg" style={{ left: `calc(${(x.avg / apMax) * 100}% - 1px)` }} />
                </div>
                <div className="rangelab"><span>mínimo {usd(x.min)}</span><span>máximo {usd(x.max)}</span></div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="card">
        <h2>Mes a mes</h2>
        <div className="gsel" style={{ marginBottom: 6 }}>
          <span className="muted">Grupo:</span>
          {groups.map((g) => (
            <button key={g} className={g === group ? "" : "off"} onClick={() => setSel(g)} title={`Mostrar grupo ${g}`}><GroupChip groups={groups} g={g} /></button>
          ))}
        </div>
        <div className="legend">
          {PARTS.map((x) => <span key={x.id} title={x.hint}><span className="sw" style={{ background: x.color }} />{x.name}</span>)}
          <span className="muted">· meses administrativos sin adicional (espacios vacíos)</span>
        </div>
        <div className="readout">
          {hr
            ? <><b>{monthLabel(hr.k)}</b> · grupo {group}: <b>{pc(hr.reg + hr.hol)}</b> ({usd(hr.reg + hr.hol)}){hr.admin ? " — mes administrativo" : ""} · {PARTS.map((x) => `${x.name.toLowerCase()} ${pc(hr.parts[x.id])}`).join(" · ")}</>
            : <span className="muted">{adminMonths ? `${adminMonths} de ${rows.length} meses administrativos. ` : ""}Mes de mayor carga para {group}: <b>{monthLabel(peak.k)}</b>, {pc(peak.reg + peak.hol)} ({usd(peak.reg + peak.hol)}). Consulta la tabla para ver los detalles.</span>}
        </div>
        <div className="scroll-x">
          <svg className="mchart" width={W} height={H + 44} viewBox={`0 -10 ${W} ${H + 44}`} role="img" aria-label={`Pago adicional mensual del grupo ${group}`}>
            {[0, 0.25, 0.5, 0.75, 1].map((f) => {
              const y = H - f * H;
              return (
                <g key={f}>
                  <line x1={34} x2={W} y1={y} y2={y} stroke={f === 0 ? "#c2c2c2" : "#e7e7e7"} />
                  <text x={30} y={y + 3} textAnchor="end">{pc(axisMax * f, 0)}</text>
                </g>
              );
            })}
            {rows.map((r, i) => {
              const x = 38 + i * BW;
              let y = H;
              const segs = PARTS.map((pt) => {
                const h = (r.parts[pt.id] / axisMax) * H;
                y -= h;
                return { pt, y, h };
              }).filter((q) => q.h > 0);
              return (
                <g key={r.k} onMouseEnter={() => setHover(r.k)} onMouseLeave={() => setHover(null)} className="hoverbar">
                  <rect x={x - 1} y={0} width={BW} height={H} fill="transparent"><title>{`${monthLabel(r.k)}: ${pc(r.reg + r.hol)}`}</title></rect>
                  {segs.map((q, k) => (
                    <rect key={q.pt.id} x={x} y={q.y} width={BW - 2} height={Math.max(0.5, q.h - (k === 0 ? 0 : 1))} rx={k === segs.length - 1 ? 2 : 0} fill={q.pt.color} />
                  ))}
                  {r.k.endsWith("-01") && <text x={x} y={H + 14}>{r.k.slice(0, 4)}</text>}
                </g>
              );
            })}
          </svg>
        </div>
        <details>
          <summary>Ver tabla</summary>
          <div style={{ maxHeight: 260, overflow: "auto" }}>
            <table className="t" style={{ width: "auto" }}>
              <thead><tr><th>Mes</th>{PARTS.map((x) => <th key={x.id}>{x.name}</th>)}<th>Total</th><th>Administración</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.k}><th>{monthLabel(r.k)}</th>{PARTS.map((x) => <td className="n" key={x.id}>{pc(r.parts[x.id])}</td>)}<td className="n"><b>{pc(r.reg + r.hol)}</b> <span className="muted">{usd(r.reg + r.hol)}</span></td><td>{r.admin ? "sí" : ""}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </div>

      <div className="card">
        <h2>¿Pueden compensarlo las prestaciones actuales?</h2>
        <div className="explain">
          El aguinaldo, el bono de junio y las vacaciones adicionales se pagan por encima del mínimo legal. Si pueden contar como parte del pago adicional, reducirían el monto pendiente cada mes:
          <b> {off.daysAbove.toFixed(1)} días por encima del mínimo</b> equivalen al <b>{pc(off.offsetPct)}</b> del salario mensual.
        </div>
        <div className="wf">
          {wf.map((w) => (
            <div className="row" key={w.label}>
              <span>{w.label}</span>
              <div className="bar2" style={{ width: `${(w.v / wfMax) * 100}%`, minWidth: 3, background: w.color }} />
              <span><b>{pc(w.v)}</b> <span className="muted">{usd(w.v)}</span></span>
            </div>
          ))}
        </div>
        <p style={{ margin: "8px 0 4px" }}>
          El adicional fijo actual es{" "}
          <input type="number" style={{ width: 56 }} step={1} value={Math.round(ben.currentFlat * 100)} onChange={(e) => setBen({ ...ben, currentFlat: +e.target.value / 100 })} />%.{" "}
          <b className={off.gapVsCurrent > 0.0005 ? "err" : "ok"}>
            {off.gapVsCurrent > 0.0005
              ? `Incluso considerando las prestaciones, faltaría ${pc(off.gapVsCurrent)} (${usd(off.gapVsCurrent)}) al mes.`
              : `Considerando las prestaciones, el ${pc(ben.currentFlat, 0)} actual es suficiente (sobraría ${pc(-off.gapVsCurrent)}).`}
          </b>
        </p>
        <details>
          <summary>Editar los días de prestaciones</summary>
          <table className="t" style={{ width: "auto" }}>
            <thead><tr><th>Prestación</th><th>Días pagados</th><th>Mínimo legal</th></tr></thead>
            <tbody>
              {ben.items.map((it, i) => (
                <tr key={it.name}>
                  <th>{it.name}</th>
                  <td><input type="number" value={it.paid} step={0.5} onChange={(e) => setBen({ ...ben, items: ben.items.map((x, j) => (j === i ? { ...x, paid: +e.target.value } : x)) })} /></td>
                  <td><input type="number" value={it.legalMin} step={0.5} onChange={(e) => setBen({ ...ben, items: ben.items.map((x, j) => (j === i ? { ...x, legalMin: +e.target.value } : x)) })} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </div>

      <details className="card">
        <summary>Supuestos y parámetros legales (editables)</summary>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(300px,1fr))", gap: "0 24px", marginTop: 8 }}>
          <Num label="Salario mensual (USD)" value={pay.salary} step={50} onChange={(v) => set({ salary: v })} />
          <Num label="Recargo nocturno" value={pay.nightSurcharge} step={0.05} onChange={(v) => set({ nightSurcharge: v, otNightMultiplier: 1 + pay.otSurcharge + v })} />
          <Num label="Recargo por horas extra" value={pay.otSurcharge} step={0.05} onChange={(v) => set({ otSurcharge: v, otNightMultiplier: 1 + v + pay.nightSurcharge })} />
          <Num label="Multiplicador de horas extra nocturnas ⚑" value={pay.otNightMultiplier} step={0.25} onChange={(v) => set({ otNightMultiplier: v })} />
          <Num label="Recargo por festivo trabajado" value={pay.holidaySurcharge} step={0.5} onChange={(v) => set({ holidaySurcharge: v })} />
          <Num label="Jornada ordinaria diurna (h)" value={pay.ordinaryDayHours} onChange={(v) => set({ ordinaryDayHours: v })} />
          <Num label="Jornada ordinaria nocturna (h)" value={pay.ordinaryNightHours} onChange={(v) => set({ ordinaryNightHours: v })} />
        </div>
        <label className="field"><span>Interpretación</span>
          <select value={pay.separate8h ? "sep" : "one"} onChange={(e) => set({ separate8h: e.target.value === "sep" })}>
            <option value="one">Cobertura continua = una jornada</option>
            <option value="sep">Pago como turnos separados de 8 h (base)</option>
          </select>
        </label>
        <label className="field"><span>Hora base</span>
          <select value={pay.hourDivisor} onChange={(e) => set({ hourDivisor: e.target.value as PayParams["hourDivisor"] })}>
            <option value="jornada">Salario diario ÷ horas de jornada: 8 de día, 7 de noche (art. 142 B 2)</option>
            <option value="eight">Salario diario ÷ 8 para toda jornada (especificación)</option>
          </select>
        </label>
        <label className="field"><span>Festivos</span>
          <label><input type="checkbox" checked={!!pay.holidayOptions?.sanSalvador} onChange={(e) => set({ holidayOptions: { sanSalvador: e.target.checked } })} /> incluir 3 y 5 de agosto (San Salvador)</label>
        </label>
        <p className="muted">
          Hora base, mes de 30 días: jornada diurna {pay.salary} ÷ 30 ÷ 8 = ${hourly.toFixed(2)}
          {pay.hourDivisor === "jornada" && <>; jornada nocturna {pay.salary} ÷ 30 ÷ {pay.ordinaryNightHours} = ${nightHourly.toFixed(2)}</>}.
          Porcentaje adicional del grupo-mes = horas base adicionales ÷ (días del mes × 8), donde una hora de jornada nocturna cuenta como {pay.hourDivisor === "jornada" ? `8/${pay.ordinaryNightHours}` : "1"} hora base. El horario nocturno es {pay.nightStart}–{pay.nightEnd}.
        </p>
        <h3>Conviene saber</h3>
        <ul><li>El pago al 225 % de horas extra nocturnas es una interpretación; consulta si corresponde el 250 %.</li><li>El divisor de la hora base para grupos con jornadas rotativas debe confirmarse con un abogado.</li><li>Las horas extra deben ser ocasionales; una rotación permanente de 12 horas depende de ellas.</li><li>Los horarios especiales pueden requerir aprobación de la Dirección General de Trabajo.</li><li>Trabajar el día de descanso semanal agrega al menos 50 % y un día compensatorio.</li><li>Estas interpretaciones no son asesoría legal; confírmalas con un abogado laboralista.</li></ul>
      </details>

      <LegalBasis />
    </div>
  );
}
