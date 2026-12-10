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
    return <div className="card"><h2>Optimizador de períodos</h2><p className="muted">Esta función necesita un patrón semanal con un grupo administrativo separado y períodos de semanas completas. La propuesta actual no cumple esos requisitos.</p></div>;
  }
  const better = result && result.best.objective < result.baseline.objective;
  return (
    <div>
      <div className="card">
        <h2>Optimizar períodos administrativos</h2>
        <p className="muted">Busca distintas duraciones administrativas sin cambiar el patrón. Para objetivos de descanso, primero minimiza los incumplimientos, luego la racha elegida, la otra racha y la equidad de asuetos. Comprueba el período con las reglas seleccionadas. La búsqueda es limitada y puede no encontrar el mejor plan posible. Se ejecuta en segundo plano.</p>
        <div className="bar" style={{ border: 0, padding: 0 }}>
          <label>Objetivo
            <select value={goal} onChange={(e) => { const next = e.target.value as "balanced" | "repeats" | "weekends" | "workdays"; setGoal(next); setIterations(next === "weekends" || next === "workdays" ? 500 : 20000); }}>
              <option value="balanced">Equidad equilibrada</option>
              <option value="repeats">Priorizar menos repeticiones del mismo asueto</option>
              <option value="weekends">Menos semanas consecutivas sin día libre de fin de semana</option>
              <option value="workdays">Menos días consecutivos de trabajo</option>
            </select>
          </label>
          <label>Esfuerzo
            <select value={iterations} onChange={(e) => setIterations(+e.target.value)}>
              {goal === "weekends" || goal === "workdays" ? <>
                <option value={100}>Rápido (100)</option><option value={500}>Normal (500)</option><option value={2000}>Exhaustivo (2 mil)</option>
              </> : <>
                <option value={5000}>Rápido (5 mil)</option><option value={20000}>Normal (20 mil)</option><option value={60000}>Exhaustivo (60 mil)</option>
              </>}
            </select>
          </label>
          <label>Duración del período <input type="number" min={1} max={12} value={min} onChange={(e) => setMin(+e.target.value)} /> a <input type="number" min={1} max={12} value={max} onChange={(e) => setMax(+e.target.value)} /> semanas</label>
          <label>Semilla <input type="number" value={seed} onChange={(e) => setSeed(+e.target.value)} /></label>
          {running ? <button className="danger" onClick={stop}>Detener</button> : <button className="primary" disabled={min < 1 || max < min} onClick={run}>Optimizar</button>}
        </div>
        {progress && running && (
          <div style={{ marginTop: 10 }}>
            <div className="progress"><div style={{ width: `${(100 * progress.i) / progress.total}%` }} /></div>
            <span className="muted">{progress.i.toLocaleString("es-SV")} / {progress.total.toLocaleString("es-SV")} iteraciones</span>
          </div>
        )}
        {error && <p className="err">{error}</p>}
      </div>

      {result && (
        <div className={`hero ${better ? "pass" : "info"}`}>
          <div className="hero-title">{better ? "Se encontró un plan mejor" : "No se encontró una mejora con esta configuración"}</div>
          <div className="hero-sub">
            {(resultGoal === "weekends" || resultGoal === "workdays") && <>Incumplimientos {result.baseline.errors} → <b>{result.best.errors}</b> · semanas sin día libre de fin de semana {result.baseline.weekendWeeks} → <b>{result.best.weekendWeeks}</b> · días consecutivos de trabajo {result.baseline.workDays} → <b>{result.best.workDays}</b><br /></>}
            Puntuación de equidad {result.baseline.score} → <b>{result.best.score}</b> · repeticiones del mismo asueto {result.baseline.repeats} → <b>{result.best.repeats}</b> · racha máxima {result.baseline.maxStreak} → <b>{result.best.maxStreak}</b> · noches del 24 y 31 de diciembre por el mismo grupo {result.baseline.both2431} → <b>{result.best.both2431}</b>
          </div>
          <div style={{ marginTop: 10 }}>
            <button className="primary" onClick={() => onCreate({ ...result.proposal, name: `${proposal.name} (períodos optimizados)`, id: `${proposal.id}-opt` })}>Guardar como propuesta nueva</button>
            <span className="muted" style={{ marginLeft: 10 }}>Períodos (semanas): {result.lengths.slice(0, 24).join(", ")}{result.lengths.length > 24 ? ` … (${result.lengths.length} períodos)` : ""}</span>
          </div>
          <p className="muted" style={{ marginTop: 8 }}>El plan inicial se ajusta a los límites de duración seleccionados antes de comparar. Guarda el resultado como propuesta nueva y revisa sus reglas y compensaciones.</p>
        </div>
      )}
    </div>
  );
}
