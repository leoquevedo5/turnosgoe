import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Proposal } from "@rotation/engine";
import { LIST_PREFS_KEY, usePersisted } from "../store";

export interface SidebarProps {
  seeds: Proposal[];
  users: Proposal[];
  selected: string;
  compare: string[];
  pinned: string[];
  quick: Record<string, { errors: number }>;
  onSelect: (id: string) => void;
  onToggleCompare: (id: string) => void;
  onSetCompare: (ids: string[]) => void;
  onTogglePin: (id: string) => void;
  onDuplicate: (p: Proposal) => void;
  onDelete: (id: string) => void;
  onNew: () => void;
  onImportHelp: () => void;
  onExportAll: () => void;
  onImportLocal: () => void;
  onImportJson: (file: File) => void;
  onImportXlsx: (file: File) => void;
  onExportJson: () => void;
  message: string | null;
}

type SortKey = "default" | "name" | "name-desc" | "violations" | "violations-desc" | "groups";
type FilterKey = "all" | "mine" | "builtin" | "compare";
interface ListPrefs { sort: SortKey; filter: FilterKey }

const SORTS: [SortKey, string][] = [
  ["default", "Orden original"],
  ["name", "Nombre A–Z"],
  ["name-desc", "Nombre Z–A"],
  ["violations", "Menos incumplimientos"],
  ["violations-desc", "Más incumplimientos"],
  ["groups", "Número de grupos"],
];
const FILTERS: [FilterKey, string][] = [["all", "Todos"], ["mine", "Compartidos"], ["builtin", "Plantillas"], ["compare", "Comparación"]];
const validPrefs = (v: unknown) =>
  !!v && typeof v === "object" && SORTS.some(([k]) => k === (v as ListPrefs).sort) && FILTERS.some(([k]) => k === (v as ListPrefs).filter);

/** Lower-case and strip accents, keeping a map from each folded character back to the original index. */
function fold(s: string): { text: string; map: number[] } {
  let text = "";
  const map: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const f = s[i].normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    for (const ch of f) {
      text += ch;
      map.push(i);
    }
  }
  return { text, map };
}
const tokensOf = (q: string) => fold(q.trim()).text.split(/\s+/).filter(Boolean);
const groupCount = (p: Proposal) => (typeof p.groups === "string" ? p.groups.length : p.groups.length);
const groupLetters = (p: Proposal) => (typeof p.groups === "string" ? p.groups : p.groups.join(""));

function Highlight({ text, tokens }: { text: string; tokens: string[] }) {
  if (!tokens.length) return <>{text}</>;
  const { text: f, map } = fold(text);
  const marks = new Array<boolean>(text.length).fill(false);
  for (const t of tokens) {
    for (let at = f.indexOf(t); at >= 0; at = f.indexOf(t, at + t.length)) {
      for (let k = at; k < at + t.length; k++) marks[map[k]] = true;
    }
  }
  const out: ReactNode[] = [];
  let i = 0;
  while (i < text.length) {
    let j = i;
    while (j < text.length && marks[j] === marks[i]) j++;
    out.push(marks[i] ? <mark key={i}>{text.slice(i, j)}</mark> : text.slice(i, j));
    i = j;
  }
  return <>{out}</>;
}

const PinIcon = ({ on }: { on: boolean }) => (
  <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
    <path d="M9 3h6l-1 6 4 4H6l4-4z" />
    <path d="M12 13v8" strokeLinecap="round" />
  </svg>
);

export function Sidebar(props: SidebarProps) {
  const json = useRef<HTMLInputElement>(null);
  const xlsx = useRef<HTMLInputElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [prefs, setPrefs] = usePersisted<ListPrefs>(LIST_PREFS_KEY, { sort: "default", filter: "all" }, validPrefs);

  // "/" focuses the search box from anywhere outside a text field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      e.preventDefault();
      search.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const tokens = useMemo(() => tokensOf(query), [query]);
  const compareSet = useMemo(() => new Set(props.compare), [props.compare]);
  const pinSet = useMemo(() => new Set(props.pinned), [props.pinned]);

  const entries = useMemo(() => {
    const all = [...props.users.map((p, i) => ({ p, mine: true, order: i })), ...props.seeds.map((p, i) => ({ p, mine: false, order: props.users.length + i }))];
    const matches = (p: Proposal) => {
      if (!tokens.length) return true;
      const hay = fold([p.name, p.id, p.notes ?? "", p.status ?? "", groupLetters(p), `${groupCount(p)} groups`].join(" ")).text;
      return tokens.every((t) => hay.includes(t));
    };
    const errs = (id: string) => {
      const e = props.quick[id]?.errors;
      return e === undefined || e < 0 ? Number.POSITIVE_INFINITY : e;
    };
    const filtered = all.filter(({ p, mine }) => {
      if (prefs.filter === "mine" && !mine) return false;
      if (prefs.filter === "builtin" && mine) return false;
      if (prefs.filter === "compare" && !compareSet.has(p.id)) return false;
      return matches(p);
    });
    const byName = (a: Proposal, b: Proposal) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true });
    const cmp: Record<SortKey, (a: (typeof all)[number], b: (typeof all)[number]) => number> = {
      default: (a, b) => a.order - b.order,
      name: (a, b) => byName(a.p, b.p),
      "name-desc": (a, b) => byName(b.p, a.p),
      violations: (a, b) => errs(a.p.id) - errs(b.p.id) || byName(a.p, b.p),
      "violations-desc": (a, b) => {
        const x = errs(a.p.id), y = errs(b.p.id);
        // proposals that cannot be generated go last either way
        if (x === y) return byName(a.p, b.p);
        if (!Number.isFinite(x)) return 1;
        if (!Number.isFinite(y)) return -1;
        return y - x;
      },
      groups: (a, b) => groupCount(a.p) - groupCount(b.p) || byName(a.p, b.p),
    };
    return { total: all.length, list: filtered.sort(cmp[prefs.sort]) };
  }, [props.users, props.seeds, props.quick, tokens, prefs, compareSet]);

  const pinnedList = prefs.sort === "default"
    ? props.pinned.map((id) => entries.list.find((e) => e.p.id === id)).filter((e): e is (typeof entries.list)[number] => !!e)
    : entries.list.filter((e) => pinSet.has(e.p.id));
  const rest = entries.list.filter((e) => !pinSet.has(e.p.id));
  const shownIds = entries.list.map((e) => e.p.id);
  const notComparedShown = shownIds.filter((id) => !compareSet.has(id));

  const item = (p: Proposal, mine: boolean) => {
    const q = props.quick[p.id];
    const isPinned = pinSet.has(p.id);
    const isSel = props.selected === p.id;
    return (
      <div
        key={p.id}
        className={`prop ${isSel ? "sel" : ""}`}
        role="button"
        tabIndex={0}
        aria-current={isSel ? "true" : undefined}
        onClick={() => props.onSelect(p.id)}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); props.onSelect(p.id); }
        }}
      >
        <div className="prop-head">
          <div className="t"><Highlight text={p.name} tokens={tokens} /></div>
          <button
            className={`icon pin ${isPinned ? "on" : ""}`}
            aria-pressed={isPinned}
            aria-label={isPinned ? `Desfijar ${p.name}` : `Fijar ${p.name}`}
            title={isPinned ? "Desfijar" : "Fijar arriba"}
            onClick={(e) => { e.stopPropagation(); props.onTogglePin(p.id); }}
            onKeyDown={(e) => e.stopPropagation()}
          ><PinIcon on={isPinned} /></button>
        </div>
        <div className="prop-meta">
          {p.status && <span className={`badge ${p.status}`}>{p.status === "recommended" ? "Recomendado" : p.status === "backup" ? "Alternativa" : "Borrador"}</span>}
          {q && (q.errors < 0
            ? <span className="chip fail">✕ no se puede generar</span>
            : <span className={`chip ${q.errors ? "fail" : "pass"}`}>{q.errors ? `✕ ${q.errors} incumplimientos` : "✓ cumple reglas"}</span>)}
          <span className="m">{groupCount(p)} grupos{mine ? " · compartido" : ""}</span>
        </div>
        {p.notes && <div className="m notes" title={p.notes}><Highlight text={p.notes} tokens={tokens} /></div>}
        <div className="row" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          <label className="muted"><input type="checkbox" checked={compareSet.has(p.id)} onChange={() => props.onToggleCompare(p.id)} /> comparar</label>
          <button onClick={() => props.onDuplicate(p)}>Duplicar</button>
          {mine && <button className="danger" onClick={() => confirm(`¿Eliminar «${p.name}» para todo el equipo?`) && props.onDelete(p.id)}>Eliminar</button>}
        </div>
      </div>
    );
  };

  const section = (title: string, list: typeof entries.list) =>
    list.length > 0 && (
      <section aria-label={title}>
        <h3>{title} <span className="muted count">{list.length}</span></h3>
        {list.map(({ p, mine }) => item(p, mine))}
      </section>
    );

  return (
    <aside className="side">
      <h1>Turnos compartidos</h1>
      <div className="sub">Analiza y compara rotaciones del equipo</div>
      <div className="side-actions">
        <button className="primary" onClick={props.onNew}>+ Crear horario</button>
        <button onClick={() => json.current?.click()}>Importar JSON</button>
        <button onClick={props.onImportHelp}>Guía de JSON</button>
        <button onClick={() => xlsx.current?.click()}>Importar Excel</button>
        <button onClick={props.onExportJson}>Exportar horario</button>
        <button onClick={props.onExportAll}>Exportar todos</button>
        <button title="Solo datos guardados en este mismo sitio y navegador" onClick={props.onImportLocal}>Importar datos de este sitio</button>
        <input ref={json} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) props.onImportJson(f); e.target.value = ""; }} />
        <input ref={xlsx} type="file" accept=".xlsx,.xls" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) props.onImportXlsx(f); e.target.value = ""; }} />
      </div>
      {props.message && <p className="warn flash" role="status">{props.message}</p>}

      <div className="list-tools">
        <div className="search">
          <input
            ref={search}
            type="search"
            placeholder="Buscar horarios  ( / )"
            aria-label="Buscar horarios"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") { setQuery(""); e.currentTarget.blur(); } }}
          />
        </div>
        <div className="list-row">
          <label className="muted">Ordenar
            <select value={prefs.sort} onChange={(e) => setPrefs({ ...prefs, sort: e.target.value as SortKey })}>
              {SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
        </div>
        <div className="seg seg-sm" role="group" aria-label="Mostrar">
          {FILTERS.map(([k, l]) => (
            <button key={k} className={prefs.filter === k ? "on" : ""} aria-pressed={prefs.filter === k} onClick={() => setPrefs({ ...prefs, filter: k })}>
              {l}{k === "compare" ? ` (${props.compare.length})` : ""}
            </button>
          ))}
        </div>
        <div className="list-row muted small">
          <span>{entries.list.length === entries.total ? `${entries.total} horarios` : `${entries.list.length} de ${entries.total} visibles`}</span>
          <span style={{ flex: 1 }} />
          {notComparedShown.length > 0 && notComparedShown.length <= 12 && (
            <button className="link" onClick={() => props.onSetCompare([...props.compare, ...notComparedShown])}>Comparar visibles</button>
          )}
          {props.compare.length > 0 && <button className="link" onClick={() => props.onSetCompare([])}>Limpiar comparación</button>}
        </div>
      </div>

      {entries.list.length === 0 && (
        <div className="empty">
          <p>No hay horarios que coincidan{query ? <> con «{query}»</> : ""}{prefs.filter !== "all" ? ` en «${FILTERS.find(([k]) => k === prefs.filter)![1]}»` : ""}.</p>
          <button onClick={() => { setQuery(""); setPrefs({ ...prefs, filter: "all" }); }}>Mostrar todos</button>
        </div>
      )}
      {section("Fijados", pinnedList)}
      {prefs.sort === "default" ? (
        <>
          {section("Horarios compartidos", rest.filter((e) => e.mine))}
          {section("Plantillas", rest.filter((e) => !e.mine))}
        </>
      ) : (
        section(pinnedList.length ? "Otros" : "Horarios", rest)
      )}
    </aside>
  );
}
