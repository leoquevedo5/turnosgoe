import { useState } from "react";
import type { Analysis } from "../analysis";
import { GroupChip, groupColor } from "./GroupChip";

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const rg = (r: [number, number]) => (r[0] === r[1] ? `${r[0]}` : `${r[0]}–${r[1]}`);

type Level = "pass" | "warn" | "fail" | "info";

export function HolidaysPanel({ a }: { a: Analysis }) {
  const f = a.metrics.fairness;
  const groups = a.metrics.groups.map((g) => g.group);
  const [sel, setSel] = useState<string | null>(null);
  const multi = f.years.length > 1;
  const legalKeys = f.keys.filter((k) => k.legal);
  const spreadHol = f.spreads.holidayShifts;
  const gap = spreadHol[1] - spreadHol[0];

  // ---- hero: one plain verdict ----
  let level: Level = "pass";
  let title = "Holidays are shared evenly";
  if (!multi) {
    level = "info";
    title = "Pick at least two years to judge holiday fairness";
  } else if (f.maxStreak >= 4 || f.both2431 > 3) {
    level = "fail";
    title = "Some groups get the same holidays year after year";
  } else if (f.maxStreak >= 3 || f.both2431 > 0 || gap > 4) {
    level = "warn";
    title = "Holidays are mostly fair, with some repeats worth a look";
  } else if (f.repeats > 0) {
    title = "Holidays are shared evenly; a few repeat from one year to the next";
  }
  const icon = level === "pass" ? "✓" : level === "info" ? "i" : "!";
  const top = f.streaks[0];

  const eve = f.both2431List;
  const eveKey = new Set(eve.map((x) => `${x.group}|${x.year}`));
  const eveYears = [...new Set(eve.map((x) => x.year))];

  const mine = sel ? a.metrics.groups.find((g) => g.group === sel) : null;
  const maxShifts = Math.max(1, ...a.metrics.groups.map((g) => g.holidayShifts));

  return (
    <div>
      <div className={`hero ${level}`}>
        <div className="hero-icon">{icon}</div>
        <div>
          <div className="hero-kicker">Holidays · {f.years.length ? `${f.years[0]}–${f.years.at(-1)}` : "no full year in the interval"}</div>
          <div className="hero-title">{title}</div>
          <div className="hero-sub">
            {multi ? (
              <>
                Over {plural(f.years.length, "year")}, each group works between <b>{spreadHol[0]}</b> and <b>{spreadHol[1]}</b> legal-holiday shifts
                {gap === 0 ? " (exactly the same)" : ` (a gap of ${gap})`}.{" "}
                {f.repeats === 0 ? "Nobody works the same shift on the same holiday two years running." : <>A group works the same shift on the same holiday as the year before <b>{plural(f.repeats, "time")}</b>{top && top.len >= 2 ? `; the longest run is group ${top.group} on ${top.name}, ${top.fromYear}–${top.toYear}` : ""}.</>}{" "}
                {eve.length ? `The same group works the NIGHT of both 24 and 31 Dec ${plural(eve.length, "time")}: ${eve.slice(0, 4).map((x) => `${x.group} in ${x.year}`).join(", ")}${eve.length > 4 ? ", …" : ""}.` : "No group works the night shift on both 24 and 31 Dec in the same year."}
              </>
            ) : (
              "Widen the interval in the top bar (for example, 10 years) to compare years."
            )}
          </div>
        </div>
      </div>

      {multi && (
        <div className={`eve-callout ${eve.length ? "bad" : "good"}`} role={eve.length ? "alert" : undefined}>
          <div className="eve-head">
            <span className="eve-badge">{eve.length ? "24 + 31 DEC" : "24 + 31 DEC ✓"}</span>
            <b>
              {eve.length
                ? `The same group works the NIGHT shift on both 24 and 31 December in ${plural(eveYears.length, "year")} (${plural(eve.length, "group-year")}).`
                : "No group works the night shift on both 24 and 31 December in the same year."}
            </b>
          </div>
          {eve.length > 0 && (
            <ul className="eve-list">
              {eve.map((x) => (
                <li key={`${x.group}${x.year}`}>
                  <span className="eve-year">{x.year}</span>
                  <GroupChip groups={groups} g={x.group} flag />
                  <span>
                    works the <b>night of 24 Dec</b> and the <b>night of 31 Dec</b>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div className="muted" style={{ fontSize: 12 }}>
            Only night shifts are flagged, and a shift counts for the day it starts. A night on one date and a day shift on the other is <b>not</b> flagged, and neither is a night one year and a day shift the next. Flagged chips in the grid below carry a <b>24+31</b> tag.
          </div>
        </div>
      )}

      <div className="kpi">
        <div><b>{rg(spreadHol)}</b>legal-holiday shifts per group</div>
        <div><b className={f.repeats ? "warn" : "ok"}>{f.repeats}</b>same holiday as last year</div>
        <div><b className={f.maxStreak >= 3 ? "err" : f.maxStreak === 2 ? "warn" : "ok"}>{f.maxStreak || 0}</b>longest run in years</div>
        <div><b className={f.both2431 ? "warn" : "ok"}>{f.both2431}</b>24 + 31 Dec, same group</div>
        <div><b>{rg(f.spreads.eveNights)}</b>24/31 Dec nights per group</div>
      </div>

      <div className="card">
        <h2>Who works each holiday</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Every chip is a group working a shift that <i>starts</i> on that holiday: ☀ day, ☾ night. A <span style={{ color: "var(--bad)", fontWeight: 700 }}>red ring</span> means that group worked the same shift on the same holiday last year; a <span className="tag2431">24+31</span> tag on a Nochebuena / Nochevieja night means the same group works the night of both dates that year. For 24 and 31 Dec only nights count: a day shift is never ringed or tagged.
        </p>
        <div className="gsel" style={{ marginBottom: 6 }}>
          <span className="muted">Highlight my group:</span>
          <button className={sel === null ? "" : "off"} onClick={() => setSel(null)}><span className="gchip" style={{ borderColor: "#666" }}><b>All</b></span></button>
          {groups.map((g) => (
            <button key={g} className={sel === null || sel === g ? "" : "off"} onClick={() => setSel(sel === g ? null : g)} title={`Show only group ${g}`}>
              <GroupChip groups={groups} g={g} />
            </button>
          ))}
        </div>
        {mine && (
          <p className="explain" style={{ margin: "6px 0" }}>
            Group <b>{mine.group}</b> works <b>{mine.holidayShifts}</b> legal-holiday shifts ({mine.holidayShifts - mine.holidayNights} day, {mine.holidayNights} night) and <b>{mine.eveNights}</b> night{mine.eveNights === 1 ? "" : "s"} on 24/31 Dec
            {mine.longestHolidayStreak && mine.longestHolidayStreak.len >= 2 ? `; its longest run is ${mine.longestHolidayStreak.holiday} for ${mine.longestHolidayStreak.len} years in a row` : "; it never repeats a holiday in consecutive years"}.
          </p>
        )}
        <div className="scroll-x">
          <table className="hgrid">
            <thead>
              <tr><th />{f.years.map((y) => <th key={y}>{y}</th>)}</tr>
            </thead>
            <tbody>
              {f.keys.map((k) => (
                <tr key={k.key}>
                  <th>{k.name}{k.legal ? "" : " *"}</th>
                  {f.years.map((y, i) => {
                    const c = f.matrix[k.key][y];
                    const prev = i > 0 && f.years[i - 1] === y - 1 ? f.matrix[k.key][y - 1] : undefined;
                    const isEve = k.key === "nochebuena" || k.key === "nochevieja";
                    const chip = (g: string, shift: "D" | "N") => {
                      const both = isEve && shift === "N" && eveKey.has(`${g}|${y}`);
                      const repeated = prev?.[shift] === g && (!isEve || shift === "N");
                      return (
                        <GroupChip key={shift} groups={groups} g={g} mark={shift === "D" ? "☀" : "☾"} dim={sel !== null && sel !== g} ring={repeated} flag={both}
                          title={`${k.name} ${y}: group ${g}, ${shift === "D" ? "day" : "night"} shift${repeated ? " (same shift last year)" : ""}${both ? " — the same group also works the night of the other eve this year" : ""}`}>
                          {both && <span className="tag2431">24+31</span>}
                        </GroupChip>
                      );
                    };
                    return <td key={y}>{c ? <>{c.D && chip(c.D, "D")}{c.N && chip(c.N, "N")}</> : "—"}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted">* 24 and 31 Dec are not legal holidays but are tracked; only night shifts count there, for both the same-year pair and consecutive years. {legalKeys.length} legal holidays per year; the “3 and 5 Aug holidays” switch in the top bar adds the San Salvador ones.</p>
      </div>

      <div className="two">
        <div className="card hbars">
          <h2>Total holiday load per group</h2>
          <div className="legend">
            <span><span className="sw" style={{ background: "#666" }} />solid = day shift</span>
            <span><span className="sw hatch" style={{ background: "#666" }} />striped = night shift</span>
          </div>
          {a.metrics.groups.map((g) => {
            const day = g.holidayShifts - g.holidayNights;
            const c = groupColor(groups, g.group);
            return (
              <div className="row" key={g.group}>
                <GroupChip groups={groups} g={g.group} />
                <div className="stack" title={`Group ${g.group}: ${day} day + ${g.holidayNights} night legal-holiday shifts`}>
                  <div style={{ width: `${(day / maxShifts) * 100}%`, background: c }} />
                  <div className="hatch" style={{ width: `${(g.holidayNights / maxShifts) * 100}%`, background: c }} />
                </div>
                <span className="muted"><b style={{ color: "var(--text)" }}>{g.holidayShifts}</b> shifts ({day} ☀ + {g.holidayNights} ☾) · {g.eveNights} on 24/31 Dec</span>
              </div>
            );
          })}
        </div>

        <div className="card">
          <h2>Same holiday, year after year</h2>
          {f.streaks.length === 0 ? (
            <p className="ok">✓ No group works the same shift on the same holiday in consecutive years.</p>
          ) : (
            <ul className="plain">
              {f.streaks.slice(0, 12).map((t, i) => (
                <li key={i}>
                  <GroupChip groups={groups} g={t.group} />
                  <span className={t.len >= 3 ? "err" : ""}>
                    works <b>{t.name}</b>{t.shift ? ` (${t.shift === "D" ? "day" : "night"} shift)` : ""} {plural(t.len, "year")} in a row ({t.fromYear}–{t.toYear}){t.len >= 3 ? " — worth swapping" : ""}
                  </span>
                </li>
              ))}
              {f.streaks.length > 12 && <li className="muted">… and {f.streaks.length - 12} more.</li>}
            </ul>
          )}
          <p className="muted">Looking for a fix? The <b>Trades</b> tab plans swaps between groups, and <b>Optimise</b> re-orders the admin stints to spread holidays.</p>
        </div>
      </div>
    </div>
  );
}
