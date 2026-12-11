import { useState } from "react";
import type { Analysis } from "../analysis";
import { GRADE_ES, GRADE_LIMITS, hoursEs, type CycleQuality, annualGap } from "../cycles";

const pctFine = (x: number) => `${Number((x * 100).toFixed(1))}%`;
const ICON = { pass: "✓", warn: "!", fail: "✕" } as const;

/** One plain-language paragraph: how unequal, where it is worst, and whether it evens out. */
function verdict(q: CycleQuality): string {
  if (q.grade === "identical") {
    return `En los ${q.count} ciclos completos de ${q.weeks} semanas, todos los grupos reciben los mismos turnos de día y de noche y las mismas horas de rotación.`;
  }
  const parts: string[] = [];
  const unequal = q.count - q.equal;
  parts.push(`${unequal === q.count ? "En ningún ciclo" : `En ${unequal} de ${q.count} ciclos`} de ${q.weeks} semanas ${unequal === q.count ? "reciben todos los grupos lo mismo" : "los grupos no reciben lo mismo"}.`);
  if (q.worst) {
    parts.push(
      `En el peor ciclo (${q.worst.from} a ${q.worst.to}) el grupo ${q.worst.most} trabaja ${hoursEs(q.gapMax)} más que el ${q.worst.least}: ${pctFine(q.gapMaxPct)} de sus horas del ciclo, ≈ ${hoursEs(q.gapMax / q.weeks)} por semana.`,
    );
  }
  const shifts = (["D", "N"] as const).filter((k) => q.shiftGap[k] > 0).map((k) => `${q.shiftGap[k]} ${k}`);
  if (shifts.length) parts.push(`Diferencia máxima de turnos en un ciclo: ${shifts.join(", ")}.`);
  if (q.trend === "compensate") parts.push(`Las diferencias se compensan: al sumar los ${q.count} ciclos, la brecha queda en ${hoursEs(q.cumulativeGap)}.`);
  else if (q.trend === "partly") parts.push(`Las diferencias se compensan solo en parte: al sumar los ${q.count} ciclos, el grupo ${q.cumulativeMost} acumula ${hoursEs(q.cumulativeGap)} más que el ${q.cumulativeLeast}.`);
  else if (q.trend === "accumulate") parts.push(`Las diferencias se acumulan: favorecen casi siempre a los mismos grupos y, al sumar los ${q.count} ciclos, el grupo ${q.cumulativeMost} lleva ${hoursEs(q.cumulativeGap)} más que el ${q.cumulativeLeast}.`);
  return parts.join(" ");
}

/** Bars: the hours gap of each cycle as a share of a group's cycle hours, on a scale shared by every proposal. */
function Strip({ q, yMax }: { q: CycleQuality; yMax: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 320, H = 64, padL = 30, padB = 4, padT = 4;
  const n = q.perCycle.length;
  const slot = (W - padL) / n;
  const gap = n > 1 ? Math.min(2, slot * 0.25) : 0;
  const bw = Math.max(1, slot - gap);
  const y = (pct: number) => H - padB - (pct / yMax) * (H - padB - padT);
  const ref = [GRADE_LIMITS.near, GRADE_LIMITS.small].filter((r) => r <= yMax);
  const cur = hover === null ? null : q.perCycle[hover];
  return (
    <div className="cyc-strip">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label={`Brecha de horas por ciclo, ${n} ciclos`} onMouseLeave={() => setHover(null)}>
        {ref.map((r) => (
          <g key={r}>
            <line x1={padL} x2={W} y1={y(r)} y2={y(r)} className="cyc-ref" />
            <text x={padL - 4} y={y(r) + 3} textAnchor="end" className="cyc-axis">{r * 100}%</text>
          </g>
        ))}
        <line x1={padL} x2={W} y1={H - padB} y2={H - padB} className="cyc-base" />
        <text x={padL - 4} y={H - padB + 3} textAnchor="end" className="cyc-axis">0</text>
        {q.perCycle.map((c, i) => {
          const x = padL + i * slot + gap / 2;
          const top = y(c.pct);
          const h = H - padB - top;
          return (
            <g key={c.from} onMouseEnter={() => setHover(i)}>
              {/* full-height hit target, larger than the mark */}
              <rect x={padL + i * slot} y={padT} width={slot} height={H - padB - padT} fill="transparent" />
              {c.equal ? (
                <circle cx={x + bw / 2} cy={H - padB - 2} r={Math.min(2, bw / 2)} className="cyc-eq" />
              ) : (
                <path className={`cyc-bar ${hover === i ? "on" : ""}`} d={roundedTop(x, top, bw, Math.max(h, 1), Math.min(4, bw / 2))} />
              )}
            </g>
          );
        })}
      </svg>
      <div className="cyc-readout" aria-live="polite">
        {cur ? (
          <>Ciclo {cur.from} a {cur.to}: {cur.equal ? "reparto idéntico" : `brecha ${hoursEs(cur.gap)} (${pctFine(cur.pct)})`}</>
        ) : (
          <span className="muted">Cada barra es un ciclo; un punto en la base = ciclo idéntico. Pasa el cursor para ver el detalle.</span>
        )}
      </div>
    </div>
  );
}

/** A bar whose top corners are rounded and whose base stays square on the baseline. */
function roundedTop(x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, h);
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`;
}

export function CycleSection({ cols, quality, annual }: { cols: Analysis[]; quality: (id: string) => CycleQuality | null; annual: (id: string) => ReturnType<typeof annualGap> }) {
  const qs = cols.map((a) => ({ a, q: quality(a.proposal.id), ag: annual(a.proposal.id) }));
  const yMax = Math.max(0.06, ...qs.flatMap(({ q }) => (q ? q.perCycle.map((c) => c.pct) : [0]))) * 1.08;
  return (
    <section className="card" aria-label="Reparto entre grupos">
      <h2>Reparto entre grupos, ciclo a ciclo</h2>
      <p className="muted small">
        ¿Recibe cada grupo la misma carga? Se compara, ciclo por ciclo, al grupo más cargado con el menos cargado. La valoración usa el peor ciclo:
        casi idéntico ≤ {GRADE_LIMITS.near * 100}% de las horas de un grupo en el ciclo, diferencias pequeñas ≤ {GRADE_LIMITS.small * 100}%, desigual por encima.
        Las barras usan la misma escala en todas las propuestas.
      </p>
      <div className="cyc-grid">
        {qs.map(({ a, q, ag }) => (
          <div key={a.proposal.id} className="cyc-card">
            <div className="cyc-head">
              <b>{a.proposal.name}</b>
              {q ? <span className={`chip ${GRADE_ES[q.grade].status}`}>{ICON[GRADE_ES[q.grade].status]} {GRADE_ES[q.grade].label}</span> : <span className="chip">n/d</span>}
            </div>
            {q ? (
              <>
                <p className="cyc-verdict">{verdict(q)}</p>
                {q.count > 1 && <Strip q={q} yMax={yMax} />}
                <dl className="cyc-kv">
                  <div><dt>Ciclos idénticos</dt><dd>{q.equal} de {q.count}</dd></div>
                  <div><dt>Brecha promedio / peor</dt><dd>{hoursEs(q.gapAvg)} / {hoursEs(q.gapMax)}</dd></div>
                  <div><dt>Acumulada</dt><dd>{hoursEs(q.cumulativeGap)}</dd></div>
                  {ag && <div><dt>Peor año natural</dt><dd>{hoursEs(ag.gap)} <span className="muted">({ag.year})</span></dd></div>}
                </dl>
                {q.count <= 2 && <p className="muted small">Solo {q.count === 1 ? "cabe 1 ciclo" : "caben 2 ciclos"} de {q.weeks} semanas en la ventana: la comparación por ciclo dice poco sobre plazos cortos. Mira la brecha en un año natural.</p>}
              </>
            ) : (
              <p className="muted">
                Sin ciclo de longitud conocida, o la ventana es más corta que un ciclo completo.
                {ag ? ` Brecha en el peor año natural: ${hoursEs(ag.gap)} (${ag.year}).` : " Usa una ventana más larga (por ejemplo, 10 años)."}
              </p>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
