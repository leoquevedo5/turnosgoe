import { useMemo, useState } from "react";
import { stintTable, weekendFreeWeeks } from "@rotation/engine";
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
  const free = weekendFreeWeeks(a.schedule, a.metrics.window);
  const average = (key: "satSunHours" | "friSatHours") => free.length ? pct(free.reduce((sum, x) => sum + x[key], 0) / (free.length * 48)) : "n/a";
  const attendanceAverage = (key: "satSunAttendance" | "friSatAttendance") => free.length ? pct(free.reduce((sum, x) => sum + x[key], 0) / free.length) : "n/a";
  const cycleAverage = (key: "satSunHours" | "friSatHours") => {
    const cycles = a.metrics.cycles;
    if (!cycles) return "n/a";
    const values = cycles.cycles.flatMap((c) => g.map((group) => free.filter((w) => w.group === group.group && w.monday >= c.from && w.monday <= c.to).reduce((sum, w) => sum + w[key], 0)));
    return freeDisplay(values.reduce((sum, n) => sum + n, 0) / values.length, cycles.weeks);
  };
  return [
    ["Rule violations", errs],
    ["Max Mon–Sun hours", `${a.check.maxWeekHours} h`],
    ["Min Mon–Sun hours", a.metrics.completeWeeks ? `${Math.min(...g.map((x) => x.weeklyHours.min))} h` : "n/a"],
    ["Max rolling 7-day hours", `${a.check.maxRolling7Hours} h`],
    ["Min free days per week", String(Math.min(...g.map((x) => x.freePerWeek.min)))],
    ["Weeks with a consecutive free pair", pct(g.reduce((s, x) => s + x.consecutivePairShare, 0) / g.length)],
    ["Full weekends off", pct(g.reduce((s, x) => s + x.weekendOffShare, 0) / g.length)],
    ["Sat–Sun time free (weekly average)", average("satSunHours")],
    ["Fri–Sat time free (weekly average)", average("friSatHours")],
    ["Sat–Sun chance to attend a 4 h event", attendanceAverage("satSunAttendance")],
    ["Fri–Sat chance to attend a 4 h event", attendanceAverage("friSatAttendance")],
    ["Sat–Sun time free per cycle (group average)", cycleAverage("satSunHours")],
    ["Fri–Sat time free per cycle (group average)", cycleAverage("friSatHours")],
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
            <th>Group</th><th>D</th><th>N</th><th>A</th><th>Hours</th><th>h/wk avg</th><th>h/wk min</th><th>h/wk max</th><th>7-day max</th>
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
              <td className="n">{g.weeklyHours.avg.toFixed(1)}</td><td className="n">{a.metrics.completeWeeks ? g.weeklyHours.min : "—"}</td><td className="n">{g.weeklyHours.max}</td><td className="n">{g.rolling7Max}</td>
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

const freeDisplay = (hours: number, weeks = 1) => `${Number(hours.toFixed(1))} / ${48 * weeks} h (${pct(hours / (48 * weeks))})`;

export function WeekendTime({ a }: { a: Analysis }) {
  const [eventHours, setEventHours] = useState(4);
  const weeks = useMemo(() => weekendFreeWeeks(a.schedule, a.metrics.window, eventHours), [a.schedule, a.metrics.window, eventHours]);
  const [selected, setSelected] = useState(a.schedule.groups[0]);
  const [page, setPage] = useState(0);
  const [cycleIndex, setCycleIndex] = useState(0);
  const group = a.schedule.groups.includes(selected) ? selected : a.schedule.groups[0];
  const rows = weeks.filter((w) => w.group === group);
  const lastPage = Math.max(0, Math.ceil(rows.length / 20) - 1);
  const currentPage = Math.min(page, lastPage);
  const cycles = a.metrics.cycles;
  const cycle = cycles?.cycles[Math.min(cycleIndex, cycles.cycles.length - 1)];
  return <div className="card">
    <h3>Chances of attending a weekend event</h3>
    <p>How likely is a group to be free for the entire event if its start time is outside their control?</p>
    <label>Event duration <select value={eventHours} onChange={(e) => setEventHours(+e.target.value)}>{[1, 2, 4, 6, 8, 12, 24].map((h) => <option key={h} value={h}>{h} {h === 1 ? "hour" : "hours"}</option>)}</select></label>
    <p className="muted">Estimate: every possible start time that lets the event finish within the selected two-day period is equally likely. Attendance means the whole event avoids scheduled shifts; travel, sleep and personal commitments are not included. The comparison summary uses a 4-hour event. Cycle percentages average the eligible start times across its weeks.</p>
    <p className="muted">Each pair runs from midnight to midnight over the two named days: 48 hours is 100% free. Shift time is deducted by clock duration, including overnight tails and unpaid time within a shift. Complete Monday–Sunday weeks only; a Sunday night after midnight falls outside Saturday–Sunday. Time before the schedule begins is not known.</p>
    <h3>Per rotation cycle</h3>
    {cycle && cycles ? <>
      <p className="muted">Full {cycles.weeks}-week cycle anchored to the schedule start. Totals are per group, based on the actual generated schedule and include handovers and exceptions.</p>
      <label>Cycle <select value={Math.min(cycleIndex, cycles.cycles.length - 1)} onChange={(e) => setCycleIndex(+e.target.value)}>{cycles.cycles.map((c, i) => <option key={c.from} value={i}>{c.from} to {c.to}</option>)}</select></label>
      <div className="scroll-x"><table className="t"><thead><tr><th>Group</th><th>Saturday–Sunday free</th><th>Sat–Sun attendance</th><th>Friday–Saturday free</th><th>Fri–Sat attendance</th></tr></thead><tbody>
        {a.schedule.groups.map((g) => { const inCycle = weeks.filter((w) => w.group === g && w.monday >= cycle.from && w.monday <= cycle.to); return <tr key={g}><th>{g}</th><td>{freeDisplay(inCycle.reduce((sum, w) => sum + w.satSunHours, 0), cycles.weeks)}</td><td>{pct(inCycle.reduce((sum, w) => sum + w.satSunAttendance, 0) / inCycle.length)}</td><td>{freeDisplay(inCycle.reduce((sum, w) => sum + w.friSatHours, 0), cycles.weeks)}</td><td>{pct(inCycle.reduce((sum, w) => sum + w.friSatAttendance, 0) / inCycle.length)}</td></tr>; })}
      </tbody></table></div>
    </> : <p className="muted">No complete cycle with a known length is available in the selected interval.</p>}
    <h3>Per week</h3>
    <div className="bar"><label>Group <select value={group} onChange={(e) => { setSelected(e.target.value); setPage(0); }}>{a.schedule.groups.map((g) => <option key={g}>{g}</option>)}</select></label>
      <button disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button><span>Page {currentPage + 1} of {lastPage + 1}</span><button disabled={currentPage >= lastPage} onClick={() => setPage(currentPage + 1)}>Next</button></div>
    <div className="scroll-x"><table className="t"><thead><tr><th>Week of</th><th>Saturday–Sunday free</th><th>Sat–Sun attendance</th><th>Friday–Saturday free</th><th>Fri–Sat attendance</th></tr></thead><tbody>
      {rows.slice(currentPage * 20, (currentPage + 1) * 20).map((w) => <tr key={w.monday}><th>{w.monday}</th><td>{freeDisplay(w.satSunHours)}</td><td>{pct(w.satSunAttendance)}</td><td>{freeDisplay(w.friSatHours)}</td><td>{pct(w.friSatAttendance)}</td></tr>)}
    </tbody></table></div>
    {!rows.length && <p className="muted">No complete weeks in the selected interval.</p>}
  </div>;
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
