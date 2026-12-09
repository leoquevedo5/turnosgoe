import { stintTable } from "@rotation/engine";
import type { Analysis } from "../analysis";

const DAYS_FULL: Record<string, string> = { Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Fri: "Friday", Sat: "Saturday", Sun: "Sunday" };
const DAYS_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const pct = (x: number) => `${(x * 100).toFixed(0)}%`;
const rg = (r: [number, number]) => (r[0] === r[1] ? `${r[0]}` : `${r[0]}–${r[1]}`);
const mm = (v: number[]): [number, number] => [Math.min(...v), Math.max(...v)];

function row(a: Analysis) {
  const g = a.metrics.groups;
  const f = a.metrics.fairness;
  const errs = Object.entries(a.check.errorCounts).map(([k, v]) => `${k}: ${v}`).join(", ") || "none";
  return [
    ["Rule violations", errs],
    ["Max Mon–Sun hours", `${a.check.maxWeekHours} h`],
    ["Max rolling 7-day hours", `${a.check.maxRolling7Hours} h`],
    ["Min free days per week", String(Math.min(...g.map((x) => x.freePerWeek.min)))],
    ["Weeks with a consecutive free pair", pct(g.reduce((s, x) => s + x.consecutivePairShare, 0) / g.length)],
    ["Full weekends off", pct(g.reduce((s, x) => s + x.weekendOffShare, 0) / g.length)],
    ["Longest run of work days", rg(mm(g.map((x) => x.longestWork.days)))],
    ["Longest run of weeks with no free weekend day", rg(mm(g.map((x) => x.longestNoWeekendFree.weeks)))],
    ["Longest free run (days)", rg(mm(g.map((x) => x.longestL)))],
    ["Breaks of 4+ free days", rg(mm(g.map((x) => x.breaks4)))],
    ["Breaks of 7+ free days", rg(mm(g.map((x) => x.breaks7)))],
    ["Longest dense stretch (weeks of 36 h+)", rg(mm(g.map((x) => x.longestDense.weeks)))],
    ["Equal in every cycle", a.metrics.cycles ? `${a.metrics.cycles.equalCount} of ${a.metrics.cycles.cycles.length} (${a.metrics.cycles.weeks}-week cycle)` : "n/a"],
    ["Handovers / first admin day skipped", `${a.metrics.handovers.total} / ${a.metrics.handovers.mondaySkipped}`],
    ["Admin weeks per group", rg(mm(g.map((x) => x.adminWeeks)))],
    ["D per group", rg(f.spreads.D)],
    ["N per group", rg(f.spreads.N)],
    ["Legal holiday shifts per group", rg(f.spreads.holidayShifts)],
    ["24/31 Dec nights per group", rg(f.spreads.eveNights)],
    ["repeats", String(f.repeats)],
    ["maxStreak (pares ≥3)", `${f.maxStreak} (${f.streaks3})`],
    ["24 & 31 Dec: same group, night on both", `${f.both2431}`],
    ["Fairness score (lower = better)", String(f.score)],
  ];
}

export function CompareTable({ items }: { items: Analysis[] }) {
  if (items.length === 0) return <p className="muted">Tick proposals in the sidebar to compare them.</p>;
  const rows = items.map(row);
  return (
    <div className="scroll-x">
      <table className="t">
        <thead>
          <tr><th>Metric</th>{items.map((a) => <th key={a.proposal.id}>{a.proposal.name}</th>)}</tr>
        </thead>
        <tbody>
          {rows[0].map(([label], i) => (
            <tr key={label}>
              <th>{label}</th>
              {rows.map((r, j) => <td key={j} className={i === 0 && r[0][1] !== "none" ? "err" : ""}>{r[i][1]}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function GroupTable({ a }: { a: Analysis }) {
  return (
    <div className="scroll-x">
      <table className="t">
        <thead>
          <tr>
            <th>Group</th><th>D</th><th>N</th><th>A</th><th>Hours</th><th>h/wk avg</th><th>h/wk max</th><th>7-day max</th>
            <th>Free/wk avg</th><th>Free min</th><th>Free pair</th><th>Weekend off</th><th>Longest free run</th><th>Breaks 4+</th><th>Breaks 7+</th><th>Dense stretch (wk)</th><th>Longest work run (days)</th><th>Weeks w/o free weekend day</th>
            <th>Admin wks</th><th>Holidays (nights)</th><th>24/31 nights</th><th>24+31 yrs</th><th>Holiday streak</th><th>Wks w/o L</th>
          </tr>
        </thead>
        <tbody>
          {a.metrics.groups.map((g) => (
            <tr key={g.group}>
              <th>{g.group}</th>
              <td className="n">{g.D}</td><td className="n">{g.N}</td><td className="n">{g.A}</td>
              <td className="n">{Math.round(g.hours)}</td>
              <td className="n">{g.weeklyHours.avg.toFixed(1)}</td><td className="n">{g.weeklyHours.max}</td><td className="n">{g.rolling7Max}</td>
              <td className="n">{g.freePerWeek.avg.toFixed(2)}</td><td className="n">{g.freePerWeek.min}</td>
              <td className="n">{pct(g.consecutivePairShare)}</td><td className="n">{pct(g.weekendOffShare)}</td>
              <td className="n">{g.longestL}</td><td className="n">{g.breaks4}</td><td className="n">{g.breaks7}</td><td className="n">{g.longestDense.weeks}</td><td className="n" title={g.longestWork.start ? `${g.longestWork.start} → ${g.longestWork.end}` : ""}>{g.longestWork.days}</td><td className="n" title={g.longestNoWeekendFree.start ? `${g.longestNoWeekendFree.start} → ${g.longestNoWeekendFree.end}` : ""}>{g.longestNoWeekendFree.weeks}</td>
              <td className="n">{g.adminWeeks}</td>
              <td className="n">{g.holidayShifts} ({g.holidayNights})</td>
              <td className="n">{g.eveNights}</td><td className="n">{g.both2431Years}</td>
              <td className="n">{g.longestHolidayStreak ? `${g.longestHolidayStreak.len} (${g.longestHolidayStreak.holiday})` : "—"}</td>
              <td className="n">{g.weeksNoL}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function StintsTable({ a }: { a: Analysis }) {
  const rows = stintTable(a.schedule, a.from, a.to);
  const ho = a.schedule.meta.handovers.filter((h) => h.date >= a.from && h.date <= a.to);
  if (rows.length === 0) return <p className="muted">This proposal has no separate admin group.</p>;
  return (
    <div style={{ display: "flex", gap: 20, flexWrap: "wrap" }}>
      <div>
        <h3>Admin stints ({rows.length})</h3>
        <div style={{ maxHeight: 320, overflow: "auto" }}>
          <table className="t">
            <thead><tr><th>Group</th><th>From</th><th>To</th><th>Weeks</th><th>Starts</th></tr></thead>
            <tbody>
              {rows.slice(0, 200).map((t, i) => (
                <tr key={i}><th>{t.group}</th><td>{t.from}</td><td>{t.to}</td><td className="n">{t.weeks}</td><td>{DAYS_FULL[t.startsOn] ?? t.startsOn}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div>
        <h3>Handover report ({ho.length})</h3>
        <div style={{ maxHeight: 320, overflow: "auto" }}>
          <table className="t">
            <thead><tr><th>Changeover</th><th>Goes to admin</th><th>Returns</th><th>Outgoing last day</th><th>First admin day</th></tr></thead>
            <tbody>
              {ho.slice(0, 200).map((h) => (
                <tr key={h.date}>
                  <td>{h.date} <span className="muted">{DAYS_SHORT[h.weekday]}</span></td><td>{h.out}</td><td>{h.in}</td><td>{h.outSunday}{h.sundayCoveredBy ? ` (covered by ${h.sundayCoveredBy})` : ""}</td>
                  <td className={h.mondaySkipped ? "warn" : ""}>{h.mondaySkipped ? "first day skipped" : h.shortRest ? "12 h rest" : "normal"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
