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
          <div className="hero-sub"><strong>Longest run without a free weekend day: {a.check.longestWeekendRun.weeks} {a.check.longestWeekendRun.weeks === 1 ? "week" : "weeks"}</strong>{a.check.longestWeekendRun.group ? ` (group ${a.check.longestWeekendRun.group}, from ${a.check.longestWeekendRun.from} to ${a.check.longestWeekendRun.to})` : ""}. Counts complete Monday–Sunday weeks where neither Saturday nor Sunday is fully free.</div>
        </div>
      </div>

      <div className="tiles">
        {v.tiles.map((t) => (
          <button key={t.id} className={`tile ${t.status}`} onClick={() => go(t.tab)} title={`Open: ${t.tabLabel}`}>
            <span className="tile-title"><span className={`dot ${t.status}`}>{ICON[t.status]}</span>{t.title}</span>
            <span className="tile-value">{t.value}</span>
            <span className="tile-detail">{t.detail}</span>
            <span className="tile-link">{t.tabLabel} →</span>
          </button>
        ))}
      </div>

      <div className="two">
        <div className="card">
          <h2>What works</h2>
          {v.good.length ? <ul className="plain">{v.good.map((x) => <li key={x} className="ok">✓ <span>{x}</span></li>)}</ul> : <p className="muted">Nothing stands out yet.</p>}
        </div>
        <div className="card">
          <h2>What to watch</h2>
          {v.bad.length ? <ul className="plain">{v.bad.map((x) => <li key={x.text} className={x.level === "fail" ? "err" : "warn"}>{x.level === "fail" ? "✕" : "!"} <span>{x.text}</span></li>)}</ul> : <p className="ok">Nothing to flag.</p>}
        </div>
      </div>

      {showRank && best && (
        <div className="card">
          <h2>Compared proposals</h2>
          <div className={`hero ${best.errors === 0 ? "pass" : "warn"} small`}>
            <div className="hero-icon">★</div>
            <div>
              <div className="hero-title">{best.a.proposal.name} comes out ahead</div>
              <div className="hero-sub">
                {best.errors === 0 ? "No rule violations" : `${best.errors} violations (fewest)`} and the lowest fairness score ({best.score}) among the {ranked.length} proposals you ticked.
              </div>
            </div>
          </div>
          <table className="t" style={{ marginTop: 10 }}>
            <thead><tr><th>#</th><th>Proposal</th><th>Rules</th><th>Peak week</th><th>Min free days</th><th>Same-holiday repeats</th><th>Longest streak</th><th>Fairness score</th></tr></thead>
            <tbody>
              {ranked.map((r, i) => (
                <tr key={r.a.proposal.id}>
                  <td className="n">{i + 1}</td>
                  <th>{r.a.proposal.name}</th>
                  <td>{r.errors ? <span className="chip fail">✕ {r.errors} violations</span> : <span className="chip pass">✓ all pass</span>}</td>
                  <td className="n">{r.a.check.maxWeekHours} h</td>
                  <td className="n">{Math.min(...r.a.metrics.groups.map((g) => g.freePerWeek.min))}</td>
                  <td className="n">{r.a.metrics.fairness.repeats}</td>
                  <td className="n">{r.a.metrics.fairness.maxStreak} yr</td>
                  <td className="n">{r.score}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">Ranking: fewest rule violations first, then the lower composite fairness score (lower is better). Tick more proposals in the sidebar to add them. <a href="#compare" onClick={(e) => { e.preventDefault(); go("compare"); }}>Full metric comparison →</a></p>
        </div>
      )}

      <div className="card">
        <h2>Good to know</h2>
        <ul className="plain">{v.caveats.map((x) => <li key={x} className="muted">· <span>{x}</span></li>)}</ul>
      </div>
    </div>
  );
}
