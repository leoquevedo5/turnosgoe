import { useMemo, useState } from "react";
import { DEFAULT_SHIFT_TYPES, defaultLineStep, groupList, lineOffsets, lineWeekCodes, validateProposal, type HandoverPolicy, type LineConfig, type Proposal, type StintPlan } from "@rotation/engine";

const CYCLE: Record<string, string> = { D: "N", N: "A", A: "L", L: "D", O: "D" };
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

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
      <h2>Line — one {P}-week sequence, every group at its own offset</h2>
      <p className="muted">
        Group g works line week (w + offset) mod {P || "P"} in calendar week w. A week is 7 codes (D N A L) or just <b>A</b> for an admin week (AAAAALL).
        Coverage is checked on the generated calendar over one full cycle, so a column of the line may hold any number of D or N.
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
                  <td><button className="danger" title="Remove week" onClick={() => setWeeks(line.weeks.filter((_, k) => k !== i))}>✕</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <button style={{ marginTop: 6 }} onClick={() => setWeeks([...line.weeks, "LLLLLLL"])}>+ Add week</button>
          <button style={{ marginTop: 6, marginLeft: 6 }} onClick={() => setWeeks([...line.weeks, "A"])}>+ Add admin week</button>
        </div>
        <label className="field" style={{ display: "block" }}>
          <span style={{ display: "block", width: "auto", marginBottom: 4 }}>Paste the line (one week per line)</span>
          <textarea rows={Math.min(14, Math.max(6, P))} style={{ width: 230, fontFamily: "monospace" }} value={text} onChange={(e) => onText(e.target.value)} spellCheck={false} />
          <span className="muted" style={{ width: "auto", display: "block" }}>{P} weeks. 7 codes per line, or A for an admin week.</span>
        </label>
      </div>

      <h3 style={{ marginTop: 12 }}>Where each group starts</h3>
      <div className="field">
        <span>Spacing</span>
        <input type="number" min={1} placeholder={String(step)} value={line.stintLength ?? ""} onChange={(e) => setLine({ stintLength: e.target.value ? Math.max(1, +e.target.value) : undefined })} />
        <span className="muted" style={{ width: "auto" }}>weeks between groups; empty = {step} (first run of admin weeks, else P ÷ groups). Default offset = position in the admin order × spacing.</span>
      </div>
      <div className="field">
        <span>Admin order</span>
        <input value={p.admin.order ?? groups.join("")} onChange={(e) => set({ admin: { ...p.admin, order: e.target.value.toUpperCase().replace(/[^A-Z]/g, "") } })} />
      </div>
      <div className="field">
        <span>Offsets (weeks)</span>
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
        <button onClick={() => setLine({ offsets: undefined })} disabled={!line.offsets}>Reset to default</button>
      </div>
      {eff && <p className="muted">In use: {groups.map((g) => `${g} = ${eff[g]}`).join(" · ")}</p>}
      <p className="muted">Administrative weeks come straight from the A weeks of the line; the group that is on one is the admin group of that week, and the handover is on the Monday after.</p>

      <div style={{ marginTop: 8 }}>
        {errors.length === 0 && coverage.length === 0 && P > 0 && <span className="ok">✓ Calendar coverage OK: in every day of the {P}-week cycle there is exactly one D and one N.</span>}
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
      {isSeed && <p className="warn">This is a seeded proposal. Your first edit saves a copy to your own proposals.</p>}
      <div className="card">
        <h2>Proposal</h2>
        <label className="field"><span>Name</span><input style={{ width: 320 }} value={p.name} onChange={(e) => set({ name: e.target.value })} /></label>
        <label className="field"><span>Notes</span><textarea rows={2} style={{ width: 420 }} value={p.notes ?? ""} onChange={(e) => set({ notes: e.target.value })} /></label>
        <label className="field"><span>Groups</span><input value={groups} onChange={(e) => set({ groups: e.target.value.toUpperCase().replace(/[^A-Z]/g, "") })} /><span className="muted" style={{ width: "auto" }}>e.g. ABCDE or ABCDEF</span></label>
        <label className="field"><span>Start date (Monday)</span><input type="date" value={p.startDate ?? "2027-01-04"} onChange={(e) => set({ startDate: e.target.value })} /></label>
      </div>

      <div className="card">
        <h2>Shift types</h2>
        {(["D", "N", "A"] as const).map((t) => (
          <div className="field" key={t}>
            <span><span className={`pill c-${t}`}>{t}</span> {t === "D" ? "Day" : t === "N" ? "Night" : "Administrative"}</span>
            start <input type="time" value={st(t).start} onChange={(e) => setType(t, { start: e.target.value })} />
            counted hours <input type="number" step={0.5} value={st(t).hours} onChange={(e) => setType(t, { hours: +e.target.value })} />
            {t === "A" && <>clock span <input type="number" step={0.5} value={st("A").span ?? 9} onChange={(e) => setType("A", { span: +e.target.value })} /></>}
          </div>
        ))}
        <button onClick={() => set({ shiftTypes: undefined })}>Reset to the 12 h design</button>
        <button style={{ marginLeft: 6 }} onClick={() => set({ shiftTypes: { D: { start: "08:00", hours: 8 }, N: { start: "16:00", hours: 16 } } })}>Use baseline 8 h / 16 h</button>
      </div>

      <div className="card">
        <h2>Rotation model</h2>
        <div className="seg">
          <button className={!p.line ? "on" : ""} onClick={() => p.line && set({ line: undefined, rows: p.line.weeks.map(expandWeek) })}>Weekly pattern (rows)</button>
          <button className={p.line ? "on" : ""} onClick={() => !p.line && set({
            // rows become the weeks of the line; with a separate admin group, one "A" week is appended so that
            // each group takes its turn (spacing 1). Offsets default to the position in the admin order.
            line: {
              weeks: p.rows.length ? [...p.rows, ...(p.admin.enabled && !p.admin.embedded ? ["A"] : [])] : ["DDDDLLL", "LLLLDDD"],
              stintLength: p.admin.enabled && !p.admin.embedded && p.rows.length ? 1 : undefined,
              offsets: !p.admin.enabled && p.rows.length ? Object.fromEntries(groups.split("").map((g, i) => [g, i])) : undefined,
            },
            rows: [],
          })}>Line (P weeks, offsets)</button>
        </div>
        <p className="muted" style={{ marginTop: 6 }}>{p.line ? "One long sequence; coverage is checked on the generated calendar." : "One row per rotating group; every column of the rows needs exactly one D and one N."}</p>
      </div>

      {p.line ? <LineCard p={p} set={set} coverage={v.coverage} errors={v.errors} /> : (
      <div className="card">
        <h2>Pattern rows (Mon → Sun) — click a cell to cycle D / N / A / L</h2>
        <p className="muted">Rotation slot s on calendar week w does row (w + s) mod R. L and O are recomputed from worked hours.</p>
        <table className="grid">
          <thead><tr><th />{DAYS.map((d) => <th key={d}>{d}</th>)}<th /></tr></thead>
          <tbody>
            {p.rows.map((row, r) => (
              <tr key={r}>
                <th>{r + 1}</th>
                {row.split("").map((ch, c) => (
                  <td key={c}><button className={`c-${ch}`} onClick={() => cell(r, c)}>{ch}</button></td>
                ))}
                <td><button className="danger" title="Remove row" onClick={() => set({ rows: p.rows.filter((_, i) => i !== r) })}>✕</button></td>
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
        <button style={{ marginTop: 6 }} onClick={() => set({ rows: [...p.rows, "LLLLLLL"] })}>+ Add row</button>
        <div style={{ marginTop: 8 }}>
          {v.coverage.length === 0 && p.rows.length > 0 ? <span className="ok">✓ Week-offset coverage OK: every column has exactly one D and one N.</span> : v.coverage.map((e) => <div className="err" key={e}>✗ {e}</div>)}
          {v.errors.map((e) => <div className="err" key={e}>✗ {e}</div>)}
        </div>
      </div>
      )}

      <div className="card">
        <h2>Administrative group</h2>
        <label className="field"><span>Admin group</span><label><input type="checkbox" checked={p.admin.enabled} onChange={(e) => setAdmin({ enabled: e.target.checked })} /> one group is out of the rotation on admin</label></label>
        <label className="field"><span>Embedded admin</span><label><input type="checkbox" checked={!!p.admin.embedded} onChange={(e) => setAdmin({ embedded: e.target.checked })} /> all groups rotate; A codes live inside the rows</label></label>
        {p.admin.enabled && !p.admin.embedded && !p.line && (
          <>
            <label className="field"><span>Admin order</span><input value={p.admin.order ?? groups} onChange={(e) => setAdmin({ order: e.target.value.toUpperCase().replace(/[^A-Z]/g, "") })} /><span className="muted" style={{ width: "auto" }}>cyclic; F is appended at the end for 6 groups (assumption)</span></label>
            <label className="field"><span>Initial admin</span>
              <select value={p.initialAdmin ?? (p.admin.order ?? groups)[0]} onChange={(e) => set({ initialAdmin: e.target.value })}>
                {groups.split("").map((g) => <option key={g}>{g}</option>)}
              </select>
            </label>
            <label className="field"><span>Handover policy</span>
              <select value={p.admin.handover ?? "skipMondayAfterNight"} onChange={(e) => setAdmin({ handover: e.target.value as HandoverPolicy })}>
                <option value="skipMondayAfterNight">skipMondayAfterNight: after a Sunday night, admin starts Tuesday</option>
                <option value="returningCoversSunday">returningCoversSunday: returning group works the outgoing Sunday shift</option>
              </select>
            </label>
            <div className="field"><span>Stint plan</span>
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
                <option value="fixed">fixed (first, then every k weeks)</option>
                <option value="list">list (last length repeats)</option>
                <option value="periodic">periodic (list repeats)</option>
                <option value="monthly">calendar day of the month (e.g. the 1st)</option>
                <option value="dates">list of calendar dates</option>
              </select>
              {stints.type === "fixed" ? (
                <>
                  first <input type="number" min={1} value={stints.first} onChange={(e) => setAdmin({ stints: { ...stints, first: Math.max(1, +e.target.value) } })} />
                  every <input type="number" min={1} value={stints.length} onChange={(e) => setAdmin({ stints: { ...stints, length: Math.max(1, +e.target.value) } })} /> weeks
                </>
              ) : stints.type === "monthly" ? (
                <>
                  on day <input type="number" min={1} max={31} value={stints.day} onChange={(e) => setAdmin({ stints: { ...stints, day: Math.min(31, Math.max(1, +e.target.value || 1)) } })} />
                  every <input type="number" min={1} value={stints.everyMonths ?? 1} onChange={(e) => setAdmin({ stints: { ...stints, everyMonths: Math.max(1, +e.target.value || 1) } })} /> month(s)
                  from <input type="date" value={stints.first ?? ""} onChange={(e) => setAdmin({ stints: { ...stints, first: e.target.value || undefined } })} />
                </>
              ) : stints.type === "dates" ? (
                <textarea rows={3} style={{ width: 240 }} placeholder="2027-02-01, 2027-03-01 …" value={stints.dates.join(", ")}
                  onChange={(e) => setAdmin({ stints: { type: "dates", dates: e.target.value.split(/[\s,;]+/).filter(Boolean) } })} />
              ) : (
                <input style={{ width: 240 }} value={stints.lengths.join(",")} onChange={(e) => setAdmin({ stints: { ...stints, lengths: e.target.value.split(",").map((x) => +x).filter((x) => x > 0) } as StintPlan })} />
              )}
            </div>
            {(stints.type === "monthly" || stints.type === "dates") && (
              <p className="muted">Changeovers fall on calendar dates, so they can land mid-week. After a night, the incoming admin group starts the next day (see the handover report).</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
