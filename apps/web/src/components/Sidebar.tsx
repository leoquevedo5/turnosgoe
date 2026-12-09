import { useRef } from "react";
import type { Proposal } from "@rotation/engine";

export interface SidebarProps {
  seeds: Proposal[];
  users: Proposal[];
  selected: string;
  compare: Set<string>;
  quick: Record<string, { errors: number }>;
  onSelect: (id: string) => void;
  onToggleCompare: (id: string) => void;
  onDuplicate: (p: Proposal) => void;
  onDelete: (id: string) => void;
  onNew: () => void;
  onImportJson: (file: File) => void;
  onImportXlsx: (file: File) => void;
  onExportJson: () => void;
  message: string | null;
}

export function Sidebar(props: SidebarProps) {
  const json = useRef<HTMLInputElement>(null);
  const xlsx = useRef<HTMLInputElement>(null);
  const item = (p: Proposal, user: boolean) => (
    <div key={p.id} className={`prop ${props.selected === p.id ? "sel" : ""}`} onClick={() => props.onSelect(p.id)}>
      <div className="t">
        {p.name}
        {p.status && <span className={`badge ${p.status}`}>{p.status}</span>}
      </div>
      {props.quick[p.id] && props.quick[p.id].errors >= 0 && (
        <span className={`chip ${props.quick[p.id].errors ? "fail" : "pass"}`}>{props.quick[p.id].errors ? `✕ ${props.quick[p.id].errors} violations` : "✓ rules pass"}</span>
      )}
      <div className="m">{p.notes ?? `${typeof p.groups === "string" ? p.groups.length : p.groups.length} groups`}</div>
      <div className="row" onClick={(e) => e.stopPropagation()}>
        <label className="muted"><input type="checkbox" checked={props.compare.has(p.id)} onChange={() => props.onToggleCompare(p.id)} /> compare</label>
        <button onClick={() => props.onDuplicate(p)}>Duplicate</button>
        {user && <button className="danger" onClick={() => confirm(`Delete "${p.name}"?`) && props.onDelete(p.id)}>Delete</button>}
      </div>
    </div>
  );
  return (
    <aside className="side">
      <h1>Rotation Checker</h1>
      <div className="sub">Check a 24/7 shift rotation in seconds</div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
        <button className="primary" onClick={props.onNew}>+ New</button>
        <button onClick={() => json.current?.click()}>Import JSON</button>
        <button onClick={() => xlsx.current?.click()}>Import Excel</button>
        <button onClick={props.onExportJson}>Export JSON</button>
        <input ref={json} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) props.onImportJson(f); e.target.value = ""; }} />
        <input ref={xlsx} type="file" accept=".xlsx,.xls" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) props.onImportXlsx(f); e.target.value = ""; }} />
      </div>
      {props.message && <p className="warn" style={{ fontSize: 12 }}>{props.message}</p>}
      {props.users.length > 0 && (
        <>
          <h3>My proposals</h3>
          {props.users.map((p) => item(p, true))}
        </>
      )}
      <h3>Seeded proposals</h3>
      {props.seeds.map((p) => item(p, false))}
    </aside>
  );
}
