import { useEffect, useMemo, useRef, useState } from "react";
import { api, useSharedProposals } from "./shared";
import { ScheduleBuilder } from "./components/ScheduleBuilder";
import { ImportGuide } from "./components/ImportGuide";
import { DEFAULT_RULES, SEEDS, dayNum, isoOf, rotateGroupLabels, validateProposalStructure, type Proposal, type RulesConfig } from "@rotation/engine";
import { exportProposalXlsx, importSchedule } from "@rotation/excel";
import { analyse } from "./analysis";
import { download } from "./download";
import { COMPARE_KEY, PINS_KEY, USER_KEY, isProposalArray, isString, isStringArray, newId, parseProposalsJson, usePersisted } from "./store";
import { Sidebar } from "./components/Sidebar";
import { RulesBar } from "./components/RulesBar";
import { PatternSummary } from "./components/PatternSummary";
import { CalendarView } from "./components/CalendarView";
import { ChecksPanel } from "./components/ChecksPanel";
import { ComparePage, type CompareItem } from "./components/ComparePage";
import { RollingPage } from "./components/RollingPage";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { HolidaysPanel } from "./components/HolidaysPanel";
import { PayPanel } from "./components/PayPanel";
import { TradesPanel } from "./components/TradesPanel";
import { Editor } from "./components/Editor";
import { WhyPanel } from "./components/WhyPanel";
import { Overview } from "./components/Overview";
import { OptimisePanel } from "./components/OptimisePanel";
import { buildVerdict, type TabId } from "./verdict";

type Tab = TabId;
type Preset = "5w" | "1y" | "10y" | "custom";
const PRESET_DAYS: Record<Exclude<Preset, "custom">, number> = { "5w": 35, "1y": 364, "10y": 3654 };
const BLANK: Proposal = {
  id: "",
  name: "Nuevo horario",
  status: "draft",
  groups: "ABCDE",
  rows: ["DNOLLDN", "OLLDNOL", "LDNOLLD", "NOLLDNO"],
  admin: { enabled: true, order: "ABCDE", stints: { type: "fixed", first: 4, length: 4 }, handover: "skipMondayAfterNight" },
};

const startOf = (p: Proposal) => p.analysisFrom ?? p.startDate ?? "2027-01-04";
const TABS: TabId[] = ["overview", "calendar", "pattern", "checks", "compare", "rolling", "holidays", "pay", "trades", "optimise", "editor", "why"];
const tabFromHash = (): Tab | null => {
  const h = location.hash.slice(1) as Tab;
  return TABS.includes(h) ? h : null;
};

export function App() {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { void api<{ authenticated: boolean }>("/api/session").then((r) => setAuthenticated(r.authenticated)).catch(() => { setAuthenticated(false); setAuthError("No se pudo conectar con el servidor."); }); }, []);
  if (authenticated === null) return <main className="auth-screen"><p>Cargando…</p></main>;
  if (!authenticated) return <main className="auth-screen"><form className="auth-card" onSubmit={async (event) => {
    event.preventDefault(); setBusy(true); setAuthError("");
    try { await api("/api/login", "POST", { password }); setPassword(""); setAuthenticated(true); }
    catch (e) { setAuthError((e as Error).message); } finally { setBusy(false); }
  }}><div className="auth-mark">T</div><h1>Turnos compartidos</h1><p>Ingresa la contraseña compartida para consultar y editar los horarios del equipo.</p>
  <label>Contraseña <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
  {authError && <p className="err" role="alert">{authError}</p>}<button className="primary" disabled={busy}>{busy ? "Ingresando…" : "Ingresar"}</button></form></main>;
  return <SharedApp onLogout={() => setAuthenticated(false)} />;
}

function Reconnect({ reconnect }: { reconnect: (password: string) => Promise<void> }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return <form className="card reconnect" onSubmit={async (event) => {
    event.preventDefault(); setBusy(true); setError("");
    try { await reconnect(password); setPassword(""); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }}><strong>Vuelve a ingresar para continuar</strong><p>Los cambios pendientes se conservan en esta página mientras vuelves a conectar.</p><label>Contraseña compartida <input required type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label> <button className="primary" disabled={busy}>{busy ? "Conectando…" : "Conectar"}</button>{error && <p className="err" role="alert">{error}</p>}</form>;
}

function SharedApp({ onLogout }: { onLogout: () => void }) {
  const shared = useSharedProposals();
  const { users } = shared;
  const [selected, setSelected] = usePersisted<string>("rotation-checker.selected", SEEDS[0].id, isString);
  const [compare, setCompare] = usePersisted<string[]>(COMPARE_KEY, ["ritmo5-6", "descanso-6", "cuatro1-3"], isStringArray);
  const [pinned, setPinned] = usePersisted<string[]>(PINS_KEY, [], isStringArray);
  const [tab, setTabState] = useState<Tab>(() => tabFromHash() ?? "overview");
  const setTab = (t: Tab) => {
    setTabState(t);
    history.replaceState(null, "", `#${t}`);
  };
  // follow manual edits of the URL hash and links such as <a href="#compare">
  useEffect(() => {
    const onHash = () => { const t = tabFromHash(); if (t) setTabState(t); };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const [preset, setPreset] = useState<Preset>("10y");
  const [fromOv, setFromOv] = useState<string | null>(null);
  const [toOv, setToOv] = useState<string | null>(null);
  const [rules, setRules] = useState<RulesConfig>(DEFAULT_RULES);
  const [sanSalvador, setSanSalvador] = useState(false);
  const [focus, setFocus] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [builder, setBuilder] = useState<{ proposal: Proposal; isNew: boolean } | null>(null);
  const [showImportHelp, setShowImportHelp] = useState(false);
  const [jsonImport, setJsonImport] = useState<{ proposals: Proposal[]; selected: number[] } | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, Proposal>>({});
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!Object.keys(drafts).length && !builder) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [drafts, builder]);

  const all = useMemo(() => [...users, ...SEEDS], [users]);
  const current = all.find((p) => p.id === selected) ?? SEEDS[0];
  const isSeed = !users.some((p) => p.id === current.id);

  const from = fromOv ?? startOf(current);
  const to = preset === "custom" ? (toOv && toOv >= from ? toOv : isoOf(dayNum(from) + 363)) : isoOf(dayNum(from) + PRESET_DAYS[preset] - 1);

  const result = useMemo(() => analyse(current, from, to, rules, sanSalvador), [current, from, to, rules, sanSalvador]);
  // ids that still exist, in the user's order, without duplicates
  const compareIds = useMemo(() => [...new Set(compare)].filter((id) => all.some((p) => p.id === id)), [compare, all]);
  const compareItems = useMemo(() => {
    if (tab !== "overview" && tab !== "compare") return [];
    const out: CompareItem[] = [];
    for (const id of compareIds) {
      const p = all.find((x) => x.id === id)!;
      const f = fromOv ?? startOf(p);
      const t = preset === "custom" ? (toOv && toOv >= f ? toOv : isoOf(dayNum(f) + 363)) : isoOf(dayNum(f) + PRESET_DAYS[preset] - 1);
      const r = p.id === current.id && result.ok && result.from === f && result.to === t ? result : analyse(p, f, t, rules, sanSalvador);
      out.push(r.ok ? { ok: true, a: r } : { ok: false, proposal: p, error: r.error });
    }
    return out;
  }, [tab, compareIds, all, fromOv, toOv, preset, rules, sanSalvador, current.id, result]);
  const compared = useMemo(() => compareItems.flatMap((x) => (x.ok ? [x.a] : [])), [compareItems]);

  const [quick, setQuick] = useState<Record<string, { errors: number }>>({});
  const quickWorker = useRef<Worker | null>(null);
  const quickSequence = useRef(0);
  useEffect(() => {
    const worker = new Worker(new URL("./quick.worker.ts", import.meta.url), { type: "module" });
    quickWorker.current = worker;
    worker.onmessage = (e: MessageEvent<{ sequence: number; result: Record<string, { errors: number }> }>) => {
      if (e.data.sequence === quickSequence.current) setQuick(e.data.result);
    };
    return () => { quickWorker.current = null; worker.terminate(); };
  }, []);
  useEffect(() => {
    const sequence = ++quickSequence.current;
    const timer = window.setTimeout(() => quickWorker.current?.postMessage({ sequence, proposals: all, from: fromOv, to: toOv, preset, rules }), 350);
    return () => window.clearTimeout(timer);
  }, [all, fromOv, toOv, preset, rules]);

  const flashTimer = useRef<number | undefined>(undefined);
  const flash = (m: string) => {
    setMessage(m);
    window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setMessage(null), 6000);
  };
  useEffect(() => () => window.clearTimeout(flashTimer.current), []);
  const addUsers = (proposals: Proposal[], preserveImportedPins = false) => {
    try {
      if (!proposals.length || proposals.length > 100) throw new Error("Importa entre 1 y 100 horarios a la vez.");
      const taken = new Set(all.map((x) => x.id));
      const next = proposals.map((p) => {
        const id = `${newId(p.id || p.name, taken).slice(0, 145)}-${crypto.randomUUID().slice(0, 8)}`;
        taken.add(id);
        const item = { ...p, id, status: p.status === "recommended" || p.status === "backup" ? undefined : p.status };
        validateProposalStructure(item);
        if (item.name.length > 500) throw new Error("El nombre no puede superar 500 caracteres.");
        return item;
      });
      if (new TextEncoder().encode(JSON.stringify({ proposals: next })).length > 2 * 1024 * 1024) throw new Error("El lote supera el límite de 2 MB; divídelo en archivos más pequeños.");
      shared.add(next);
      if (preserveImportedPins) setPinned((previous) => {
        const existingPins = new Set(previous);
        return [...previous, ...next.filter((_, i) => existingPins.has(proposals[i].id)).map((p) => p.id)];
      });
      setSelected(next[0].id);
      return next;
    } catch (e) { flash(`No se pudo guardar: ${(e as Error).message}`); return []; }
  };
  const addUser = (p: Proposal) => addUsers([p])[0];
  const update = (p: Proposal) => {
    const seed = SEEDS.find((item) => item.id === p.id);
    if (seed && !users.some((item) => item.id === p.id)) {
      return !!addUser({ ...p, name: p.name === seed.name ? `${p.name} (copia)` : p.name });
    }
    try {
      validateProposalStructure(p);
      if (p.name.length > 500 || new TextEncoder().encode(JSON.stringify(p)).length > 2 * 1024 * 1024) throw new Error("El nombre o el horario supera el tamaño permitido.");
      shared.update(p);
      return true;
    } catch (e) { flash(`No se pudo guardar: ${(e as Error).message}`); return false; }
  };

  const goto = (date: string) => {
    setFocus(date);
    setTab("calendar");
  };

  const exportCsv = () => {
    if (!result.ok) return;
    const s = result.schedule;
    const lines = ["date,group,start_code,day_code"];
    for (let d = Math.max(dayNum(from), s.startDay); d <= Math.min(dayNum(to), s.endDay); d++)
      for (const g of s.groups) lines.push(`${isoOf(d)},${g},${s.raw[g][d - s.startDay] || ""},${s.codes[g][d - s.startDay]}`);
    download(`${current.id}_${from}_${to}.csv`, lines.join("\n"), "text/csv");
  };

  const tabs: [Tab, string][] = [
    ["overview", "Resumen"],
    ["calendar", "Calendario"],
    ["pattern", "Patrón"],
    ["checks", "Reglas"],
    ["compare", "Comparar"],
    ["rolling", "Distribuciones móviles"],
    ["holidays", "Feriados"],
    ["pay", "Remuneración"],
    ["trades", "Intercambios"],
    ["optimise", "Optimizar"],
    ["editor", "Editor avanzado"],
    ["why", "Explicación"],
  ];
  const tabGroups: { label: string; ids: Tab[] }[] = [
    { label: "Consultar", ids: ["overview", "calendar", "pattern", "checks"] },
    { label: "Analizar", ids: ["compare", "rolling", "holidays", "pay"] },
    { label: "Herramientas", ids: ["trades", "optimise", "editor", "why"] },
  ];
  const verdict = result.ok ? buildVerdict(result, rules) : null;

  if (!shared.ready) return <main className="auth-screen"><div className="auth-card"><h1>Horarios compartidos</h1>{shared.loading ? <p>Cargando horarios…</p> : <><p role="alert">{shared.error ?? "No se pudo cargar la biblioteca."}</p>{shared.authRequired ? <Reconnect reconnect={shared.reconnect} /> : <button onClick={() => { void shared.refresh(); }}>Reintentar</button>}</>}</div></main>;

  return (
    <div className="app">
      <button className="mobile-library-toggle" aria-expanded={libraryOpen} onClick={() => setLibraryOpen(!libraryOpen)}>{libraryOpen ? "Cerrar biblioteca" : "☰ Horarios"}</button>
      <div className={`library ${libraryOpen ? "open" : ""}`}><Sidebar
        seeds={SEEDS}
        users={users}
        selected={current.id}
        compare={compareIds}
        pinned={pinned.filter((id) => all.some((p) => p.id === id))}
        quick={quick}
        message={message}
        onSelect={(id) => {
          if (builder && id !== current.id) {
            if (!confirm("¿Descartar el horario que estás creando?")) return;
            setBuilder(null);
          }
          setSelected(id);
          setFromOv(null);
          setLibraryOpen(false);
        }}
        onToggleCompare={(id) => setCompare((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]))}
        onSetCompare={(ids) => setCompare([...new Set(ids)])}
        onTogglePin={(id) => setPinned((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))}
        onDuplicate={(p) => addUser({ ...p, name: `${p.name} (copia)`, id: `${p.id}-copy` })}
        onDelete={(id) => {
          shared.remove(id);
          if (builder?.proposal.id === id) setBuilder(null);
          setDrafts((old) => { const next = { ...old }; delete next[id]; return next; });
          setCompare((c) => c.filter((x) => x !== id));
          setPinned((p) => p.filter((x) => x !== id));
          if (selected === id) setSelected(SEEDS[0].id);
        }}
        onNew={() => { setBuilder({ proposal: { ...BLANK, id: "nuevo-horario" }, isNew: true }); setLibraryOpen(false); }}
        onImportHelp={() => { setShowImportHelp(true); setLibraryOpen(false); }}
        onExportAll={() => download("horarios-compartidos.json", JSON.stringify({ proposals: [...users.map((p) => drafts[p.id] ?? p), ...Object.values(drafts).filter((p) => !users.some((u) => u.id === p.id))] }, null, 2), "application/json")}
        onImportLocal={() => {
          try {
            const raw = localStorage.getItem(USER_KEY);
            const data: unknown = raw ? JSON.parse(raw) : [];
            if (!isProposalArray(data) || !Array.isArray(data)) throw new Error("Los datos locales no tienen el formato esperado.");
            if (!data.length) { flash("No hay horarios locales para importar."); return; }
            const valid = parseProposalsJson(JSON.stringify(data));
            if (addUsers(valid, true).length) flash(`Se añadieron ${valid.length} horarios locales a la cola de guardado.`);
          } catch (e) { flash(`No se pudieron importar los horarios locales: ${(e as Error).message}`); }
        }}
        onImportJson={async (f) => {
          try {
            const ps = parseProposalsJson(await f.text());
            if (ps.length > 1) {
              setJsonImport({ proposals: ps, selected: ps.map((_, i) => i) });
              setLibraryOpen(false);
            } else if (addUsers(ps, true).length) flash(`Se añadieron ${ps.length} horarios a la cola de guardado.`);
          } catch (e) { flash(`No se pudo importar: ${(e as Error).message}`); }
        }}
        onImportXlsx={async (f) => {
          try {
            const r = importSchedule(new Uint8Array(await f.arrayBuffer()), { id: f.name.replace(/\.[^.]+$/, ""), name: f.name.replace(/\.[^.]+$/, "") });
            if (!addUser(r.proposal)) return;
            setFromOv(null);
            flash(`Se importaron ${r.weeks.length} semanas desde ${r.weeks[0].monday}.${r.warnings.length ? ` ${r.warnings.length} advertencias: ${r.warnings[0]}` : ""}`);
          } catch (e) { flash(`No se pudo importar Excel: ${(e as Error).message}`); }
        }}
        onExportJson={() => download(`${current.id}.json`, JSON.stringify(current, null, 2), "application/json")}
      /></div>
      <main className="main">
        <div className="workspace-head"><span>Espacio compartido · {shared.loading ? "Cargando" : shared.error ? "Sin conexión" : shared.pending ? `${shared.pending} cambios pendientes` : "Sincronizado"}{Object.keys(drafts).length > 0 ? ` · ${Object.keys(drafts).length} borradores sin guardar` : ""}</span><button onClick={async () => { if (shared.pending || Object.keys(drafts).length || builder) { flash("Guarda o descarta los cambios pendientes antes de salir."); return; } try { await api("/api/logout", "POST"); onLogout(); } catch { flash("No se pudo cerrar la sesión."); } }}>Salir</button></div>
        {Object.keys(drafts).length > 0 && <p className="muted small">Hay borradores en el editor avanzado. <button className="link" onClick={() => { if (confirm("¿Descartar todos los borradores sin guardar?")) setDrafts({}); }}>Descartar todos</button></p>}
        {message && <p className="warn" role="status">{message}</p>}
        {shared.authRequired && <Reconnect reconnect={shared.reconnect} />}
        {shared.error && <div className="card warn-box" role="alert">{shared.error} {shared.pending > 0 && "Exporta todos los horarios antes de cerrar esta página para conservar los cambios pendientes."} <button onClick={() => { void (shared.pending ? shared.retry() : shared.refresh()); }}>Reintentar</button></div>}
        {shared.loading && <p role="status">Cargando horarios compartidos…</p>}
        {showImportHelp && <div className="card"><button onClick={() => setShowImportHelp(false)}>Cerrar guía</button><ImportGuide /></div>}
        {jsonImport && <section className="card import-selection" aria-labelledby="import-selection-title">
          <h2 id="import-selection-title">Selecciona los horarios para importar</h2>
          <p className="muted">Seleccionados: {jsonImport.selected.length} de {jsonImport.proposals.length}</p>
          <div className="import-selection-actions">
            <button onClick={() => setJsonImport({ ...jsonImport, selected: jsonImport.proposals.map((_, i) => i) })}>Seleccionar todos</button>
            <button onClick={() => setJsonImport({ ...jsonImport, selected: [] })}>Deseleccionar todos</button>
          </div>
          <div className="import-selection-list">
            {jsonImport.proposals.map((p, i) => <label key={i}>
              <input type="checkbox" checked={jsonImport.selected.includes(i)} onChange={(e) => setJsonImport({ ...jsonImport, selected: e.target.checked ? [...jsonImport.selected, i] : jsonImport.selected.filter((n) => n !== i) })} />
              <span>{p.name} <span className="muted small">({p.id})</span></span>
            </label>)}
          </div>
          <div className="import-selection-actions">
            <button className="primary" disabled={!jsonImport.selected.length} onClick={() => {
              const chosen = jsonImport.proposals.filter((_, i) => jsonImport.selected.includes(i));
              if (addUsers(chosen, true).length) { setJsonImport(null); flash(`Se añadieron ${chosen.length} horarios a la cola de guardado.`); }
            }}>Importar seleccionados</button>
            <button onClick={() => setJsonImport(null)}>Cancelar</button>
          </div>
        </section>}
        {builder && <ScheduleBuilder proposal={builder.proposal} onCancel={() => setBuilder(null)} onSave={(p) => { const isExistingUser = users.some((item) => item.id === p.id); const saved = builder.isNew ? !!addUser(p) : update(p); if (saved) { if (isExistingUser && !builder.isNew) setSelected(p.id); setBuilder(null); setTab("overview"); } }} />}
        {!builder && <>
        <div className="topbar">
          <div>
            <div className="topbar-name">{current.name}</div>
            {verdict && <span className={`chip ${verdict.status}`}>{verdict.status === "fail" ? "✕ Incumple reglas" : verdict.status === "warn" ? "! Cumple con observaciones" : "✓ Cumple todas las reglas"}</span>}
          </div>
          <span style={{ flex: 1 }} />
          <div className="seg" role="group" aria-label="Intervalo">
            {([["5w", "5 semanas"], ["1y", "1 año"], ["10y", "10 años"]] as [Preset, string][]).map(([k, l]) => (
              <button key={k} className={preset === k ? "on" : ""} onClick={() => setPreset(k)}>{l}</button>
            ))}
            <button className={preset === "custom" ? "on" : ""} onClick={() => setPreset("custom")}>Personalizado</button>
          </div>
          <label className="muted">Desde <input type="date" value={from} onChange={(e) => setFromOv(e.target.value || null)} /></label>
          {preset === "custom" ? (
            <label className="muted">hasta <input type="date" min={from} value={to} onChange={(e) => setToOv(e.target.value && e.target.value >= from ? e.target.value : null)} /></label>
          ) : (
            <span className="muted">hasta {to}</span>
          )}
          <button onClick={exportCsv} disabled={!result.ok}>CSV</button>
          <button
            disabled={!result.ok}
            onClick={() => {
              try { download(`${current.id}_${from}_${to}.xlsx`, exportProposalXlsx(current, from, to)); }
              catch (e) { flash(`No se pudo exportar: ${(e as Error).message}`); }
            }}
          >Excel</button>
        </div>
        <nav className="tabs" aria-label="Secciones del horario">
          {tabGroups.map((group) => <div className="tab-group" key={group.label}>
            <span className="tab-group-label">{group.label}</span>
            {group.ids.map((k) => <button key={k} className={tab === k ? "on" : ""} aria-current={tab === k ? "page" : undefined} onClick={() => setTab(k)}>
              {tabs.find(([id]) => id === k)?.[1]}
              {k === "checks" && result.ok && <span className={result.check.errors ? "err" : "ok"}> {result.check.errors ? `✕ ${result.check.errors}` : "✓"}</span>}
            </button>)}
          </div>)}
        </nav>

        <ErrorBoundary key={`${tab}|${current.id}`} label={tabs.find(([k]) => k === tab)?.[1]}>
        {tab === "editor" && <><div className="card"><button className="primary" disabled={!!drafts[current.id] || !current.rows.length || !!(current.line || current.explicit?.length || current.adjustments?.length || current.overrides?.length || current.admin.embedded || (current.admin.enabled && current.admin.stints?.type !== "fixed"))} onClick={() => setBuilder({ proposal: current, isNew: false })}>Abrir creador guiado</button><p className="muted">El creador guiado admite patrones semanales sencillos. Los demás modelos se editan aquí.</p>
          {drafts[current.id] && <div className="bar"><span>Borrador sin guardar</span><button className="primary" onClick={() => {
            try {
              validateProposalStructure(drafts[current.id]);
              if (update(drafts[current.id])) {
                setDrafts((old) => { const next = { ...old }; delete next[current.id]; return next; });
                flash("El horario se añadió a la cola de guardado.");
              }
            } catch (e) { flash(`Corrige el borrador: ${(e as Error).message}`); }
          }}>Guardar cambios</button><button onClick={() => setDrafts((old) => { const next = { ...old }; delete next[current.id]; return next; })}>Descartar borrador</button></div>}
        </div><Editor p={drafts[current.id] ?? current} onChange={(p) => setDrafts((old) => ({ ...old, [current.id]: p }))} isSeed={isSeed} /></>}
        {tab === "why" && <WhyPanel />}
        {tab !== "editor" && tab !== "why" && tab !== "compare" && !result.ok && (
          <div className="hero fail">
            <div className="hero-icon">✕</div>
            <div>
              <div className="hero-title">Aún no se puede generar este horario</div>
              <div className="hero-sub">{result.error}</div>
              <button style={{ marginTop: 8 }} onClick={() => setTab("editor")}>Corregir en el editor</button>
            </div>
          </div>
        )}
        {result.ok && tab === "overview" && (
          <>
            {result.validation.coverage.length > 0 && <p className="err">Cobertura del patrón: {result.validation.coverage.join(" ")}</p>}
            <Overview a={result} compared={compared} rules={rules} go={setTab} />
            <RulesBar rules={rules} onChange={setRules} sanSalvador={sanSalvador} onSanSalvador={setSanSalvador} />
          </>
        )}
        {result.ok && tab === "checks" && (
          <>
            <RulesBar rules={rules} onChange={setRules} sanSalvador={sanSalvador} onSanSalvador={setSanSalvador} />
            <ChecksPanel check={result.check} onGoto={goto} />
          </>
        )}
        {result.ok && tab === "pattern" && <PatternSummary a={result} />}
        {result.ok && tab === "calendar" && <CalendarView key={current.id} s={result.schedule} from={from} to={to} focus={focus} disabled={!!drafts[current.id]} onRelabel={(source, target) => {
          if (update(rotateGroupLabels(current, source, target))) flash(isSeed ? "Se guardó una copia con las letras ajustadas." : "Se guardaron las letras ajustadas.");
        }} />}
        {tab === "compare" && (
          <ComparePage
            items={compareItems}
            current={result.ok ? result : null}
            all={all}
            compare={compareIds}
            sanSalvador={sanSalvador}
            onSetCompare={(ids) => setCompare([...new Set(ids)])}
            onSelect={(id) => { setSelected(id); setFromOv(null); }}
          />
        )}
        {result.ok && tab === "holidays" && <HolidaysPanel a={result} />}
        {result.ok && tab === "rolling" && <RollingPage a={result} />}
        {result.ok && tab === "pay" && <PayPanel a={result} />}
        {result.ok && tab === "trades" && <TradesPanel s={result.schedule} from={from} to={to} rules={rules} proposal={current} onCreate={(p) => { addUser(p); setTab("overview"); }} />}
        {tab === "optimise" && <OptimisePanel proposal={current} from={from} to={to} rules={rules} onCreate={(p) => { addUser(p); setTab("overview"); }} />}
        </ErrorBoundary>
        </>}
      </main>
    </div>
  );
}
