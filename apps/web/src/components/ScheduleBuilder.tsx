import { useMemo, useState } from "react";
import { DEFAULT_SHIFT_TYPES, dayNum, generateSchedule, isoOf, isMonday, type Proposal, type ShiftCode, type ShiftTypeDef } from "@rotation/engine";
import "./ScheduleBuilder.css";

const DAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const TYPES: { code: ShiftCode; name: string }[] = [
  { code: "D", name: "Día" }, { code: "N", name: "Noche" }, { code: "A", name: "Administrativo" },
];
const LABELS: Record<string, string> = { D: "Día", N: "Noche", A: "Administrativo", L: "Sin turno", O: "Salida de noche" };
const STEPS = ["Datos", "Turnos", "Patrón", "Revisión"];

function groupsOf(p: Proposal): string[] {
  return typeof p.groups === "string" ? p.groups.split("") : p.groups;
}

function resizeRows(rows: string[], groups: number, admin: boolean): string[] {
  const count = Math.max(0, groups - (admin ? 1 : 0));
  return Array.from({ length: count }, (_, i) => rows[i] ?? "LLLLLLL");
}

function groupSlots(p: Proposal): Record<string, number> {
  const groups = groupsOf(p).filter((g) => !(p.admin.enabled && !p.admin.embedded && g === (p.initialAdmin ?? p.admin.order?.[0] ?? groupsOf(p)[0])));
  return Object.fromEntries(groups.map((g, i) => [g, p.initialSlots?.[g] ?? i]));
}

function validDate(date: string): boolean {
  try { return /^\d{4}-\d{2}-\d{2}$/.test(date) && isoOf(dayNum(date)) === date && isMonday(dayNum(date)); }
  catch { return false; }
}

function issues(p: Proposal): string[] {
  const out: string[] = [];
  const groups = groupsOf(p);
  const admin = p.admin.enabled && !p.admin.embedded;
  if (!p.name.trim()) out.push("Escribe un nombre para el horario.");
  if (groups.length < 2 || new Set(groups).size !== groups.length) out.push("Escribe al menos dos letras de grupo diferentes, sin repetir.");
  if (!validDate(p.startDate ?? "2027-01-04")) out.push("La fecha de inicio debe ser un lunes válido.");
  if (p.rows.length !== groups.length - (admin ? 1 : 0) || !p.rows.length || p.rows.some((row) => !/^[DNALO]{7}$/.test(row))) out.push("Debe haber una fila de siete días por cada grupo que rota.");
  if (admin) {
    const order = p.admin.order ?? groups.join("");
    if (order.length !== groups.length || new Set(order).size !== groups.length || [...order].some((g) => !groups.includes(g))) out.push("El orden administrativo debe contener cada grupo exactamente una vez.");
    if (!groups.includes(p.initialAdmin ?? p.admin.order?.[0] ?? groups[0])) out.push("El grupo administrativo inicial debe estar en la lista de grupos.");
    const st = p.admin.stints;
    if (!st || st.type !== "fixed" || !Number.isInteger(st.first) || st.first < 1 || !Number.isInteger(st.length) || st.length < 1) out.push("La duración del período administrativo debe ser un número entero mayor que cero.");
  }
  for (const { code, name } of TYPES) {
    const t = { ...DEFAULT_SHIFT_TYPES[code], ...p.shiftTypes?.[code] };
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t.start) || !Number.isFinite(t.hours) || t.hours <= 0 || t.hours > 24 || (t.span !== undefined && (!Number.isFinite(t.span) || t.span < t.hours || t.span > 24))) out.push(`Revisa la hora y duración del turno ${name.toLowerCase()} (máximo 24 horas).`);
  }
  const slots = Object.values(groupSlots(p));
  if (slots.some((s) => !Number.isInteger(s) || s < 0 || s >= p.rows.length) || new Set(slots).size !== slots.length) out.push("Cada grupo que rota debe comenzar en una fila distinta.");
  return out;
}

/** A draft editor for weekly-pattern proposals. It never mutates the source until Guardar is pressed. */
export function ScheduleBuilder({ proposal, onSave, onCancel }: { proposal: Proposal; onSave: (proposal: Proposal) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState<Proposal>(() => structuredClone(proposal));
  const [step, setStep] = useState(0);
  const [paint, setPaint] = useState("D");
  const [showErrors, setShowErrors] = useState(false);
  const groups = groupsOf(draft);
  const separateAdmin = draft.admin.enabled && !draft.admin.embedded;
  const errors = useMemo(() => issues(draft), [draft]);
  const coverageByDay = useMemo(() => DAYS.map((day, i) => {
    const d = draft.rows.filter((row) => row[i] === "D").length;
    const n = draft.rows.filter((row) => row[i] === "N").length;
    return { day, d, n, conflict: d !== 1 || n !== 1 };
  }), [draft.rows]);
  const coverage = coverageByDay.filter((item) => item.conflict);
  const preview = useMemo(() => {
    if (errors.length) return null;
    try { return generateSchedule(draft, isoOf(dayNum(draft.startDate ?? "2027-01-04") + 13)); }
    catch { return null; }
  }, [draft, errors]);
  const set = (patch: Partial<Proposal>) => setDraft((p) => ({ ...p, ...patch }));
  const setShift = (code: ShiftCode, patch: Partial<ShiftTypeDef>) => setDraft((p) => ({ ...p, shiftTypes: { ...p.shiftTypes, [code]: { ...DEFAULT_SHIFT_TYPES[code], ...p.shiftTypes?.[code], ...patch } } }));
  const setGroups = (value: string) => {
    const nextGroups = value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 12);
    setDraft((p) => ({ ...p, groups: nextGroups, rows: resizeRows(p.rows, nextGroups.length, p.admin.enabled && !p.admin.embedded), initialSlots: undefined, initialAdmin: nextGroups.includes(p.initialAdmin ?? "") ? p.initialAdmin : nextGroups[0], admin: { ...p.admin, order: nextGroups } }));
  };
  const setSeparateAdmin = (enabled: boolean) => setDraft((p) => ({ ...p, rows: resizeRows(p.rows, groupsOf(p).length, enabled), initialSlots: undefined, initialAdmin: enabled ? (p.initialAdmin ?? groupsOf(p)[0]) : undefined, admin: { ...p.admin, enabled, embedded: false, order: p.admin.order ?? groupsOf(p).join(""), stints: p.admin.stints?.type === "fixed" ? p.admin.stints : { type: "fixed", first: 4, length: 4 }, handover: p.admin.handover ?? "skipMondayAfterNight" } }));
  const setCell = (row: number, col: number, code = paint) => setDraft((p) => ({ ...p, rows: p.rows.map((v, i) => i === row ? `${v.slice(0, col)}${code}${v.slice(col + 1)}` : v) }));
  const focusCell = (table: HTMLTableElement | null, row: number, col: number) => {
    table?.querySelector<HTMLInputElement>(`input[data-row="${row}"][data-col="${col}"]`)?.focus();
  };
  const assignSlot = (group: string, slot: number) => {
    const slots = groupSlots(draft);
    const previous = slots[group];
    const other = Object.keys(slots).find((g) => g !== group && slots[g] === slot);
    slots[group] = slot;
    if (other) slots[other] = previous;
    set({ initialSlots: slots });
  };
  const slots = groupSlots(draft);
  const stint = draft.admin.stints?.type === "fixed" ? draft.admin.stints : { type: "fixed" as const, first: 4, length: 4 };

  return <section className="schedule-builder" aria-labelledby="builder-title">
    <header className="builder-heading">
      <div><p className="builder-eyebrow">CREAR HORARIO</p><h1 id="builder-title">Constructor de rotaciones</h1><p>Diseña un patrón semanal y revisa el calendario antes de guardarlo.</p></div>
      <button type="button" onClick={onCancel}>Cancelar</button>
    </header>
    <nav className="builder-steps" aria-label="Pasos del constructor">
      {STEPS.map((name, i) => <button type="button" key={name} onClick={() => setStep(i)} aria-current={i === step ? "step" : undefined}><span>{i + 1}</span> {name}</button>)}
    </nav>

    {step === 0 && <div className="builder-card">
      <h2>Cuéntanos sobre el horario</h2><p>Usa una letra distinta para identificar cada grupo.</p>
      <div className="builder-fields">
        <label>Nombre del horario<input value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder="Ej. Turnos de operación" /></label>
        <label>Grupos<input value={groups.join("")} onChange={(e) => setGroups(e.target.value)} placeholder="ABCDE" autoCapitalize="characters" /><small>Por ejemplo, ABCDE representa cinco grupos. Al cambiar los grupos se ajustan las filas del patrón y el orden inicial.</small></label>
        <label>Primer lunes<input type="date" value={draft.startDate ?? "2027-01-04"} onChange={(e) => set({ startDate: e.target.value })} /><small>El patrón empieza esta semana y se repite a partir de ella.</small></label>
        <label>Notas (opcional)<textarea rows={3} value={draft.notes ?? ""} onChange={(e) => set({ notes: e.target.value })} /></label>
      </div>
    </div>}

    {step === 1 && <div className="builder-card"><h2>Define los turnos</h2><p>Indica la hora de inicio y las horas que cuentan como trabajo.</p>
      <div className="builder-shifts">{TYPES.map(({ code, name }) => {
        const t = { ...DEFAULT_SHIFT_TYPES[code], ...draft.shiftTypes?.[code] };
        return <fieldset key={code}><legend><span className={`builder-code code-${code}`}>{code}</span> {name}</legend>
          <label>Inicio<input type="time" value={t.start} onChange={(e) => setShift(code, { start: e.target.value })} /></label>
          <label>Horas contadas<input type="number" min="0.5" max="24" step="0.5" value={t.hours} onChange={(e) => setShift(code, { hours: Number(e.target.value) })} /></label>
          {code === "A" && <label>Duración total, incluidas pausas<input type="number" min="0.5" max="24" step="0.5" value={t.span ?? t.hours} onChange={(e) => setShift(code, { span: Number(e.target.value) })} /></label>}
        </fieldset>;
      })}</div><p className="builder-hint">Los turnos que terminan después de medianoche cuentan también en el día siguiente.</p>
    </div>}

    {step === 2 && <div className="builder-card"><h2>Construye el patrón semanal</h2>
      <p>Cada fila es una posición de la rotación, no un grupo fijo. Cada semana los grupos avanzan a la siguiente fila.</p>
      <label className="builder-checkbox"><input type="checkbox" checked={separateAdmin} onChange={(e) => setSeparateAdmin(e.target.checked)} /> Hay un grupo fuera de la rotación en administrativo</label>
      <p>Elige un tipo y toca una casilla para asignarlo, o escribe D, N, A, L u O en la tabla. Usa las flechas para moverte entre casillas.</p>
      <div className="builder-palette" role="group" aria-label="Tipo de turno seleccionado">{["D", "N", "A", "L", "O"].map((c) => <button type="button" className={paint === c ? "selected" : ""} aria-pressed={paint === c} key={c} onClick={() => setPaint(c)}><span className={`builder-code code-${c}`}>{c}</span> {LABELS[c]}</button>)}</div>
      <div className="builder-table-wrap"><table className="builder-table builder-pattern"><thead><tr><th scope="col">Fila</th>{coverageByDay.map(({ day, d, n, conflict }, j) => <th scope="col" key={day} className={conflict ? "coverage-conflict" : ""}>
        <span>{day}{conflict && <span className="coverage-icon" aria-hidden="true"> !</span>}</span>
        <small id={`builder-coverage-${j}`} className="coverage-counts"><span className={d !== 1 ? "coverage-count-conflict" : ""}>D {d}/1</span><span className={n !== 1 ? "coverage-count-conflict" : ""}>N {n}/1</span></small>
      </th>)}</tr></thead>
        <tbody>{draft.rows.map((row, i) => <tr key={i}><th scope="row">{i + 1}</th>{[...row].map((c, j) => {
          const day = coverageByDay[j];
          const duplicate = (c === "D" && day.d > 1) || (c === "N" && day.n > 1);
          return <td key={j} className={day.conflict ? "coverage-conflict" : ""}><input type="text" inputMode="text" autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={1} data-row={i} data-col={j} className={`builder-cell code-${c}${duplicate ? " coverage-duplicate" : ""}`} value={c}
            aria-label={`Fila ${i + 1}, ${DAYS[j]}: ${LABELS[c] ?? c}${duplicate ? ", turno duplicado" : ""}. Escribe un código o toca para asignar ${LABELS[paint]}.`}
            aria-describedby={`builder-coverage-${j}`} title={`${LABELS[c] ?? c}${duplicate ? " · turno duplicado" : ""}; toca para asignar ${LABELS[paint]} o escribe un código`}
            onFocus={(e) => e.currentTarget.select()}
            onClick={(e) => {
              const input = e.currentTarget;
              setCell(i, j);
              input.select();
              // A palette change can replace the controlled value during React's render and
              // move the caret to the end. Reselect it for the mobile keyboard after that render.
              requestAnimationFrame(() => { if (document.activeElement === input) input.select(); });
            }}
            onChange={(e) => {
              const code = e.currentTarget.value.toUpperCase();
              if (!/^[DNALO]$/.test(code)) { e.currentTarget.value = c; e.currentTarget.select(); return; }
              const table = e.currentTarget.closest("table");
              setCell(i, j, code);
              if (j < 6) focusCell(table, i, j + 1);
              else if (i + 1 < draft.rows.length) focusCell(table, i + 1, 0);
            }}
            onKeyDown={(e) => {
              if (!e.ctrlKey && !e.metaKey && !e.altKey && /^[DNALO]$/i.test(e.key)) {
                e.preventDefault();
                const table = e.currentTarget.closest("table");
                setCell(i, j, e.key.toUpperCase());
                if (j < 6) focusCell(table, i, j + 1);
                else if (i + 1 < draft.rows.length) focusCell(table, i + 1, 0);
                return;
              }
              const move: Record<string, [number, number]> = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
              const delta = move[e.key];
              if (!delta) return;
              e.preventDefault();
              focusCell(e.currentTarget.closest("table"), i + delta[0], j + delta[1]);
            }}
          /></td>;
        })}</tr>)}</tbody></table></div>
      <p className="builder-hint">L y O indican que no empieza un turno; escribir O es solo una referencia y no crea horas trabajadas. El calendario calcula O cuando un turno anterior continúa después de medianoche y L cuando no hay horas trabajadas.</p>
      <div className={coverage.length ? "builder-notice warning" : "builder-notice success"} role="status">{coverage.length ? <><strong>Cobertura del patrón por revisar</strong><p>Las columnas resaltadas tienen turnos faltantes o repetidos. El borde rojo señala los turnos duplicados.</p><ul>{coverage.map(({ day, d, n }) => <li key={day}>{day}: {d} de día y {n} de noche (se necesita uno de cada uno).</li>)}</ul></> : "La cobertura del patrón tiene un turno de día y uno de noche cada día."}<p>Estos conteos corresponden al patrón; revisa también el calendario generado y sus relevos.</p></div>
    </div>}

    {step === 3 && <div className="builder-card"><h2>Revisa y guarda</h2>
      {separateAdmin && <fieldset className="builder-admin"><legend>Administración</legend><div className="builder-fields">
        <label>Orden de grupos<input value={draft.admin.order ?? groups.join("")} onChange={(e) => set({ admin: { ...draft.admin, order: e.target.value.toUpperCase().replace(/[^A-Z]/g, "") } })} /><small>Escribe cada grupo una vez, en el orden de entrada a administrativo.</small></label>
        <label>Grupo administrativo inicial<select value={draft.initialAdmin ?? draft.admin.order?.[0] ?? groups[0] ?? ""} onChange={(e) => set({ initialAdmin: e.target.value, initialSlots: undefined })}>{groups.map((g) => <option key={g} value={g}>{g}</option>)}</select></label>
        <label>Primer cambio después de (semanas)<input type="number" min="1" step="1" value={stint.first} onChange={(e) => set({ admin: { ...draft.admin, stints: { ...stint, first: Number(e.target.value) } } })} /></label>
        <label>Cambios siguientes cada (semanas)<input type="number" min="1" step="1" value={stint.length} onChange={(e) => set({ admin: { ...draft.admin, stints: { ...stint, length: Number(e.target.value) } } })} /></label>
        <label>Al terminar una noche de domingo<select value={draft.admin.handover ?? "skipMondayAfterNight"} onChange={(e) => set({ admin: { ...draft.admin, handover: e.target.value as "skipMondayAfterNight" | "returningCoversSunday" } })}><option value="skipMondayAfterNight">Comenzar administrativo el martes</option><option value="returningCoversSunday">El grupo que regresa cubre el domingo</option></select></label>
      </div></fieldset>}
      <fieldset className="builder-admin"><legend>Posición inicial de cada grupo</legend><p>Elige la fila que hace cada grupo durante la primera semana. Si cambias una posición, se intercambia con la anterior.</p><div className="builder-slot-list">{Object.keys(slots).map((g) => <label key={g}>Grupo {g}<select value={slots[g]} onChange={(e) => assignSlot(g, Number(e.target.value))}>{draft.rows.map((_, i) => <option key={i} value={i}>Fila {i + 1}</option>)}</select></label>)}</div></fieldset>
      {(errors.length > 0 || showErrors) && <div className={`builder-notice ${errors.length ? "warning" : "success"}`} role="status">{errors.length ? <><strong>Completa estos datos antes de guardar:</strong><ul>{errors.map((e) => <li key={e}>{e}</li>)}</ul></> : "Los datos están completos."}</div>}
      {coverage.length > 0 && <div className="builder-notice warning"><strong>Atención:</strong> la cobertura tiene {coverage.length} observaciones. Puedes guardar el horario para revisarlo con más detalle.</div>}
      {preview && <><h3>Vista previa: primeras dos semanas</h3><p>El calendario refleja las posiciones iniciales y los días posteriores a turnos nocturnos.</p><div className="builder-table-wrap"><table className="builder-table builder-preview"><thead><tr><th>Grupo</th>{Array.from({ length: 14 }, (_, i) => <th key={i}>{DAYS[i % 7]}<small>{isoOf(preview.startDay + i).slice(5)}</small></th>)}</tr></thead><tbody>{preview.groups.map((g) => <tr key={g}><th scope="row">{g}</th>{Array.from({ length: 14 }, (_, i) => <td key={i}><span className={`builder-code code-${preview.codes[g][i]}`}>{preview.codes[g][i]}</span></td>)}</tr>)}</tbody></table></div></>}
      {!preview && !errors.length && <p className="builder-notice warning">No se pudo generar la vista previa. Revisa los datos del patrón.</p>}
    </div>}

    <footer className="builder-actions"><button type="button" onClick={() => step ? setStep(step - 1) : onCancel()}>{step ? "Anterior" : "Cancelar"}</button>{step < STEPS.length - 1 ? <button type="button" className="builder-primary" onClick={() => setStep(step + 1)}>Continuar</button> : <button type="button" className="builder-primary" onClick={() => { setShowErrors(true); if (!errors.length && preview) onSave(draft); }}>Guardar horario</button>}</footer>
  </section>;
}
