import type { RulesConfig } from "@rotation/engine";
import type { Analysis } from "../analysis";
import { buildVerdict, rank, type Status, type TabId } from "../verdict";

const ICON: Record<Status, string> = { pass: "✓", warn: "!", fail: "✕", info: "i" };

export function Overview({ a, compared, rules, go }: { a: Analysis; compared: Analysis[]; rules: RulesConfig; go: (t: TabId) => void }) {
  const v = buildVerdict(a, rules);
  const ranked = rank(compared);
  const best = ranked[0];
  const showRank = ranked.length >= 2;

  return (
    <div>
      <div className={`hero ${v.status}`}>
        <div className="hero-icon">{ICON[v.status]}</div>
        <div>
          <div className="hero-kicker">{a.proposal.name}</div>
          <div className="hero-title">{v.headline}</div>
          <div className="hero-sub">{v.sub}</div>
          <div className="hero-sub"><strong>Mayor período sin un día libre de fin de semana: {a.check.longestWeekendRun.weeks} {a.check.longestWeekendRun.weeks === 1 ? "semana" : "semanas"}</strong>{a.check.longestWeekendRun.group ? ` (grupo ${a.check.longestWeekendRun.group}, del ${a.check.longestWeekendRun.from} al ${a.check.longestWeekendRun.to})` : ""}. Cuenta semanas completas de lunes a domingo en las que ni el sábado ni el domingo están libres por completo.</div>
        </div>
      </div>

      <div className="tiles">
        {v.tiles.map((t) => (
          <button key={t.id} className={`tile ${t.status}`} onClick={() => go(t.tab)} title={`Abrir: ${t.tabLabel}`}>
            <span className="tile-title"><span className={`dot ${t.status}`}>{ICON[t.status]}</span>{t.title}</span>
            <span className="tile-value">{t.value}</span>
            <span className="tile-detail">{t.detail}</span>
            <span className="tile-link">{t.tabLabel} →</span>
          </button>
        ))}
      </div>

      <div className="two">
        <div className="card">
          <h2>Lo que funciona</h2>
          {v.good.length ? <ul className="plain">{v.good.map((x) => <li key={x} className="ok">✓ <span>{x}</span></li>)}</ul> : <p className="muted">Todavía no hay puntos destacados.</p>}
        </div>
        <div className="card">
          <h2>Lo que conviene revisar</h2>
          {v.bad.length ? <ul className="plain">{v.bad.map((x) => <li key={x.text} className={x.level === "fail" ? "err" : "warn"}>{x.level === "fail" ? "✕" : "!"} <span>{x.text}</span></li>)}</ul> : <p className="ok">Sin observaciones.</p>}
        </div>
      </div>

      {showRank && best && (
        <div className="card">
          <h2>Propuestas comparadas</h2>
          <div className={`hero ${best.errors === 0 ? "pass" : "warn"} small`}>
            <div className="hero-icon">★</div>
            <div>
              <div className="hero-title">{best.a.proposal.name} obtiene el mejor resultado</div>
              <div className="hero-sub">
                {best.errors === 0 ? "Sin incumplimientos" : `${best.errors} incumplimientos (el menor número)`} y la menor puntuación de desigualdad ({best.score}) entre las {ranked.length} propuestas seleccionadas.
              </div>
            </div>
          </div>
          <table className="t" style={{ marginTop: 10 }}>
            <thead><tr><th>#</th><th>Propuesta</th><th>Reglas</th><th>Semana máxima</th><th>Mín. días libres</th><th>Repeticiones de festivos</th><th>Racha máxima</th><th>Puntuación de desigualdad</th></tr></thead>
            <tbody>
              {ranked.map((r, i) => (
                <tr key={r.a.proposal.id}>
                  <td className="n">{i + 1}</td>
                  <th>{r.a.proposal.name}</th>
                  <td>{r.errors ? <span className="chip fail">✕ {r.errors} incumplimientos</span> : <span className="chip pass">✓ cumple todo</span>}</td>
                  <td className="n">{r.a.check.maxWeekHours} h</td>
                  <td className="n">{Math.min(...r.a.metrics.groups.map((g) => g.freePerWeek.min))}</td>
                  <td className="n">{r.a.metrics.fairness.repeats}</td>
                  <td className="n">{r.a.metrics.fairness.maxStreak} años</td>
                  <td className="n">{r.score}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">Orden: primero menos incumplimientos y después menor puntuación de desigualdad. Selecciona más propuestas en la biblioteca para compararlas. <a href="#compare" onClick={(e) => { e.preventDefault(); go("compare"); }}>Comparación completa →</a></p>
        </div>
      )}

      <div className="card">
        <h2>Conviene saber</h2>
        <ul className="plain">{v.caveats.map((x) => <li key={x} className="muted">· <span>{x}</span></li>)}</ul>
      </div>
    </div>
  );
}
