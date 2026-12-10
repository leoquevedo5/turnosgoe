import type { CheckResult, RuleId } from "@rotation/engine";

const TITLES: Record<RuleId, string> = {
  coverage: "Cobertura (1 D y 1 N cada día)",
  adminCoverage: "Cobertura administrativa (lunes a viernes)",
  weeklyHours: "Horas semanales por encima del límite",
  freeDays: "Días libres por debajo del mínimo semanal",
  consecutiveFree: "Sin 2 días libres consecutivos (preferencia)",
  restAfterNight: "Descanso después de una noche",
  restTooShort: "Descanso demasiado corto",
  shortRest: "Descansos cortos permitidos (contabilizados)",
  sameDay: "Turnos superpuestos",
  workRun: "Demasiados días consecutivos de trabajo",
  weekendRun: "Demasiadas semanas sin un día libre de fin de semana",
};

function detalle(texto: string): string {
  return texto.replace(/day shifts \(need 1\)/g, "turnos de día (se necesita 1)")
    .replace(/night shifts \(need 1\)/g, "turnos de noche (se necesita 1)")
    .replace(/nobody on admin/g, "nadie en administrativo")
    .replace(/free day\(s\)/g, "día(s) libre(s)")
    .replace(/no 2 consecutive free days/g, "sin 2 días libres consecutivos")
    .replace(/week of/g, "semana del")
    .replace(/consecutive work days/g, "días consecutivos de trabajo")
    .replace(/consecutive weeks without a free Saturday or Sunday/g, "semanas consecutivas sin sábado ni domingo libre")
    .replace(/limit /g, "límite ").replace(/ overlaps /g, " se superpone con ")
    .replace(/ on /g, " el ").replace(/ after a night/g, " después de una noche")
    .replace(/\(need /g, "(se necesitan ").replace(/ before /g, " antes de ")
    .replace(/ with only /g, " con solo ").replace(/ with /g, " con ").replace(/ h rest/g, " h de descanso");
}

export function ChecksPanel({ check, onGoto }: { check: CheckResult; onGoto: (date: string) => void }) {
  const groups = new Map<RuleId, CheckResult["violations"]>();
  for (const v of check.violations) {
    const l = groups.get(v.rule) ?? [];
    l.push(v);
    groups.set(v.rule, l);
  }
  const order = [...groups.keys()].sort((a, b) => {
    const sev = (r: RuleId) => (groups.get(r)![0].severity === "error" ? 0 : groups.get(r)![0].severity === "warn" ? 1 : 2);
    return sev(a) - sev(b);
  });
  return (
    <div>
      <div className="kpi">
        <div><b className={check.errors ? "err" : "ok"}>{check.errors}</b>incumplimientos</div>
        <div><b>{check.warnings}</b>advertencias</div>
        <div><b>{check.maxWeekHours} h</b>máximo de lunes a domingo</div>
        <div><b>{check.maxRolling7Hours} h</b>máximo en 7 días consecutivos</div>
        <div title={check.longestWorkRun.from ? `grupo ${check.longestWorkRun.group}, ${check.longestWorkRun.from} → ${check.longestWorkRun.to}` : ""}><b>{check.longestWorkRun.days}</b>racha máxima de días de trabajo</div>
        <div title={check.longestWeekendRun.from ? `grupo ${check.longestWeekendRun.group}, ${check.longestWeekendRun.from} → ${check.longestWeekendRun.to}` : ""}><b>{check.longestWeekendRun.weeks}</b>racha máxima de semanas sin día libre de fin de semana</div>
        <div><b>{check.completeWeeks}</b>semanas completas</div>
      </div>
      {check.partialWeeks.length > 0 && (
        <p className="muted">
          Semanas parciales (excluidas de los controles de horas y días libres): {check.partialWeeks.map((p) => `${p.start} → ${p.end} (${p.days} d)`).join("; ")}
        </p>
      )}
      {order.length === 0 && <p className="ok">No hay observaciones en este período.</p>}
      {order.map((rule) => {
        const list = groups.get(rule)!;
        const sev = list[0].severity;
        return (
          <details key={rule} open={sev === "error" && list.length < 60}>
            <summary className={sev === "error" ? "err" : sev === "warn" ? "warn" : "muted"}>
              {TITLES[rule]} — {list.length}
            </summary>
            {list.slice(0, 300).map((v, i) => (
              <div className="viol" key={i}>
                <button onClick={() => onGoto(v.date)}>{v.date}</button>
                <span>{v.group ?? "—"}</span>
                <span>{detalle(v.detail)}</span>
              </div>
            ))}
            {list.length > 300 && <div className="muted">… y {list.length - 300} más</div>}
          </details>
        );
      })}
    </div>
  );
}
