import { useEffect, useMemo, useState } from "react";
import { ES_DAYS, dayNum, eveHolidays, fmtEs, fmtHHMM, hhmm, isoOf, legalHolidays, mondayOf, type DayCode, type Schedule } from "@rotation/engine";
import { groupColor, GroupChip } from "./GroupChip";

const PAGE = 8;
const SHORT = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"];

function label(start: string, hours: number) {
  return `${hhmm(start) / 60}-${(hhmm(start) / 60 + hours) % 24}`;
}

export function CalendarView({ s, from, to, focus, onRelabel, disabled }: { s: Schedule; from: string; to: string; focus: string | null; onRelabel: (source: string, target: string) => void; disabled: boolean }) {
  const [mode, setMode] = useState<"hours" | "groups">("hours");
  const [source, setSource] = useState(s.groups[0]);
  const [target, setTarget] = useState(s.groups[0]);
  const [page, setPage] = useState(0);
  const first = mondayOf(Math.max(dayNum(from), s.startDay));
  const last = Math.min(dayNum(to), s.endDay);
  const weeks = useMemo(() => {
    const out: number[] = [];
    for (let m = first; m <= last; m += 7) out.push(m);
    return out;
  }, [first, last]);
  const pages = Math.max(1, Math.ceil(weeks.length / PAGE));

  useEffect(() => setPage(0), [first, last, s]);
  useEffect(() => {
    if (!focus) return;
    const i = weeks.findIndex((m) => dayNum(focus) >= m && dayNum(focus) < m + 7);
    if (i >= 0) setPage(Math.floor(i / PAGE));
  }, [focus, weeks]);

  const holidays = useMemo(() => {
    const map = new Map<number, string[]>();
    const ys = new Set<number>();
    for (const m of weeks) ys.add(+isoOf(m).slice(0, 4)), ys.add(+isoOf(m + 6).slice(0, 4));
    for (const y of ys) {
      for (const h of [...legalHolidays(y), ...eveHolidays(y)]) {
        const l = map.get(h.day) ?? [];
        l.push(`${h.name.replace(/ \(.*\)$/, "")} (${SHORT[(h.day + 3) % 7]})`);
        map.set(h.day, l);
      }
    }
    return map;
  }, [weeks]);
  const DOW = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"];
  const handovers = useMemo(() => new Map(s.meta.handovers.map((h) => [dayNum(h.date), h])), [s]);

  const dL = label(s.shiftTypes.D.start, s.shiftTypes.D.hours);
  const nL = label(s.shiftTypes.N.start, s.shiftTypes.N.hours);
  const aL = label(s.shiftTypes.A.start, s.shiftTypes.A.span ?? s.shiftTypes.A.hours);
  const letters = (code: string, day: number) => s.groups.filter((g) => s.raw[g][day - s.startDay] === code).join("");
  const focusDay = focus ? dayNum(focus) : -1;
  const hasAdmin = s.groups.some((g) => s.raw[g].includes("A"));

  const shown = weeks.slice(page * PAGE, page * PAGE + PAGE);
  return (
    <div>
      <div className="bar">
        <button disabled={page === 0} onClick={() => setPage(page - 1)}>◀</button>
        <span>
          Semanas {page * PAGE + 1}–{Math.min(weeks.length, (page + 1) * PAGE)} de {weeks.length}
        </span>
        <button disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>▶</button>
        <label>
          Página <input type="number" min={1} max={pages} value={page + 1} onChange={(e) => setPage(Math.min(pages, Math.max(1, +e.target.value || 1)) - 1)} />
        </label>
        <span style={{ flex: 1 }} />
        <label>
          Vista
          <select value={mode} onChange={(e) => setMode(e.target.value as "hours" | "groups")}>
            <option value="hours">Horario del personal de operación</option>
            <option value="groups">Por grupo (D/N/A/L/O)</option>
          </select>
        </label>
      </div>
      <div className="legend" aria-label="Colores de los grupos">Grupos: {s.groups.map((g) => <GroupChip key={g} groups={s.groups} g={g} />)}</div>
      <details className="card">
        <summary>Ajustar letras de los grupos</summary>
        <p className="muted">Si una letra del calendario corresponde a otro grupo real, cambia su letra. Las demás letras se desplazan en el mismo orden; los turnos y cambios de cada grupo se mantienen juntos.</p>
        <div className="bar">
          <label>Grupo actual <select value={source} onChange={(e) => setSource(e.target.value)}>{s.groups.map((g) => <option key={g} value={g}>{g}</option>)}</select></label>
          <label>Debe ser <select value={target} onChange={(e) => setTarget(e.target.value)}>{s.groups.map((g) => <option key={g} value={g}>{g}</option>)}</select></label>
          <button disabled={disabled || source === target} onClick={() => onRelabel(source, target)}>Guardar letras</button>
        </div>
        {disabled && <p className="muted">Guarda o descarta el borrador del editor antes de cambiar las letras.</p>}
      </details>
      {shown.map((m) => {
        const notes: string[] = [];
        for (let i = 0; i < 7; i++) for (const n of holidays.get(m + i) ?? []) notes.push(n);
        for (let i = 0; i < 7; i++) {
          const h = handovers.get(m + i);
          if (!h) continue;
          const when = i === 0 ? "" : ` (${DOW[i]} ${fmtEs(m + i)})`;
          notes.push(
            h.mondaySkipped
              ? `Cambio${when}: ${h.out} entra a administrativo al día siguiente (sale del ${nL}); ${h.in} regresa a rotación`
              : `Cambio${when}: ${h.out} entra a administrativo; ${h.in} regresa a rotación${h.sundayCoveredBy ? ` (${h.in} cubre el último día)` : ""}`,
          );
        }
        const head = (
          <tr>
            <th />
            {ES_DAYS.map((d, i) => (
              <th key={d} className={holidays.has(m + i) ? "hol" : ""}>
                {d.replace("É", "E").replace("Á", "A")}
                <div className="muted" style={{ fontWeight: 400 }}>{fmtEs(m + i)}</div>
              </th>
            ))}
            <th>Notas</th>
          </tr>
        );
        return (
          <div className="wk" key={m}>
            <table>
              <thead>{head}</thead>
              <tbody>
                {mode === "hours" ? (
                  <>
                    <HoursRow lab={dL} code="D" m={m} letters={letters} groups={s.groups} focusDay={focusDay} note={notes.join("; ")} />
                    <HoursRow lab={nL} code="N" m={m} letters={letters} groups={s.groups} focusDay={focusDay} />
                    {hasAdmin && <HoursRow lab={aL} code="A" m={m} letters={letters} groups={s.groups} focusDay={focusDay} />}
                  </>
                ) : (
                  s.groups.map((g, gi) => (
                    <tr key={g}>
                      <td className="lab"><GroupChip groups={s.groups} g={g} /></td>
                      {Array.from({ length: 7 }, (_, i) => {
                        const c = (s.codes[g][m + i - s.startDay] ?? "L") as DayCode;
                        return (
                          <td key={i} className={m + i === focusDay ? "hit" : ""}>
                            <span className="cell" style={{ background: `${groupColor(s.groups, g)}33` }}>{c}</span>
                          </td>
                        );
                      })}
                      {gi === 0 && <td className="note" rowSpan={s.groups.length}>{notes.join("; ")}</td>}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        );
      })}
      <div className="muted">
        D = {fmtHHMM(hhmm(s.shiftTypes.D.start))}, {s.shiftTypes.D.hours} h · N = {s.shiftTypes.N.start}, {s.shiftTypes.N.hours} h · A = {s.shiftTypes.A.start}, {s.shiftTypes.A.hours} h contadas · O = salida de noche · L = libre
      </div>
    </div>
  );
}

function HoursRow(props: {
  lab: string;
  code: "D" | "N" | "A";
  m: number;
  letters: (c: string, d: number) => string;
  groups: string[];
  focusDay: number;
  note?: string;
}) {
  return (
    <tr>
      <td className="lab">{props.lab}</td>
      {Array.from({ length: 7 }, (_, i) => (
        <td key={i} className={props.m + i === props.focusDay ? "hit" : ""}>
          {Array.from(props.letters(props.code, props.m + i)).map((g) => <GroupChip key={g} groups={props.groups} g={g} />)}
        </td>
      ))}
      <td className="note">{props.note ?? ""}</td>
    </tr>
  );
}
