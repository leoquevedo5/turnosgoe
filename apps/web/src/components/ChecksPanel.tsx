import type { CheckResult, RuleId } from "@rotation/engine";

const TITLES: Record<RuleId, string> = {
  coverage: "Coverage (1 D and 1 N every day)",
  adminCoverage: "Admin coverage (Mon–Fri)",
  weeklyHours: "Weekly hours over the cap",
  freeDays: "Free days per week under the minimum",
  consecutiveFree: "No 2 consecutive free days (preference)",
  restAfterNight: "Rest after a night < 24 h",
  restTooShort: "Rest too short",
  shortRest: "Allowed short rests (counted)",
  sameDay: "Overlapping shifts",
  workRun: "Too many consecutive work days",
  weekendRun: "Too many weeks without a free weekend day",
};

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
        <div><b className={check.errors ? "err" : "ok"}>{check.errors}</b>violations</div>
        <div><b>{check.warnings}</b>warnings</div>
        <div><b>{check.maxWeekHours} h</b>max Mon–Sun</div>
        <div><b>{check.maxRolling7Hours} h</b>max rolling 7 days</div>
        <div title={check.longestWorkRun.from ? `group ${check.longestWorkRun.group}, ${check.longestWorkRun.from} → ${check.longestWorkRun.to}` : ""}><b>{check.longestWorkRun.days}</b>longest run of work days</div>
        <div title={check.longestWeekendRun.from ? `group ${check.longestWeekendRun.group}, ${check.longestWeekendRun.from} → ${check.longestWeekendRun.to}` : ""}><b>{check.longestWeekendRun.weeks}</b>longest run of weeks with no free weekend day</div>
        <div><b>{check.completeWeeks}</b>complete weeks</div>
      </div>
      {check.partialWeeks.length > 0 && (
        <p className="muted">
          Partial weeks (excluded from hours and free-day checks): {check.partialWeeks.map((p) => `${p.start} → ${p.end} (${p.days} d)`).join("; ")}
        </p>
      )}
      {order.length === 0 && <p className="ok">No findings in this interval.</p>}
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
                <span>{v.detail}</span>
              </div>
            ))}
            {list.length > 300 && <div className="muted">… and {list.length - 300} more</div>}
          </details>
        );
      })}
    </div>
  );
}
