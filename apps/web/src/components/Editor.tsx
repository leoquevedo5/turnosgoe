import { useMemo, useState } from "react";
import { DEFAULT_SHIFT_TYPES, defaultLineStep, groupList, lineOffsets, lineWeekCodes, validateProposal, type HandoverPolicy, type LineConfig, type Proposal, type StintPlan } from "@rotation/engine";

const CYCLE: Record<string, string> = { D: "N", N: "A", A: "L", L: "D", O: "D" };
const DAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

/** One line week as 7 codes ("A" is shorthand for AAAAALL). */
const expandWeek = (w: string) => lineWeekCodes(w).map((c) => c || "L").join("");

/**
 * The line generator: ONE sequence of P weeks; every group walks it from its own week offset.
 * Coverage is judged on the generated calendar, so there is no per-column D/N count here.
 */
function LineCard({ p, set, coverage, errors }: { p: Proposal; set: (patch: Partial<Proposal>) => void; coverage: string[]; errors: string[] }) {
  const line = p.line as LineConfig;
  const [text, setText] = useState(() => line.weeks.join("\n"));
  const groups = groupList(p);
  const P = line.weeks.length;
  const setLine = (patch: Partial<LineConfig>) => set({ line: { ...line, ...patch } });
  const setWeeks = (weeks: string[]) => {
    setText(weeks.join("\n"));
    setLine({ weeks });
  };
  const onText = (t: string) => {
    setText(t);
    setLine({ weeks: t.split(/\r?\n/).map((x) => x.trim().toUpperCase()).filter(Boolean) });
  };
  const eff = useMemo(() => (errors.length === 0 && P > 0 ? lineOffsets(p) : null), [p, errors.length, P]);
  const step = defaultLineStep(line, groups.length);
  const cellClick = (w: number, c: number) => {
    const codes = expandWeek(line.weeks[w]).split("");
    codes[c] = CYCLE[codes[c]] ?? "D";
    const next = [...line.weeks];
    next[w] = codes.join("");
    setWeeks(next);
  };
  const defaultPos = (g: string) => {
    const order = (p.admin.order ?? groups.join("")).split("");
    const pos = order.indexOf(g);
    return ((pos >= 0 ? pos : groups.indexOf(g)) * step) % Math.max(1, P);
  };

  return (
    <div className="card">
      <h2>Secuencia de {P} semanas, con una posición inicial por grupo</h2>
      <p className="muted">
        El grupo g hace la semana (w + posición) mod {P || "P"} durante la semana w. Cada semana tiene 7 códigos (D N A L), o <b>A</b> para una semana administrativa (AAAAALL).
        La cobertura se comprueba en el calendario generado durante un ciclo completo, por lo que una columna puede tener cualquier cantidad de D o N.
      </p>
      <div className="line-editor">
        <div>
          <table className="grid">
            <thead><tr><th>#</th>{DAYS.map((d) => <th key={d}>{d}</th>)}<th /></tr></thead>
            <tbody>
              {line.weeks.map((w, i) => (
                <tr key={i}>
                  <th>{i + 1}</th>
                  {expandWeek(w).split("").map((ch, c) => (
                    <td key={c}><button className={`c-${ch}`} onClick={() => cellClick(i, c)}>{ch}</button></td>
                  ))}
                  <td><button className="danger" title="Eliminar semana" onClick={() => setWeeks(line.weeks.filter((_, k) => k !== i))}>✕</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <button style={{ marginTop: 6 }} onClick={() => setWeeks([...line.weeks, "LLLLLLL"])}>+ Añadir semana</button>
          <button style={{ marginTop: 6, marginLeft: 6 }} onClick={() => setWeeks([...line.weeks, "A"])}>+ Añadir semana administrativa</button>
        </div>
        <label className="field" style={{ display: "block" }}>
          <span style={{ display: "block", width: "auto", marginBottom: 4 }}>Pega la secuencia (una semana por línea)</span>
          <textarea rows={Math.min(14, Math.max(6, P))} style={{ width: 230, fontFamily: "monospace" }} value={text} onChange={(e) => onText(e.target.value)} spellCheck={false} />
          <span className="muted" style={{ width: "auto", display: "block" }}>{P} semanas. 7 códigos por línea o A para una semana administrativa.</span>
        </label>
      </div>

      <h3 style={{ marginTop: 12 }}>Dónde comienza cada grupo</h3>
      <div className="field">
        <span>Separación</span>
        <input type="number" min={1} placeholder={String(step)} value={line.stintLength ?? ""} onChange={(e) => setLine({ stintLength: e.target.value ? Math.max(1, +e.target.value) : undefined })} />
        <span className="muted" style={{ width: "auto" }}>semanas entre grupos; vacío = {step} (primera secuencia administrativa o P ÷ grupos). Posición predeterminada = lugar en el orden administrativo × separación.</span>
      </div>
      <div className="field">
        <span>Orden administrativo</span>
        <input value={p.admin.order ?? groups.join("")} onChange={(e) => set({ admin: { ...p.admin, order: e.target.value.toUpperCase().replace(/[^A-Z]/g, "") } })} />
      </div>
      <div className="field">
        <span>Posiciones iniciales (semanas)</span>
        {groups.map((g) => (
          <label key={g} style={{ marginRight: 10 }}>
            <b>{g}</b>{" "}
            <input type="number" style={{ width: 56 }} placeholder={String(defaultPos(g))} value={line.offsets?.[g] ?? ""} onChange={(e) => {
              const offsets = { ...(line.offsets ?? {}) };
              if (e.target.value === "") delete offsets[g]; else offsets[g] = Math.trunc(+e.target.value);
              setLine({ offsets: Object.keys(offsets).length ? offsets : undefined });
            }} />
          </label>
        ))}
        <button onClick={() => setLine({ offsets: undefined })} disabled={!line.offsets}>Restablecer valores</button>
      </div>
      {eff && <p className="muted">En uso: {groups.map((g) => `${g} = ${eff[g]}`).join(" · ")}</p>}
      <p className="muted">Las semanas administrativas proceden de las semanas A de la secuencia; el grupo que las realiza cubre administrativo y el cambio ocurre el lunes siguiente.</p>

      <div style={{ marginTop: 8 }}>
        {errors.length === 0 && coverage.length === 0 && P > 0 && <span className="ok">✓ Cobertura correcta: cada día del ciclo de {P} semanas tiene exactamente un D y un N.</span>}
        {coverage.map((e) => <div className="err" key={e}>✗ {e}</div>)}
        {errors.map((e) => <div className="err" key={e}>✗ {e}</div>)}
      </div>
    </div>
  );
}

export function Editor({ p, onChange, isSeed }: { p: Proposal; onChange: (p: Proposal) => void; isSeed: boolean }) {
  const v = useMemo(() => validateProposal(p), [p]);
  const groups = typeof p.groups === "string" ? p.groups : p.groups.join("");
  const set = (patch: Partial<Proposal>) => onChange({ ...p, ...patch });
  const setAdmin = (patch: Partial<Proposal["admin"]>) => set({ admin: { ...p.admin, ...patch } });
  const st = (t: "D" | "N" | "A") => ({ ...DEFAULT_SHIFT_TYPES[t], ...(p.shiftTypes?.[t] ?? {}) });
  const setType = (t: "D" | "N" | "A", patch: Record<string, unknown>) => set({ shiftTypes: { ...p.shiftTypes, [t]: { ...st(t), ...patch } } });
  const stints: StintPlan = p.admin.stints ?? { type: "fixed", first: 4, length: 4 };

  const cell = (r: number, c: number) => {
    const rows = p.rows.map((x) => x.split(""));
    rows[r][c] = CYCLE[rows[r][c]] ?? "D";
    set({ rows: rows.map((x) => x.join("")) });
  };
  const colCount = (c: number, code: string) => p.rows.filter((r) => r[c] === code).length;

  return (
    <div>
      {isSeed && <p className="warn">Esta es una propuesta predeterminada. Al editarla se guardará una copia entre tus propuestas.</p>}
      <div className="card">
        <h2>Propuesta</h2>
        <label className="field"><span>Nombre</span><input style={{ width: 320 }} value={p.name} onChange={(e) => set({ name: e.target.value })} /></label>
        <label className="field"><span>Notas</span><textarea rows={2} style={{ width: 420 }} value={p.notes ?? ""} onChange={(e) => set({ notes: e.target.value })} /></label>
        <label className="field"><span>Grupos</span><input value={groups} onChange={(e) => set({ groups: e.target.value.toUpperCase().replace(/[^A-Z]/g, "") })} /><span className="muted" style={{ width: "auto" }}>por ejemplo, ABCDE o ABCDEF</span></label>
        <label className="field"><span>Fecha de inicio (lunes)</span><input type="date" value={p.startDate ?? "2027-01-04"} onChange={(e) => set({ startDate: e.target.value })} /></label>
      </div>

      <div className="card">
        <h2>Tipos de turno</h2>
        {(["D", "N", "A"] as const).map((t) => (
          <div className="field" key={t}>
            <span><span className={`pill c-${t}`}>{t}</span> {t === "D" ? "Día" : t === "N" ? "Noche" : "Administrativo"}</span>
            inicio <input type="time" value={st(t).start} onChange={(e) => setType(t, { start: e.target.value })} />
            horas contadas <input type="number" step={0.5} value={st(t).hours} onChange={(e) => setType(t, { hours: +e.target.value })} />
            {t === "A" && <>duración total <input type="number" step={0.5} value={st("A").span ?? 9} onChange={(e) => setType("A", { span: +e.target.value })} /></>}
          </div>
        ))}
        <button onClick={() => set({ shiftTypes: undefined })}>Restablecer turnos de 12 h</button>
        <button style={{ marginLeft: 6 }} onClick={() => set({ shiftTypes: { D: { start: "08:00", hours: 8 }, N: { start: "16:00", hours: 16 } } })}>Usar turno actual de 8 h / 16 h</button>
      </div>

      <div className="card">
        <h2>Modelo de rotación</h2>
        <div className="seg">
          <button className={!p.line ? "on" : ""} onClick={() => p.line && set({ line: undefined, rows: p.line.weeks.map(expandWeek) })}>Patrón semanal (filas)</button>
          <button className={p.line ? "on" : ""} onClick={() => !p.line && set({
            // rows become the weeks of the line; with a separate admin group, one "A" week is appended so that
            // each group takes its turn (spacing 1). Offsets default to the position in the admin order.
            line: {
              weeks: p.rows.length ? [...p.rows, ...(p.admin.enabled && !p.admin.embedded ? ["A"] : [])] : ["DDDDLLL", "LLLLDDD"],
              stintLength: p.admin.enabled && !p.admin.embedded && p.rows.length ? 1 : undefined,
              offsets: !p.admin.enabled && p.rows.length ? Object.fromEntries(groups.split("").map((g, i) => [g, i])) : undefined,
            },
            rows: [],
          })}>Secuencia (P semanas y posiciones)</button>
        </div>
        <p className="muted" style={{ marginTop: 6 }}>{p.line ? "Una secuencia larga; la cobertura se comprueba en el calendario generado." : "Una fila por grupo rotativo; cada columna necesita exactamente un D y un N."}</p>
      </div>

      {p.line ? <LineCard p={p} set={set} coverage={v.coverage} errors={v.errors} /> : (
      <div className="card">
        <h2>Filas del patrón (lunes a domingo): pulsa una casilla para cambiar D / N / A / L</h2>
        <p className="muted">La posición s en la semana w utiliza la fila (w + s) mod R. L y O se calculan de nuevo según las horas trabajadas.</p>
        <table className="grid">
          <thead><tr><th />{DAYS.map((d) => <th key={d}>{d}</th>)}<th /></tr></thead>
          <tbody>
            {p.rows.map((row, r) => (
              <tr key={r}>
                <th>{r + 1}</th>
                {row.split("").map((ch, c) => (
                  <td key={c}><button className={`c-${ch}`} onClick={() => cell(r, c)}>{ch}</button></td>
                ))}
                <td><button className="danger" title="Eliminar fila" onClick={() => set({ rows: p.rows.filter((_, i) => i !== r) })}>✕</button></td>
              </tr>
            ))}
            <tr>
              <th className="muted">D / N</th>
              {DAYS.map((_, c) => {
                const d = colCount(c, "D");
                const n = colCount(c, "N");
                return <td key={c} className={d === 1 && n === 1 ? "ok" : "err"} style={{ textAlign: "center", fontSize: 12 }}>{d} / {n}</td>;
              })}
              <td />
            </tr>
          </tbody>
        </table>
        <button style={{ marginTop: 6 }} onClick={() => set({ rows: [...p.rows, "LLLLLLL"] })}>+ Añadir fila</button>
        <div style={{ marginTop: 8 }}>
          {v.coverage.length === 0 && p.rows.length > 0 ? <span className="ok">✓ Cobertura correcta: cada columna tiene exactamente un D y un N.</span> : v.coverage.map((e) => <div className="err" key={e}>✗ {e}</div>)}
          {v.errors.map((e) => <div className="err" key={e}>✗ {e}</div>)}
        </div>
      </div>
      )}

      <div className="card">
        <h2>Grupo administrativo</h2>
        <label className="field"><span>Grupo administrativo</span><label><input type="checkbox" checked={p.admin.enabled} onChange={(e) => setAdmin({ enabled: e.target.checked })} /> un grupo sale de la rotación para cubrir administrativo</label></label>
        <label className="field"><span>Administrativo integrado</span><label><input type="checkbox" checked={!!p.admin.embedded} onChange={(e) => setAdmin({ embedded: e.target.checked })} /> todos los grupos rotan; los códigos A están en las filas</label></label>
        {p.admin.enabled && !p.admin.embedded && !p.line && (
          <>
            <label className="field"><span>Orden administrativo</span><input value={p.admin.order ?? groups} onChange={(e) => setAdmin({ order: e.target.value.toUpperCase().replace(/[^A-Z]/g, "") })} /><span className="muted" style={{ width: "auto" }}>cíclico; para 6 grupos se añade F al final (suposición)</span></label>
            <label className="field"><span>Administrativo inicial</span>
              <select value={p.initialAdmin ?? (p.admin.order ?? groups)[0]} onChange={(e) => set({ initialAdmin: e.target.value })}>
                {groups.split("").map((g) => <option key={g}>{g}</option>)}
              </select>
            </label>
            <label className="field"><span>Política de relevo</span>
              <select value={p.admin.handover ?? "skipMondayAfterNight"} onChange={(e) => setAdmin({ handover: e.target.value as HandoverPolicy })}>
                <option value="skipMondayAfterNight">Después de una noche de domingo, administrativo empieza el martes</option>
                <option value="returningCoversSunday">El grupo que regresa cubre el turno de domingo del saliente</option>
              </select>
            </label>
            <div className="field"><span>Plan de períodos</span>
              <select value={stints.type} onChange={(e) => {
                const t = e.target.value;
                setAdmin({
                  stints:
                    t === "fixed" ? { type: "fixed", first: 4, length: 4 }
                    : t === "monthly" ? { type: "monthly", day: 1 }
                    : t === "dates" ? { type: "dates", dates: [] }
                    : { type: t as "list" | "periodic", lengths: [4, 4] },
                });
              }}>
                <option value="fixed">fijo (primer cambio y luego cada k semanas)</option>
                <option value="list">lista (se repite la última duración)</option>
                <option value="periodic">periódico (se repite la lista)</option>
                <option value="monthly">día del mes (por ejemplo, el 1)</option>
                <option value="dates">lista de fechas</option>
              </select>
              {stints.type === "fixed" ? (
                <>
                  primer cambio <input type="number" min={1} value={stints.first} onChange={(e) => setAdmin({ stints: { ...stints, first: Math.max(1, +e.target.value) } })} />
                  cada <input type="number" min={1} value={stints.length} onChange={(e) => setAdmin({ stints: { ...stints, length: Math.max(1, +e.target.value) } })} /> semanas
                </>
              ) : stints.type === "monthly" ? (
                <>
                  el día <input type="number" min={1} max={31} value={stints.day} onChange={(e) => setAdmin({ stints: { ...stints, day: Math.min(31, Math.max(1, +e.target.value || 1)) } })} />
                  cada <input type="number" min={1} value={stints.everyMonths ?? 1} onChange={(e) => setAdmin({ stints: { ...stints, everyMonths: Math.max(1, +e.target.value || 1) } })} /> mes(es)
                  desde <input type="date" value={stints.first ?? ""} onChange={(e) => setAdmin({ stints: { ...stints, first: e.target.value || undefined } })} />
                </>
              ) : stints.type === "dates" ? (
                <textarea rows={3} style={{ width: 240 }} placeholder="2027-02-01, 2027-03-01 …" value={stints.dates.join(", ")}
                  onChange={(e) => setAdmin({ stints: { type: "dates", dates: e.target.value.split(/[\s,;]+/).filter(Boolean) } })} />
              ) : (
                <input style={{ width: 240 }} value={stints.lengths.join(",")} onChange={(e) => setAdmin({ stints: { ...stints, lengths: e.target.value.split(",").map((x) => +x).filter((x) => x > 0) } as StintPlan })} />
              )}
            </div>
            {(stints.type === "monthly" || stints.type === "dates") && (
              <p className="muted">Los cambios ocurren en fechas concretas y pueden caer entre semana. Después de una noche, el grupo administrativo entrante comienza al día siguiente (ver informe de relevos).</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
