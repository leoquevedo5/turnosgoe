import { useMemo, useState } from "react";
import { DEFAULT_RULES, SEEDS, dayNum, generateSchedule, isoOf, runChecks, type Proposal, type RulesConfig } from "@rotation/engine";
import { exportProposalXlsx, importSchedule } from "@rotation/excel";
import { analyse, type Analysis } from "./analysis";
import { download } from "./download";
import { USER_KEY, newId, parseProposalsJson, usePersisted } from "./store";
import { Sidebar } from "./components/Sidebar";
import { RulesBar } from "./components/RulesBar";
import { PatternSummary } from "./components/PatternSummary";
import { CalendarView } from "./components/CalendarView";
import { ChecksPanel } from "./components/ChecksPanel";
import { CompareTable, GroupTable, StintsTable, WeekendTime } from "./components/MetricsPanel";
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
  name: "New proposal",
  status: "draft",
  groups: "ABCDE",
  rows: ["DNOLLDN", "OLLDNOL", "LDNOLLD", "NOLLDNO"],
  admin: { enabled: true, order: "ABCDE", stints: { type: "fixed", first: 4, length: 4 }, handover: "skipMondayAfterNight" },
};

const startOf = (p: Proposal) => p.analysisFrom ?? p.startDate ?? "2027-01-04";

export function App() {
  const [users, setUsers] = usePersisted<Proposal[]>(USER_KEY, []);
  const [selected, setSelected] = usePersisted<string>("rotation-checker.selected", SEEDS[0].id);
  const [compare, setCompare] = useState<Set<string>>(new Set(["ritmo5-6", "descanso-6", "cuatro1-3"]));
  const [tab, setTabState] = useState<Tab>(() => {
    const h = location.hash.slice(1) as Tab;
    return (["overview", "calendar", "pattern", "checks", "compare", "holidays", "pay", "trades", "optimise", "editor", "why"] as Tab[]).includes(h) ? h : "overview";
  });
  const setTab = (t: Tab) => {
    setTabState(t);
    history.replaceState(null, "", `#${t}`);
  };
  const [preset, setPreset] = useState<Preset>("10y");
  const [fromOv, setFromOv] = useState<string | null>(null);
  const [toOv, setToOv] = useState<string | null>(null);
  const [rules, setRules] = useState<RulesConfig>(DEFAULT_RULES);
  const [sanSalvador, setSanSalvador] = useState(false);
  const [focus, setFocus] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const all = useMemo(() => [...users, ...SEEDS], [users]);
  const current = all.find((p) => p.id === selected) ?? SEEDS[0];
  const isSeed = !users.some((p) => p.id === current.id);

  const from = fromOv ?? startOf(current);
  const to = preset === "custom" ? (toOv ?? isoOf(dayNum(from) + 363)) : isoOf(dayNum(from) + PRESET_DAYS[preset] - 1);

  const result = useMemo(() => analyse(current, from, to, rules, sanSalvador), [current, from, to, rules, sanSalvador]);
  const compared = useMemo(() => {
    const out: Analysis[] = [];
    for (const id of compare) {
      const p = all.find((x) => x.id === id);
      if (!p) continue;
      const f = fromOv ?? startOf(p);
      const t = preset === "custom" ? (toOv ?? isoOf(dayNum(f) + 363)) : isoOf(dayNum(f) + PRESET_DAYS[preset] - 1);
      const r = analyse(p, f, t, rules, sanSalvador);
      if (r.ok) out.push(r);
    }
    return out;
  }, [compare, all, fromOv, toOv, preset, rules, sanSalvador]);

  const quick = useMemo(() => {
    const out: Record<string, { errors: number }> = {};
    for (const p of all) {
      try {
        const f = fromOv ?? startOf(p);
        const t = preset === "custom" ? (toOv ?? isoOf(dayNum(f) + 363)) : isoOf(dayNum(f) + PRESET_DAYS[preset] - 1);
        out[p.id] = { errors: runChecks(generateSchedule(p, t), f, t, rules).errors };
      } catch {
        out[p.id] = { errors: -1 };
      }
    }
    return out;
  }, [all, fromOv, toOv, preset, rules]);

  const flash = (m: string) => {
    setMessage(m);
    setTimeout(() => setMessage(null), 6000);
  };
  const addUser = (p: Proposal) => {
    const taken = new Set(all.map((x) => x.id));
    const id = newId(p.id || p.name, taken);
    const next = { ...p, id, status: p.status === "recommended" || p.status === "backup" ? undefined : p.status };
    setUsers((u) => [next, ...u]);
    setSelected(id);
    return next;
  };
  const update = (p: Proposal) => {
    if (isSeed) {
      addUser({ ...p, name: p.name === current.name ? `${p.name} (copy)` : p.name });
    } else setUsers((u) => u.map((x) => (x.id === p.id ? p : x)));
  };

  const goto = (date: string) => {
    setFocus(date);
    setTab("calendar");
  };

  const exportCsv = () => {
    if (!result.ok) return;
    const s = result.schedule;
    const lines = ["date,group,start_code,day_code"];
    for (let d = dayNum(from); d <= dayNum(to); d++)
      for (const g of s.groups) lines.push(`${isoOf(d)},${g},${s.raw[g][d - s.startDay] || ""},${s.codes[g][d - s.startDay]}`);
    download(`${current.id}_${from}_${to}.csv`, lines.join("\n"), "text/csv");
  };

  const tabs: [Tab, string][] = [
    ["overview", "Overview"],
    ["calendar", "Calendar"],
    ["pattern", "Pattern summary"],
    ["checks", "Rule checks"],
    ["compare", "Compare"],
    ["holidays", "Holidays"],
    ["pay", "Pay"],
    ["trades", "Trades & swaps"],
    ["optimise", "Optimise"],
    ["editor", "Edit"],
    ["why", "Why"],
  ];
  const verdict = result.ok ? buildVerdict(result, rules) : null;

  return (
    <div className="app">
      <Sidebar
        seeds={SEEDS}
        users={users}
        selected={current.id}
        compare={compare}
        quick={quick}
        message={message}
        onSelect={(id) => {
          setSelected(id);
          setFromOv(null);
        }}
        onToggleCompare={(id) => setCompare((c) => { const n = new Set(c); n.has(id) ? n.delete(id) : n.add(id); return n; })}
        onDuplicate={(p) => addUser({ ...p, name: `${p.name} (copy)`, id: `${p.id}-copy` })}
        onDelete={(id) => { setUsers((u) => u.filter((x) => x.id !== id)); if (selected === id) setSelected(SEEDS[0].id); }}
        onNew={() => { addUser({ ...BLANK, id: "new-proposal" }); setTab("editor"); }}
        onImportJson={async (f) => {
          try {
            const ps = parseProposalsJson(await f.text());
            ps.forEach(addUser);
            flash(`Imported ${ps.length} proposal(s).`);
          } catch (e) { flash(`Import failed: ${(e as Error).message}`); }
        }}
        onImportXlsx={async (f) => {
          try {
            const r = importSchedule(new Uint8Array(await f.arrayBuffer()), { id: f.name.replace(/\.[^.]+$/, ""), name: f.name.replace(/\.[^.]+$/, "") });
            addUser(r.proposal);
            setFromOv(null);
            flash(`Imported ${r.weeks.length} weeks from ${r.weeks[0].monday}.${r.warnings.length ? ` ${r.warnings.length} warning(s): ${r.warnings[0]}` : ""}`);
          } catch (e) { flash(`Excel import failed: ${(e as Error).message}`); }
        }}
        onExportJson={() => download(`${current.id}.json`, JSON.stringify(current, null, 2), "application/json")}
      />
      <main className="main">
        <div className="topbar">
          <div>
            <div className="topbar-name">{current.name}</div>
            {verdict && <span className={`chip ${verdict.status}`}>{verdict.status === "fail" ? "✕ Breaks rules" : verdict.status === "warn" ? "! Rules met, caveats" : "✓ Meets every rule"}</span>}
          </div>
          <span style={{ flex: 1 }} />
          <div className="seg" role="group" aria-label="Interval">
            {([["5w", "5 weeks"], ["1y", "1 year"], ["10y", "10 years"]] as [Preset, string][]).map(([k, l]) => (
              <button key={k} className={preset === k ? "on" : ""} onClick={() => setPreset(k)}>{l}</button>
            ))}
            <button className={preset === "custom" ? "on" : ""} onClick={() => setPreset("custom")}>Custom</button>
          </div>
          <label className="muted">From <input type="date" value={from} onChange={(e) => setFromOv(e.target.value)} /></label>
          {preset === "custom" ? (
            <label className="muted">to <input type="date" value={to} onChange={(e) => setToOv(e.target.value)} /></label>
          ) : (
            <span className="muted">to {to}</span>
          )}
          <button onClick={exportCsv} disabled={!result.ok}>CSV</button>
          <button
            disabled={!result.ok}
            onClick={() => {
              try { download(`${current.id}_${from}_${to}.xlsx`, exportProposalXlsx(current, from, to)); }
              catch (e) { flash(`Export failed: ${(e as Error).message}`); }
            }}
          >Excel</button>
        </div>
        <div className="tabs">
          {tabs.map(([k, l]) => (
            <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
              {l}
              {k === "checks" && result.ok && <span className={result.check.errors ? "err" : "ok"}> {result.check.errors ? `✕ ${result.check.errors}` : "✓"}</span>}
            </button>
          ))}
        </div>

        {tab === "editor" && <Editor p={current} onChange={update} isSeed={isSeed} />}
        {tab === "why" && <WhyPanel />}
        {tab !== "editor" && tab !== "why" && !result.ok && (
          <div className="hero fail">
            <div className="hero-icon">✕</div>
            <div>
              <div className="hero-title">This proposal can't be generated yet</div>
              <div className="hero-sub">{result.error}</div>
              <button style={{ marginTop: 8 }} onClick={() => setTab("editor")}>Fix it in the editor</button>
            </div>
          </div>
        )}
        {result.ok && tab === "overview" && (
          <>
            {result.validation.coverage.length > 0 && <p className="err">Pattern coverage: {result.validation.coverage.join(" ")}</p>}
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
        {result.ok && tab === "calendar" && <CalendarView s={result.schedule} from={from} to={to} focus={focus} />}
        {result.ok && tab === "compare" && (
          <>
            <h2>Side by side</h2>
            <CompareTable items={compared} />
            <h3>Per group — {current.name}</h3>
            <GroupTable a={result} />
            <WeekendTime a={result} />
            <StintsTable a={result} />
          </>
        )}
        {result.ok && tab === "holidays" && <HolidaysPanel a={result} />}
        {result.ok && tab === "pay" && <PayPanel a={result} />}
        {result.ok && tab === "trades" && <TradesPanel s={result.schedule} from={from} to={to} rules={rules} proposal={current} onCreate={(p) => { addUser(p); setTab("overview"); }} />}
        {tab === "optimise" && <OptimisePanel proposal={current} from={from} to={to} rules={rules} onCreate={(p) => { addUser(p); setTab("overview"); }} />}
      </main>
    </div>
  );
}
