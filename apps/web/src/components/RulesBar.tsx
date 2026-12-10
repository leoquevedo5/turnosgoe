import type { RulesConfig } from "@rotation/engine";

export function RulesBar({ rules, onChange, sanSalvador, onSanSalvador }: { rules: RulesConfig; onChange: (r: RulesConfig) => void; sanSalvador: boolean; onSanSalvador: (b: boolean) => void }) {
  const set = (patch: Partial<RulesConfig>) => onChange({ ...rules, ...patch });
  const sr = (k: "D>D" | "D>A" | "A>D", patch: Partial<{ allowed: boolean; hours: number }>) => set({ shortRests: { ...rules.shortRests, [k]: { ...rules.shortRests[k], ...patch } } });
  const names: Record<string, string> = { "D>D": "día → día", "D>A": "día → administrativo", "A>D": "administrativo → día" };
  return (
    <details className="card" style={{ padding: "6px 12px" }}>
      <summary>Reglas y límites</summary>
      <div className="bar" style={{ border: 0, padding: 0 }}>
        <label>Límite semanal (h) <input type="number" value={rules.weeklyCap} onChange={(e) => set({ weeklyCap: +e.target.value })} /></label>
        <label>Mínimo de días libres por semana <input type="number" min={0} max={7} value={rules.minFreeDays} onChange={(e) => set({ minFreeDays: +e.target.value })} /></label>
        <label>Descanso después de noche (h) <input type="number" value={rules.restAfterNight} onChange={(e) => set({ restAfterNight: +e.target.value })} /></label>
        <label>Descanso general (h) <input type="number" value={rules.restDefault} onChange={(e) => set({ restDefault: +e.target.value })} /></label>
        <label title="Racha máxima de días no libres; la mañana después de una noche cuenta como trabajo. Vacío: solo informar.">Máximo de días consecutivos de trabajo <input type="number" min={1} placeholder="sin límite" value={rules.maxConsecutiveWorkDays ?? ""} onChange={(e) => set({ maxConsecutiveWorkDays: e.target.value === "" ? null : Math.max(1, +e.target.value) })} /></label>
        <label title="Racha máxima de semanas sin sábado ni domingo libre. Vacío: solo informar.">Máximo de semanas sin día libre de fin de semana <input type="number" min={1} placeholder="sin límite" value={rules.maxWeeksWithoutFreeWeekendDay ?? ""} onChange={(e) => set({ maxWeeksWithoutFreeWeekendDay: e.target.value === "" ? null : Math.max(1, +e.target.value) })} /></label>
        <label><input type="checkbox" checked={rules.checkAdminCoverage} onChange={(e) => set({ checkAdminCoverage: e.target.checked })} /> cobertura administrativa de lunes a viernes</label>
        <label><input type="checkbox" checked={rules.preferConsecutiveFree} onChange={(e) => set({ preferConsecutiveFree: e.target.checked })} /> avisar si no hay dos días libres consecutivos</label>
        <label><input type="checkbox" checked={rules.includePartialWeeks} onChange={(e) => set({ includePartialWeeks: e.target.checked })} /> incluir semanas parciales</label>
        <label><input type="checkbox" checked={sanSalvador} onChange={(e) => onSanSalvador(e.target.checked)} /> asuetos del 3 y 5 de agosto</label>
      </div>
      <div className="bar" style={{ border: 0, padding: "6px 0 0" }}>
        <b>Descansos cortos permitidos</b>
        {(["D>D", "D>A", "A>D"] as const).map((k) => (
          <label key={k}>
            <input type="checkbox" checked={rules.shortRests[k].allowed} onChange={(e) => sr(k, { allowed: e.target.checked })} /> {names[k]} ≥
            <input type="number" value={rules.shortRests[k].hours} onChange={(e) => sr(k, { hours: +e.target.value })} /> h
          </label>
        ))}
        <span className="muted">El descanso después de una noche nunca se reduce por debajo del valor indicado; administrativo → administrativo siempre se permite.</span>
      </div>
    </details>
  );
}
