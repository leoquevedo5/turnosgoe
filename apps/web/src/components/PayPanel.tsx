import { useMemo, useState } from "react";
import {
  DEFAULT_BENEFITS,
  DEFAULT_PAY,
  PAY_FLAGS,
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
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabel = (k: string) => `${MONTHS[+k.slice(5) - 1]} ${k.slice(0, 4)}`;

/** Pay components: categorical slots 1–4, in order, always named in the legend. */
const PARTS = [
  { id: "night", name: "Night premium", color: "#257de0", hint: "Ordinary hours worked at night pay +25%." },
  { id: "otDay", name: "Overtime, day hours", color: "#f47230", hint: "Hours beyond the ordinary jornada pay double (+100%)." },
  { id: "otNight", name: "Overtime, night hours", color: "#00b894", hint: "Overtime at night pays 2.25× (overtime + night)." },
  { id: "holiday", name: "Holiday worked", color: "#f2a600", hint: "Every hour worked on a legal holiday gets an extra surcharge." },
] as const;

const APPROACH_TEXT: Record<string, { short: string; plain: string }> = {
  flat: { short: "One flat extra for everyone", plain: "Same % every month for every group, set from the average of all months, admin months included." },
  worked: { short: "Pay what was actually worked", plain: "The extra follows each month's real shifts: lumpy, but exact." },
  rotation: { short: "Flat while on rotation, none on admin", plain: "A flat % in rotation months, nothing in admin months; holidays paid when worked." },
  hybrid: { short: "Flat overtime + night, holidays on top", plain: "A flat % for overtime and night work; holidays are paid separately, when worked." },
  compliant: { short: "Flat set at the heaviest month", plain: "A flat % high enough that nobody is ever paid less than the law requires in any period." },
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
  const hourly = pay.salary / 30 / 8;
  const usd = (frac: number) => `$${Math.round(frac * pay.salary).toLocaleString("en-US")}`;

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
    if (all.length) out.push({ label: "Average month, all groups", note: `${all.length} group-months, admin months included`, parts: avgOf(all) });
    if (rot.length && rot.length !== all.length) out.push({ label: "Average rotation month", note: `${rot.length} group-months on the rotation`, parts: avgOf(rot) });
    if (rot.length) {
      const hi = rot.reduce((m, r) => (total(r) > total(m) ? r : m));
      const lo = rot.reduce((m, r) => (total(r) < total(m) ? r : m));
      out.push({ label: "Heaviest month", note: `${monthLabel(hi.k)}, group ${hi.g}`, parts: hi.parts });
      if (total(lo) < total(hi) - 1e-9) out.push({ label: "Lightest rotation month", note: `${monthLabel(lo.k)}, group ${lo.g}`, parts: lo.parts });
    }
    if (all.some((r) => r.admin)) out.push({ label: "Month on administrative duty", note: "no overtime or night premium", parts: { night: 0, otDay: 0, otNight: 0, holiday: 0 } });
    return out;
  }, [monthly]);
  const maxMonthBar = Math.max(0.01, ...monthBars.map((r) => r.parts.night + r.parts.otDay + r.parts.otNight + r.parts.holiday));

  if (!res) {
    return (
      <div>
        <div className="hero warn"><div className="hero-icon">!</div><div><div className="hero-title">No complete calendar month in the interval</div><div className="hero-sub">Widen the interval in the top bar (for example, 1 year) to see monthly pay.</div></div></div>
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
    { label: "Extra pay the schedule creates (flat average)", v: flat.avg, color: "#257de0" },
    { label: "Benefits already paid above the legal minimum", v: off.offsetPct, color: "#00b894" },
    { label: "Still to pay as a flat extra", v: Math.max(0, off.netFlatPct), color: "#f47230" },
    { label: "Flat extra paid today", v: ben.currentFlat, color: "#8a8a8a" },
  ];
  const wfMax = Math.max(flat.avg, ben.currentFlat, 0.01);

  return (
    <div>
      <div className={`hero ${level}`}>
        <div className="hero-icon">$</div>
        <div>
          <div className="hero-kicker">Pay · {monthly.months.length} complete months · salary ${pay.salary}/month</div>
          <div className="hero-title">
            A rotation worker earns about +{pc(flat.avg)} on top of salary, roughly {usd(flat.avg)} a month
          </div>
          <div className="hero-sub">
            Paid exactly as worked it moves between <b>{usd(worked.min)}</b> ({worked.min < 0.005 ? "admin months" : "lightest month"}) and <b>{usd(worked.max)}</b> (heaviest month).{" "}
            {Math.abs(gap) <= 0.005
              ? `That matches the ${pc(ben.currentFlat, 0)} flat extra paid today.`
              : gap > 0
                ? `A flat ${pc(ben.currentFlat, 0)} (${usd(ben.currentFlat)}) falls short by about ${pc(gap)} (${usd(gap)}) a month.`
                : `A flat ${pc(ben.currentFlat, 0)} (${usd(ben.currentFlat)}) is about ${pc(-gap)} (${usd(-gap)}) a month more than the schedule creates.`}{" "}
            <span className="muted">Not legal advice.</span>
          </div>
          <div className="hero-break">
            <div className="stack" role="img" aria-label="Monthly extra pay split by cause">
              {PARTS.map((x) => (bd[x.id] > 0 ? <div key={x.id} title={`${x.name}: ${pc(bd[x.id])} of monthly salary (${usd(bd[x.id])})`} style={{ flex: bd[x.id], background: x.color }} /> : null))}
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
              <div className="bl-total"><span className="bl-name">Total, per month</span><b>{pc(bd.total)}</b><span className="muted">{usd(bd.total)}</span></div>
            </div>
            <div className="muted" style={{ fontSize: 12 }}>Average over every group and every month, as a share of the monthly salary.</div>
          </div>
        </div>
      </div>

      <div className="card">
        <h2>Why is there extra pay?</h2>
        <div className="explain">
          Salary covers one ordinary jornada: <b>{pay.ordinaryDayHours} h by day</b> or <b>{pay.ordinaryNightHours} h by night</b>. A 12-hour shift goes beyond that, so the extra hours are overtime, and night hours cost more.
          Every hour is worth <b>${hourly.toFixed(2)}</b> at base (salary ÷ 30 ÷ 8). Each bar below is one month’s extra pay as a share of the monthly salary, split by cause.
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
                  {PARTS.map((x) => (r.parts[x.id] > 0 ? <div key={x.id} title={`${x.name}: ${pc(r.parts[x.id])} of monthly salary (${usd(r.parts[x.id])})`} style={{ flex: r.parts[x.id], background: x.color }} /> : null))}
                </div>
                <div className="parts-line">
                  {PARTS.filter((x) => r.parts[x.id] > 0).map((x) => (
                    <span key={x.id}><span className="sw" style={{ background: x.color }} />{x.name.replace(", ", " ").toLowerCase()} <b>{pc(r.parts[x.id])}</b></span>
                  ))}
                </div>
              </div>
              <span><b>{pc(tot)}</b> <span className="muted">of the month’s salary · {usd(tot)}</span></span>
            </div>
          );
        })}
        <p className="muted">Everything is per calendar month, as a share of the monthly salary (${pay.salary}); dollars use that salary. Per-month totals, not per shift: a month adds up all the shifts the group works in it.</p>
      </div>

      <div className="card">
        <h2>Five ways to pay it</h2>
        <p className="muted" style={{ marginTop: 0 }}>Each bar runs from the lowest to the highest month any group would get; the black tick is the average. Dollars are per month at ${pay.salary} salary.</p>
        <div className="big-grid">
          {res.approaches.map((x) => {
            const t = APPROACH_TEXT[x.id];
            return (
              <div className={`acard${x.id === "flat" ? " main" : ""}`} key={x.id} title={x.name}>
                <h4>{x.name.split(".")[0]}. {t.short}</h4>
                <div className="why">{t.plain}</div>
                <div className="num">{usd(x.avg)} <small>a month · {pc(x.avg)}</small></div>
                <div className="track" role="img" aria-label={`${t.short}: ${usd(x.min)} to ${usd(x.max)}, average ${usd(x.avg)}`}>
                  <div className="span" style={{ left: `${(x.min / apMax) * 100}%`, width: `${Math.max(1, ((x.max - x.min) / apMax) * 100)}%` }} />
                  <div className="avg" style={{ left: `calc(${(x.avg / apMax) * 100}% - 1px)` }} />
                </div>
                <div className="rangelab"><span>lowest {usd(x.min)}</span><span>highest {usd(x.max)}</span></div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="card">
        <h2>Month by month</h2>
        <div className="gsel" style={{ marginBottom: 6 }}>
          <span className="muted">Group:</span>
          {groups.map((g) => (
            <button key={g} className={g === group ? "" : "off"} onClick={() => setSel(g)} title={`Show group ${g}`}><GroupChip groups={groups} g={g} /></button>
          ))}
        </div>
        <div className="legend">
          {PARTS.map((x) => <span key={x.id} title={x.hint}><span className="sw" style={{ background: x.color }} />{x.name}</span>)}
          <span className="muted">· months on admin pay no extra (empty slots)</span>
        </div>
        <div className="readout">
          {hr
            ? <><b>{monthLabel(hr.k)}</b> · group {group}: <b>{pc(hr.reg + hr.hol)}</b> ({usd(hr.reg + hr.hol)}){hr.admin ? " — administrative month" : ""} · {PARTS.map((x) => `${x.name.toLowerCase()} ${pc(hr.parts[x.id])}`).join(" · ")}</>
            : <span className="muted">{adminMonths ? `${adminMonths} of ${rows.length} months on admin. ` : ""}Heaviest month for {group}: <b>{monthLabel(peak.k)}</b>, {pc(peak.reg + peak.hol)} ({usd(peak.reg + peak.hol)}). Hover a bar for details.</span>}
        </div>
        <div className="scroll-x">
          <svg className="mchart" width={W} height={H + 44} viewBox={`0 -10 ${W} ${H + 44}`} role="img" aria-label={`Monthly extra pay of group ${group}`}>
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
          <summary>Table view</summary>
          <div style={{ maxHeight: 260, overflow: "auto" }}>
            <table className="t" style={{ width: "auto" }}>
              <thead><tr><th>Month</th>{PARTS.map((x) => <th key={x.id}>{x.name}</th>)}<th>Total</th><th>Admin</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.k}><th>{monthLabel(r.k)}</th>{PARTS.map((x) => <td className="n" key={x.id}>{pc(r.parts[x.id])}</td>)}<td className="n"><b>{pc(r.reg + r.hol)}</b> <span className="muted">{usd(r.reg + r.hol)}</span></td><td>{r.admin ? "yes" : ""}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </div>

      <div className="card">
        <h2>Can existing benefits offset it?</h2>
        <div className="explain">
          Aguinaldo, June bonus and extra vacation are paid above the legal minimum. If they may count towards the extra pay, they lower what still has to be paid each month:
          <b> {off.daysAbove.toFixed(1)} days above the minimum</b> are worth <b>{pc(off.offsetPct)}</b> of monthly salary.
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
          Today's flat extra is{" "}
          <input type="number" style={{ width: 56 }} step={1} value={Math.round(ben.currentFlat * 100)} onChange={(e) => setBen({ ...ben, currentFlat: +e.target.value / 100 })} />%.{" "}
          <b className={off.gapVsCurrent > 0.0005 ? "err" : "ok"}>
            {off.gapVsCurrent > 0.0005
              ? `Even after the benefits, ${pc(off.gapVsCurrent)} (${usd(off.gapVsCurrent)}) a month is still missing.`
              : `After the benefits, the current ${pc(ben.currentFlat, 0)} is enough (${pc(-off.gapVsCurrent)} to spare).`}
          </b>
        </p>
        <details>
          <summary>Edit the benefit days</summary>
          <table className="t" style={{ width: "auto" }}>
            <thead><tr><th>Benefit</th><th>Days paid</th><th>Legal minimum</th></tr></thead>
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
        <summary>Assumptions and legal parameters (editable)</summary>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(300px,1fr))", gap: "0 24px", marginTop: 8 }}>
          <Num label="Monthly salary (USD)" value={pay.salary} step={50} onChange={(v) => set({ salary: v })} />
          <Num label="Night surcharge" value={pay.nightSurcharge} step={0.05} onChange={(v) => set({ nightSurcharge: v, otNightMultiplier: 1 + pay.otSurcharge + v })} />
          <Num label="Overtime surcharge" value={pay.otSurcharge} step={0.05} onChange={(v) => set({ otSurcharge: v, otNightMultiplier: 1 + v + pay.nightSurcharge })} />
          <Num label="Overtime night multiplier" value={pay.otNightMultiplier} step={0.25} onChange={(v) => set({ otNightMultiplier: v })} />
          <Num label="Worked-holiday surcharge" value={pay.holidaySurcharge} step={0.5} onChange={(v) => set({ holidaySurcharge: v })} />
          <Num label="Ordinary day jornada (h)" value={pay.ordinaryDayHours} onChange={(v) => set({ ordinaryDayHours: v })} />
          <Num label="Ordinary night jornada (h)" value={pay.ordinaryNightHours} onChange={(v) => set({ ordinaryNightHours: v })} />
        </div>
        <label className="field"><span>Reading</span>
          <select value={pay.separate8h ? "sep" : "one"} onChange={(e) => set({ separate8h: e.target.value === "sep" })}>
            <option value="one">Continuous coverage = one jornada</option>
            <option value="sep">Paid as separate 8 h shifts (baseline)</option>
          </select>
        </label>
        <label className="field"><span>Holidays</span>
          <label><input type="checkbox" checked={!!pay.holidayOptions?.sanSalvador} onChange={(e) => set({ holidayOptions: { sanSalvador: e.target.checked } })} /> include 3 and 5 Aug (San Salvador)</label>
        </label>
        <p className="muted">Base hour = {pay.salary} ÷ 30 ÷ 8 = ${hourly.toFixed(2)}. A group-month's extra % = extra base-hours ÷ (days in month × 8). Night hours are {pay.nightStart}–{pay.nightEnd}.</p>
        <h3>Worth knowing</h3>
        <ul>{PAY_FLAGS.map((f) => <li key={f}>{f}</li>)}</ul>
      </details>
    </div>
  );
}
