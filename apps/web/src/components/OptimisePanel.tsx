import { useEffect, useRef, useState } from "react";
import { DEFAULT_FAIRNESS_WEIGHTS, type Proposal, type RulesConfig } from "@rotation/engine";
import type { WorkerMessage, WorkerRequest } from "../optimiser.worker";

type Result = Extract<WorkerMessage, { type: "done" }>["result"];

export function OptimisePanel({ proposal, from, to, rules, onCreate }: { proposal: Proposal; from: string; to: string; rules: RulesConfig; onCreate: (p: Proposal) => void }) {
  const [iterations, setIterations] = useState(20000);
  const [goal, setGoal] = useState<"balanced" | "repeats" | "weekends" | "workdays">("balanced");
  const [resultGoal, setResultGoal] = useState(goal);
  const [min, setMin] = useState(2);
  const [max, setMax] = useState(8);
  const [seed, setSeed] = useState(1);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ i: number; total: number; best: number } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const worker = useRef<Worker | null>(null);
  useEffect(() => () => worker.current?.terminate(), []);
  useEffect(() => { worker.current?.terminate(); setRunning(false); setResult(null); setProgress(null); setError(null); }, [proposal, from, to, rules]);

  const eligible = !proposal.line && proposal.admin.enabled && !proposal.admin.embedded && !!proposal.admin.stints && ["fixed", "list", "periodic"].includes(proposal.admin.stints.type);
  // optimise over the whole generated horizon so the plan covers the interval
  const run = () => {
    worker.current?.terminate();
    setError(null);
    setResult(null);
    setResultGoal(goal);
    setRunning(true);
    setProgress({ i: 0, total: iterations, best: 0 });
    const w = new Worker(new URL("../optimiser.worker.ts", import.meta.url), { type: "module" });
    worker.current = w;
    w.onmessage = (e: MessageEvent<WorkerMessage>) => {
      const m = e.data;
      if (m.type === "progress") setProgress({ i: m.iteration, total: m.total, best: m.best });
      else if (m.type === "done") { setResult(m.result); setRunning(false); w.terminate(); }
      else { setError(m.message); setRunning(false); w.terminate(); }
    };
    const weights = goal === "repeats" ? { ...DEFAULT_FAIRNESS_WEIGHTS, holidaySpread: 1, eveSpread: 2, adminWeeksSpread: 1, dnSpread: 0.5 } : undefined;
    const req: WorkerRequest = { proposal, to, opts: { from, iterations, seed, min, max, weights, rules, goal: goal === "weekends" || goal === "workdays" ? goal : "fairness", stabilityWeight: goal === "repeats" ? 0.05 : undefined } };
    w.postMessage(req);
  };
  const stop = () => { worker.current?.terminate(); setRunning(false); };

  if (!eligible) {
    return <div className="card"><h2>Stint optimiser</h2><p className="muted">This needs a weekly-pattern proposal with a separate admin group and a whole-week stint plan. The current proposal doesn't have one.</p></div>;
  }
  const better = result && result.best.objective < result.baseline.objective;
  return (
    <div>
      <div className="card">
        <h2>Optimise admin stints</h2>
        <p className="muted">Searches different admin stint lengths without changing the rotation pattern. For rest goals, it first minimises rule errors, then the selected longest run, then the other run and holiday fairness. It checks the selected interval using your rules. This is a bounded search, so it may not find the best possible plan. Runs in the background.</p>
        <div className="bar" style={{ border: 0, padding: 0 }}>
          <label>Goal
            <select value={goal} onChange={(e) => { const next = e.target.value as "balanced" | "repeats" | "weekends" | "workdays"; setGoal(next); setIterations(next === "weekends" || next === "workdays" ? 500 : 20000); }}>
              <option value="balanced">Balanced fairness score</option>
              <option value="repeats">Fewest same-holiday repeats first</option>
              <option value="weekends">Fewest consecutive weeks without a free weekend day</option>
              <option value="workdays">Fewest consecutive work days</option>
            </select>
          </label>
          <label>Effort
            <select value={iterations} onChange={(e) => setIterations(+e.target.value)}>
              {goal === "weekends" || goal === "workdays" ? <>
                <option value={100}>Quick (100)</option><option value={500}>Normal (500)</option><option value={2000}>Thorough (2k)</option>
              </> : <>
                <option value={5000}>Quick (5k)</option><option value={20000}>Normal (20k)</option><option value={60000}>Thorough (60k)</option>
              </>}
            </select>
          </label>
          <label>Stint length <input type="number" min={1} max={12} value={min} onChange={(e) => setMin(+e.target.value)} /> to <input type="number" min={1} max={12} value={max} onChange={(e) => setMax(+e.target.value)} /> weeks</label>
          <label>Seed <input type="number" value={seed} onChange={(e) => setSeed(+e.target.value)} /></label>
          {running ? <button className="danger" onClick={stop}>Stop</button> : <button className="primary" disabled={min < 1 || max < min} onClick={run}>Optimise</button>}
        </div>
        {progress && running && (
          <div style={{ marginTop: 10 }}>
            <div className="progress"><div style={{ width: `${(100 * progress.i) / progress.total}%` }} /></div>
            <span className="muted">{progress.i.toLocaleString()} / {progress.total.toLocaleString()} iterations</span>
          </div>
        )}
        {error && <p className="err">{error}</p>}
      </div>

      {result && (
        <div className={`hero ${better ? "pass" : "info"}`}>
          <div className="hero-title">{better ? "Improved plan found" : "No improvement found for this setup"}</div>
          <div className="hero-sub">
            {(resultGoal === "weekends" || resultGoal === "workdays") && <>Rule errors {result.baseline.errors} ? <b>{result.best.errors}</b> ? weeks without a free weekend day {result.baseline.weekendWeeks} ? <b>{result.best.weekendWeeks}</b> ? consecutive work days {result.baseline.workDays} ? <b>{result.best.workDays}</b><br /></>}
            Fairness score {result.baseline.score} ? <b>{result.best.score}</b> ? Same-holiday repeats {result.baseline.repeats} → <b>{result.best.repeats}</b> · longest streak {result.baseline.maxStreak} → <b>{result.best.maxStreak}</b> · night of both 24 and 31 Dec by the same group {result.baseline.both2431} → <b>{result.best.both2431}</b>
          </div>
          <div style={{ marginTop: 10 }}>
            <button className="primary" onClick={() => onCreate({ ...result.proposal, name: `${proposal.name} (optimised stints)`, id: `${proposal.id}-opt` })}>Save as a new proposal</button>
            <span className="muted" style={{ marginLeft: 10 }}>Stints (weeks): {result.lengths.slice(0, 24).join(", ")}{result.lengths.length > 24 ? ` … (${result.lengths.length} stints)` : ""}</span>
          </div>
          <p className="muted" style={{ marginTop: 8 }}>The starting plan is adjusted to the selected stint-length bounds before comparison. Save the result as a new proposal and review its rule checks and trade-offs.</p>
        </div>
      )}
    </div>
  );
}
