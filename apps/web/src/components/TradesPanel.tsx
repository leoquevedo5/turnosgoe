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
        <h2>Like-for-like trades</h2>
        <p className="muted">A group gives its D (or N) on a date to a partner who is free that day; the partner gives back the same type on a day the group is free. Both people must still pass every rule (no more violations than before).</p>
        <div className="bar" style={{ border: 0, padding: 0 }}>
          <label>Group <select value={g} onChange={(e) => { setGroup(e.target.value); setDate(null); }}>{s.groups.map((x) => <option key={x}>{x}</option>)}</select></label>
          <label>Date <input type="date" value={day} min={from} max={to} onChange={(e) => setDate(e.target.value)} /></label>
          <label>± days <input type="number" value={win} min={1} max={42} onChange={(e) => setWin(+e.target.value)} /></label>
          <span>{g} on that day: {mine ? show(mine) : "—"}</span>
        </div>
        {mine !== "D" && mine !== "N" ? (
          <p className="muted">Pick a date on which the group starts a D or N shift.</p>
        ) : trades.length === 0 ? (
          <p className="warn">No like-for-like trade is possible for this shift.</p>
        ) : (
          <table className="t" style={{ marginTop: 8 }}>
            <thead><tr><th>Partner</th><th>{g} gives ({mine})</th><th>Partner gives back</th><th>Before → after, {g}</th></tr></thead>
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
        <h2>Best weekend break with trades</h2>
        <p className="muted">Longest block of free days containing a Saturday and Sunday that {g} can reach with up to N trades inside the window.</p>
        <div className="bar" style={{ border: 0, padding: 0 }}>
          <label>Trades <select value={n} onChange={(e) => setN(+e.target.value)}><option value={1}>1</option><option value={2}>2</option></select></label>
          <label>Window (weeks from the interval start) <input type="number" min={1} max={8} value={weeks} onChange={(e) => setWeeks(+e.target.value)} /></label>
          <button className="primary" onClick={() => setBrk(bestBreakWithTrades(s, g, n, { from: from, weeks, rules, window: win }))}>Search</button>
        </div>
        {brk && (
          <p>
            Without trades: <b>{brk.baseline.length} days</b> (from {brk.baseline.start}). With {n}: <b>{brk.best.length} days</b> (from {brk.best.start}).
            {brk.best.trades.map((t, i) => <span key={i} className="muted"> · {t.group} gives {t.type} {t.give} to {t.partner}, who gives back {t.take}</span>)}
          </p>
        )}
      </div>

      <div className="card">
        <h2>Holiday swap planner</h2>
        <p className="muted">Goes year by year: where a group works the same shift on the same holiday as the year before, it looks for a like-for-like swap with a group that did not work that shift. Needs an interval of two or more years to be useful.</p>
        <div className="bar" style={{ border: 0, padding: 0 }}>
          <label><input type="checkbox" checked={a44} onChange={(e) => setA44(e.target.checked)} /> allow a 44 h week (swap weeks only)</label>
          <label><input type="checkbox" checked={a1} onChange={(e) => setA1(e.target.checked)} /> allow a 1-free-day week (swap weeks only)</label>
          <button className="primary" onClick={runPlan}>Plan swaps</button>
        </div>
        {planErr && <p className="err">{planErr}</p>}
        {plan && (
          <div style={{ marginTop: 10 }}>
            <div className={`hero ${plan.swaps.length ? "pass" : "info"} small`}>
              <div className="hero-icon">{plan.swaps.length ? "✓" : "i"}</div>
              <div>
                <div className="hero-title">
                  {plan.swaps.length ? `${plan.swaps.length} swaps cut same-holiday repeats from ${plan.before.repeats} to ${plan.after.repeats}` : "No like-for-like swap is possible here"}
                </div>
                <div className="hero-sub">
                  {plan.swaps.length
                    ? `Longest streak ${plan.before.maxStreak} → ${plan.after.maxStreak} years. ${plan.remaining.length} repeats could not be removed.`
                    : "The groups' phases interlock, so every partner is working or recovering when you would need them. Ritmo 5 is the known example."}
                </div>
              </div>
            </div>
            {plan.swaps.length > 0 && (
              <>
                <p className="muted" style={{ marginTop: 8 }}>Swaps per year: {Object.entries(plan.perYear).map(([y, n]) => `${y}: ${n}`).join(" · ")}</p>
                <div style={{ maxHeight: 280, overflow: "auto" }}>
                  <table className="t">
                    <thead><tr><th>Year</th><th>Holiday</th><th>Group</th><th>Gives</th><th>To</th><th>Gets back</th></tr></thead>
                    <tbody>
                      {plan.swaps.map((x, i) => (
                        <tr key={i}><td>{x.year}</td><td>{x.name}</td><th>{x.trade.group}</th><td>{x.trade.type} on {x.trade.give}</td><th>{x.trade.partner}</th><td>{x.trade.take}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <button style={{ marginTop: 8 }} onClick={() => onCreate({ ...proposal, id: `${proposal.id}-swaps`, name: `${proposal.name} (with holiday swaps)`, overrides: [...(proposal.overrides ?? []), ...plan.overrides] })}>Save schedule with these swaps as a new proposal</button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
