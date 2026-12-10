import { useMemo, useState } from "react";
import { applyTrade, bestBreakWithTrades, dayNum, findTrades, isoOf, planHolidaySwaps, type Proposal, type Schedule, type RulesConfig, type SwapPlan } from "@rotation/engine";

export function TradesPanel({ s, from, to, rules, proposal, onCreate }: { s: Schedule; from: string; to: string; rules: RulesConfig; proposal: Proposal; onCreate: (p: Proposal) => void }) {
  const [a44, setA44] = useState(false);
  const [a1, setA1] = useState(false);
  const [plan, setPlan] = useState<SwapPlan | null>(null);
  const [planErr, setPlanErr] = useState<string | null>(null);
  const runPlan = () => {
    try { setPlanErr(null); setPlan(planHolidaySwaps(s, { from, to, rules, allow44h: a44, allow1Free: a1 })); } catch (e) { setPlanErr((e as Error).message); }
  };
  const [group, setGroup] = useState(s.groups[0]);
  const firstShift = useMemo(() => {
    for (let d = Math.max(dayNum(from), s.startDay); d <= dayNum(to); d++) if (["D", "N"].includes(s.raw[group]?.[d - s.startDay])) return isoOf(d);
    return from;
  }, [s, group, from, to]);
  const [date, setDate] = useState<string | null>(null);
  const day = date ?? firstShift;
  const [win, setWin] = useState(14);
  const [weeks, setWeeks] = useState(4);
  const [n, setN] = useState(1);
  const [brk, setBrk] = useState<ReturnType<typeof bestBreakWithTrades> | null>(null);

  const g = s.groups.includes(group) ? group : s.groups[0];
  const mine = s.codes[g]?.[dayNum(day) - s.startDay];
  const trades = useMemo(() => findTrades(s, g, day, { window: win, rules }), [s, g, day, win, rules]);
  const show = (code: string) => <span className={`cell c-${code}`}>{code}</span>;

  const strip = (sched: Schedule, who: string, t0: number, t1: number) =>
    Array.from({ length: t1 - t0 + 1 }, (_, i) => <span key={i} style={{ marginRight: 2 }}>{show(sched.codes[who][t0 + i - sched.startDay])}</span>);

  return (
    <div>
      <div className="card">
        <h2>Intercambios de turnos equivalentes</h2>
        <p className="muted">Un grupo cede su D (o N) a otro que está libre ese día; el otro devuelve el mismo tipo de turno cuando el primer grupo esté libre. Ambos deben seguir cumpliendo las reglas, sin aumentar los incumplimientos.</p>
        <div className="bar" style={{ border: 0, padding: 0 }}>
          <label>Grupo <select value={g} onChange={(e) => { setGroup(e.target.value); setDate(null); }}>{s.groups.map((x) => <option key={x}>{x}</option>)}</select></label>
          <label>Fecha <input type="date" value={day} min={from} max={to} onChange={(e) => setDate(e.target.value)} /></label>
          <label>± días <input type="number" value={win} min={1} max={42} onChange={(e) => setWin(+e.target.value)} /></label>
          <span>{g} ese día: {mine ? show(mine) : "—"}</span>
        </div>
        {mine !== "D" && mine !== "N" ? (
          <p className="muted">Elige una fecha en que el grupo inicie un turno D o N.</p>
        ) : trades.length === 0 ? (
          <p className="warn">No hay intercambios equivalentes posibles para este turno.</p>
        ) : (
          <table className="t" style={{ marginTop: 8 }}>
            <thead><tr><th>Otro grupo</th><th>{g} cede ({mine})</th><th>El otro grupo devuelve</th><th>Antes → después, {g}</th></tr></thead>
            <tbody>
              {trades.map((t, i) => {
                const after = applyTrade(s, t);
                const a = Math.min(dayNum(t.give), dayNum(t.take)) - 1;
                const b = Math.max(dayNum(t.give), dayNum(t.take)) + 1;
                return (
                  <tr key={i}>
                    <th>{t.partner}</th><td>{t.give}</td><td>{t.take}</td>
                    <td>
                      {b - a <= 30 ? (
                        <>
                          <div>{strip(s, g, a, b)}</div>
                          <div>{strip(after, g, a, b)}</div>
                        </>
                      ) : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <h2>Mejor descanso de fin de semana con intercambios</h2>
        <p className="muted">Bloque más largo de días libres que incluye sábado y domingo y que {g} puede lograr con hasta N intercambios en el período.</p>
        <div className="bar" style={{ border: 0, padding: 0 }}>
          <label>Intercambios <select value={n} onChange={(e) => setN(+e.target.value)}><option value={1}>1</option><option value={2}>2</option></select></label>
          <label>Período (semanas desde el inicio) <input type="number" min={1} max={8} value={weeks} onChange={(e) => setWeeks(+e.target.value)} /></label>
          <button className="primary" onClick={() => setBrk(bestBreakWithTrades(s, g, n, { from: from, weeks, rules, window: win }))}>Buscar</button>
        </div>
        {brk && (
          <p>
            Sin intercambios: <b>{brk.baseline.length} días</b> (desde {brk.baseline.start}). Con {n}: <b>{brk.best.length} días</b> (desde {brk.best.start}).
            {brk.best.trades.map((t, i) => <span key={i} className="muted"> · {t.group} cede {t.type} el {t.give} a {t.partner}, que devuelve el {t.take}</span>)}
          </p>
        )}
      </div>

      <div className="card">
        <h2>Planificador de intercambios en asuetos</h2>
        <p className="muted">Revisa cada año y, cuando un grupo trabaja el mismo turno en el mismo asueto que el año anterior, busca un intercambio equivalente con otro grupo. Es útil para períodos de dos años o más.</p>
        <div className="bar" style={{ border: 0, padding: 0 }}>
          <label><input type="checkbox" checked={a44} onChange={(e) => setA44(e.target.checked)} /> permitir semanas de 44 h (solo en semanas con intercambios)</label>
          <label><input type="checkbox" checked={a1} onChange={(e) => setA1(e.target.checked)} /> permitir semanas con un solo día libre (solo en semanas con intercambios)</label>
          <button className="primary" onClick={runPlan}>Planificar intercambios</button>
        </div>
        {planErr && <p className="err">{planErr}</p>}
        {plan && (
          <div style={{ marginTop: 10 }}>
            <div className={`hero ${plan.swaps.length ? "pass" : "info"} small`}>
              <div className="hero-icon">{plan.swaps.length ? "✓" : "i"}</div>
              <div>
                <div className="hero-title">
                  {plan.swaps.length ? `${plan.swaps.length} intercambios reducen las repeticiones del mismo asueto de ${plan.before.repeats} a ${plan.after.repeats}` : "No es posible un intercambio equivalente"}
                </div>
                <div className="hero-sub">
                  {plan.swaps.length
                    ? `Racha máxima ${plan.before.maxStreak} → ${plan.after.maxStreak} años. No se pudieron eliminar ${plan.remaining.length} repeticiones.`
                    : "Las fases de los grupos se entrelazan y los posibles compañeros están trabajando o descansando cuando se les necesita. Ritmo 5 es un ejemplo conocido."}
                </div>
              </div>
            </div>
            {plan.swaps.length > 0 && (
              <>
                <p className="muted" style={{ marginTop: 8 }}>Intercambios por año: {Object.entries(plan.perYear).map(([y, n]) => `${y}: ${n}`).join(" · ")}</p>
                <div style={{ maxHeight: 280, overflow: "auto" }}>
                  <table className="t">
                    <thead><tr><th>Año</th><th>Asueto</th><th>Grupo</th><th>Cede</th><th>A</th><th>Recibe</th></tr></thead>
                    <tbody>
                      {plan.swaps.map((x, i) => (
                        <tr key={i}><td>{x.year}</td><td>{x.name}</td><th>{x.trade.group}</th><td>{x.trade.type} el {x.trade.give}</td><th>{x.trade.partner}</th><td>{x.trade.take}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <button style={{ marginTop: 8 }} onClick={() => onCreate({ ...proposal, id: `${proposal.id}-swaps`, name: `${proposal.name} (con intercambios de asuetos)`, overrides: [...(proposal.overrides ?? []), ...plan.overrides] })}>Guardar horario con estos intercambios como propuesta nueva</button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
