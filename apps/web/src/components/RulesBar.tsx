import type { RulesConfig } from "@rotation/engine";

export function RulesBar({ rules, onChange, sanSalvador, onSanSalvador }: { rules: RulesConfig; onChange: (r: RulesConfig) => void; sanSalvador: boolean; onSanSalvador: (b: boolean) => void }) {
  const set = (patch: Partial<RulesConfig>) => onChange({ ...rules, ...patch });
  const sr = (k: "D>D" | "D>A" | "A>D", patch: Partial<{ allowed: boolean; hours: number }>) => set({ shortRests: { ...rules.shortRests, [k]: { ...rules.shortRests[k], ...patch } } });
  const names: Record<string, string> = { "D>D": "day→day", "D>A": "day→admin", "A>D": "admin→day" };
  return (
    <details className="card" style={{ padding: "6px 12px" }}>
      <summary>Rules and thresholds</summary>
      <div className="bar" style={{ border: 0, padding: 0 }}>
        <label>Weekly cap (h) <input type="number" value={rules.weeklyCap} onChange={(e) => set({ weeklyCap: +e.target.value })} /></label>
        <label>Min free days / week <input type="number" min={0} max={7} value={rules.minFreeDays} onChange={(e) => set({ minFreeDays: +e.target.value })} /></label>
        <label>Rest after a night (h) <input type="number" value={rules.restAfterNight} onChange={(e) => set({ restAfterNight: +e.target.value })} /></label>
        <label>Default rest (h) <input type="number" value={rules.restDefault} onChange={(e) => set({ restDefault: +e.target.value })} /></label>
        <label title="Longest allowed run of days that are not free (a post-night morning counts as work). Empty = only report it.">Max consecutive work days <input type="number" min={1} placeholder="off" value={rules.maxConsecutiveWorkDays ?? ""} onChange={(e) => set({ maxConsecutiveWorkDays: e.target.value === "" ? null : Math.max(1, +e.target.value) })} /></label>
        <label title="Longest allowed run of weeks in which neither Saturday nor Sunday is free. Empty = only report it.">Max weeks with no free weekend day <input type="number" min={1} placeholder="off" value={rules.maxWeeksWithoutFreeWeekendDay ?? ""} onChange={(e) => set({ maxWeeksWithoutFreeWeekendDay: e.target.value === "" ? null : Math.max(1, +e.target.value) })} /></label>
        <label><input type="checkbox" checked={rules.checkAdminCoverage} onChange={(e) => set({ checkAdminCoverage: e.target.checked })} /> admin coverage Mon–Fri</label>
        <label><input type="checkbox" checked={rules.preferConsecutiveFree} onChange={(e) => set({ preferConsecutiveFree: e.target.checked })} /> warn without a consecutive free pair</label>
        <label><input type="checkbox" checked={rules.includePartialWeeks} onChange={(e) => set({ includePartialWeeks: e.target.checked })} /> include partial weeks</label>
        <label><input type="checkbox" checked={sanSalvador} onChange={(e) => onSanSalvador(e.target.checked)} /> 3 and 5 Aug holidays</label>
      </div>
      <div className="bar" style={{ border: 0, padding: "6px 0 0" }}>
        <b>Allowed short rests</b>
        {(["D>D", "D>A", "A>D"] as const).map((k) => (
          <label key={k}>
            <input type="checkbox" checked={rules.shortRests[k].allowed} onChange={(e) => sr(k, { allowed: e.target.checked })} /> {names[k]} ≥
            <input type="number" value={rules.shortRests[k].hours} onChange={(e) => sr(k, { hours: +e.target.value })} /> h
          </label>
        ))}
        <span className="muted">Rest after a night is never relaxed below the value above; admin→admin is always fine.</span>
      </div>
    </details>
  );
}
