import { useState } from "react";
import { priorityHoliday, priorityHolidayShifts } from "@rotation/engine";
import type { Analysis } from "../analysis";
import { GroupChip, groupColor } from "./GroupChip";

const plural = (n: number, w: string) => `${n} ${n === 1 ? w : ({ "año": "años", "vez": "veces", "grupo-año": "grupos-año" } as Record<string, string>)[w] ?? `${w}s`}`;
const rg = (r: [number, number]) => (r[0] === r[1] ? `${r[0]}` : `${r[0]}–${r[1]}`);

type HolidayShiftRow = ReturnType<typeof priorityHolidayShifts>[number];

function HolidayShiftChart({ title, description, rows }: { title: string; description?: string; rows: HolidayShiftRow[] }) {
  const groups = rows.map((row) => row.group);
  const max = Math.max(1, ...rows.map(({ day, night }) => day + night));

  return (
    <section className="card hbars" aria-label={title}>
      <h2>{title}</h2>
      {description && <p className="muted">{description}</p>}
      <div className="legend">
        <span><span className="sw" style={{ backgroundColor: "#666" }} />sólido = turno diurno</span>
        <span><span className="sw hatch" style={{ backgroundColor: "#666" }} />rayado = turno nocturno</span>
      </div>
      {rows.map(({ group, day, night, eveNights }) => {
        const color = groupColor(groups, group);
        return (
          <div className="row" key={group}>
            <GroupChip groups={groups} g={group} />
            <div className="stack" title={`Grupo ${group} · ${day} turnos diurnos y ${night} nocturnos`}>
              {day > 0 && <div style={{ width: `${day / max * 100}%`, backgroundColor: color }} />}
              {night > 0 && <div className="hatch" style={{ width: `${night / max * 100}%`, backgroundColor: color }} />}
            </div>
            <span className="muted">
              <b style={{ color: "var(--text)" }}>{day + night}</b> {day + night === 1 ? "turno" : "turnos"} ({day} ☀ + {night} ☾) · {eveNights} el 24/31 dic.
            </span>
          </div>
        );
      })}
    </section>
  );
}

type Level = "pass" | "warn" | "fail" | "info";

export function HolidaysPanel({ a }: { a: Analysis }) {
  const f = a.metrics.fairness;
  const groups = a.metrics.groups.map((g) => g.group);
  const [selectedGroup, setSel] = useState<string | null>(null);
  const sel = selectedGroup && groups.includes(selectedGroup) ? selectedGroup : null;
  const multi = f.years.length > 1;
  const legalKeys = f.keys.filter((k) => k.legal);
  const spreadHol = f.spreads.holidayShifts;
  const gap = spreadHol[1] - spreadHol[0];

  // ---- hero: one plain verdict ----
  let level: Level = "pass";
  let title = "Los festivos están repartidos de manera equilibrada";
  if (!multi) {
    level = "info";
    title = "Elige al menos dos años para evaluar el reparto de festivos";
  } else if (f.maxStreak >= 4 || f.both2431 > 3) {
    level = "fail";
    title = "Algunos grupos trabajan los mismos festivos año tras año";
  } else if (f.maxStreak >= 3 || f.both2431 > 0 || gap > 4) {
    level = "warn";
    title = "El reparto es bastante equilibrado, pero conviene revisar algunas repeticiones";
  } else if (f.repeats > 0) {
    title = "Los festivos están repartidos de manera equilibrada, con algunas repeticiones";
  }
  const icon = level === "pass" ? "✓" : level === "info" ? "i" : "!";
  const priorityStreaks = f.streaks.filter((t) => priorityHoliday(t.key));
  const otherStreaks = f.streaks.filter((t) => !priorityHoliday(t.key));
  const priorityRepeats = priorityStreaks.reduce((sum, t) => sum + t.len - 1, 0);
  const top = priorityStreaks[0] ?? f.streaks[0];

  const eve = f.both2431List;
  const eveKey = new Set(eve.map((x) => `${x.group}|${x.year}`));
  const eveYears = [...new Set(eve.map((x) => x.year))];

  const mine = sel ? a.metrics.groups.find((g) => g.group === sel) : null;
  const allHolidayShifts = a.metrics.groups.map((g) => ({
    group: g.group,
    day: g.holidayShifts - g.holidayNights,
    night: g.holidayNights,
    eveNights: g.eveNights,
  }));
  const priorityShifts = priorityHolidayShifts(a.schedule, a.metrics.window);

  return (
    <div>
      <div className={`hero ${level}`}>
        <div className="hero-icon">{icon}</div>
        <div>
          <div className="hero-kicker">Festivos · {f.years.length ? `${f.years[0]}–${f.years.at(-1)}` : "ningún año completo en el intervalo"}</div>
          <div className="hero-title">{title}</div>
          <div className="hero-sub">
            {multi ? (
              <>
                En {plural(f.years.length, "año")}, cada grupo trabaja entre <b>{spreadHol[0]}</b> y <b>{spreadHol[1]}</b> turnos en festivos legales
                {gap === 0 ? " (exactamente lo mismo)" : ` (una diferencia de ${gap})`}.{" "}
                {f.repeats === 0 ? "Nadie trabaja el mismo turno en el mismo festivo dos años seguidos." : <>Un grupo trabaja el mismo turno en el mismo festivo que el año anterior <b>{plural(f.repeats, "vez")}</b>{top && top.len >= 2 ? `; ${priorityStreaks.length ? "una repetición prioritaria" : "la racha más larga"} es del grupo ${top.group} en ${top.name}, ${top.fromYear}–${top.toYear}` : ""}.</>}{" "}
                {eve.length ? `Un mismo grupo trabaja las NOCHES del 24 y 31 de diciembre ${plural(eve.length, "vez")}: ${eve.slice(0, 4).map((x) => `${x.group} en ${x.year}`).join(", ")}${eve.length > 4 ? ", …" : ""}.` : "Ningún grupo trabaja las noches del 24 y 31 de diciembre en el mismo año."}
              </>
            ) : (
              "Amplía el intervalo en la barra superior (por ejemplo, a 10 años) para comparar años."
            )}
          </div>
        </div>
      </div>

      {multi && (
        <div className={`eve-callout ${eve.length ? "bad" : "good"}`} role={eve.length ? "alert" : undefined}>
          <div className="eve-head">
            <span className="eve-badge">{eve.length ? "24 + 31 DIC" : "24 + 31 DIC ✓"}</span>
            <b>
              {eve.length
                ? `Un mismo grupo trabaja las NOCHES del 24 y 31 de diciembre en ${plural(eveYears.length, "año")} (${plural(eve.length, "grupo-año")}).`
                : "Ningún grupo trabaja las noches del 24 y 31 de diciembre en el mismo año."}
            </b>
          </div>
          {eve.length > 0 && (
            <ul className="eve-list">
              {eve.map((x) => (
                <li key={`${x.group}${x.year}`}>
                  <span className="eve-year">{x.year}</span>
                  <GroupChip groups={groups} g={x.group} flag />
                  <span>
                    trabaja la <b>noche del 24 de diciembre</b> y la <b>noche del 31 de diciembre</b>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div className="muted" style={{ fontSize: 12 }}>
            Solo se marcan los turnos nocturnos, que cuentan para el día en que empiezan. Una noche en una fecha y un turno diurno en la otra <b>no</b> se marcan, ni tampoco una noche un año y un turno diurno el siguiente. Las fichas marcadas llevan la etiqueta <b>24+31</b>.
          </div>
        </div>
      )}

      <div className="kpi">
        <div><b>{rg(spreadHol)}</b>turnos en festivos por grupo</div>
        <div><b className={priorityRepeats ? "err" : "ok"}>{priorityRepeats}</b>repeticiones prioritarias: 24/31 dic. y 1 ene.</div>
        <div><b className={f.repeats - priorityRepeats ? "warn" : "ok"}>{f.repeats - priorityRepeats}</b>repeticiones en otros festivos</div>
        <div><b className={f.maxStreak >= 3 ? "err" : f.maxStreak === 2 ? "warn" : "ok"}>{f.maxStreak || 0}</b>racha máxima en años</div>
        <div><b className={f.both2431 ? "warn" : "ok"}>{f.both2431}</b>24 y 31 dic., mismo grupo</div>
        <div><b>{rg(f.spreads.eveNights)}</b>noches del 24/31 dic. por grupo</div>
      </div>

      <div className="card">
        <h2>Quién trabaja cada festivo</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Cada ficha representa un grupo cuyo turno <i>empieza</i> ese festivo: ☀ día, ☾ noche. Los días administrativos en festivos se consideran libres y no se cuentan. Un <span style={{ color: "var(--bad)", fontWeight: 700 }}>círculo rojo</span> indica que el grupo trabajó el mismo turno en ese festivo el año anterior; la etiqueta <span className="tag2431">24+31</span> indica que trabaja las noches de ambas fechas ese año. Para el 24 y 31 de diciembre solo cuentan las noches.
        </p>
        <div className="gsel" style={{ marginBottom: 6 }}>
          <span className="muted">Mostrar:</span>
          <button className={sel === null ? "" : "off"} aria-pressed={sel === null} onClick={() => setSel(null)}><span className="gchip" style={{ borderColor: "#666" }}><b>Todos</b></span></button>
          {groups.map((g) => (
            <button key={g} className={sel === g ? "" : "off"} aria-pressed={sel === g} onClick={() => setSel(g)} title={`Mostrar solo el grupo ${g}`}>
              <GroupChip groups={groups} g={g} />
            </button>
          ))}
        </div>
        {mine && (
          <p className="explain" style={{ margin: "6px 0" }}>
            El grupo <b>{mine.group}</b> trabaja <b>{mine.holidayShifts}</b> turnos en festivos ({mine.holidayShifts - mine.holidayNights} diurnos y {mine.holidayNights} nocturnos) y <b>{mine.eveNights}</b> noches del 24/31 de diciembre
            {mine.longestHolidayStreak && mine.longestHolidayStreak.len >= 2 ? `; su racha más larga es ${mine.longestHolidayStreak.holiday} durante ${mine.longestHolidayStreak.len} años seguidos` : "; no repite un festivo en años consecutivos"}.
          </p>
        )}
        <div className="scroll-x">
          <table className="hgrid">
            <thead>
              <tr><th />{f.years.map((y) => <th key={y}>{y}</th>)}</tr>
            </thead>
            <tbody>
              {[...f.keys.filter((k) => priorityHoliday(k.key)), ...f.keys.filter((k) => !priorityHoliday(k.key))].map((k) => (
                <tr key={k.key}>
                  <th>{k.name}{k.legal ? "" : " *"}{priorityHoliday(k.key) ? " · prioridad" : ""}</th>
                  {f.years.map((y, i) => {
                    const c = f.matrix[k.key][y];
                    const prev = i > 0 && f.years[i - 1] === y - 1 ? f.matrix[k.key][y - 1] : undefined;
                    const isEve = k.key === "nochebuena" || k.key === "nochevieja";
                    const chip = (g: string, shift: "D" | "N") => {
                      const both = isEve && shift === "N" && eveKey.has(`${g}|${y}`);
                      const repeated = prev?.[shift] === g && (!isEve || shift === "N");
                      return (
                        <GroupChip key={shift} groups={groups} g={g} mark={shift === "D" ? "☀" : "☾"} ring={repeated} flag={both}
                          title={`${k.name} ${y}: grupo ${g}, turno ${shift === "D" ? "diurno" : "nocturno"}${repeated ? " (mismo turno el año anterior)" : ""}${both ? " — el mismo grupo también trabaja la noche de la otra fecha este año" : ""}`}>
                          {both && <span className="tag2431">24+31</span>}
                        </GroupChip>
                      );
                    };
                    const dayGroup = c?.D && (sel === null || c.D === sel) ? c.D : undefined;
                    const nightGroup = c?.N && (sel === null || c.N === sel) ? c.N : undefined;
                    return <td key={y}>{dayGroup || nightGroup ? <>{dayGroup && chip(dayGroup, "D")}{nightGroup && chip(nightGroup, "N")}</> : <span className="muted" aria-label={c ? (sel ? `El grupo ${sel} no tiene turno registrado` : "Sin turnos registrados") : "Fecha fuera del intervalo"}>—</span>}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted">* El 24 y 31 de diciembre no son festivos legales, pero se registran; solo cuentan los turnos nocturnos, tanto para la pareja en el mismo año como para años consecutivos. Hay {legalKeys.length} festivos legales al año; la opción «3 y 5 de agosto» agrega los de San Salvador.</p>
      </div>

      <div className="two">
        <div>
          <HolidayShiftChart title="Turnos en festivos por grupo" rows={allHolidayShifts} />
          <HolidayShiftChart
            title="Turnos en festivos prioritarios por grupo"
            description="El total incluye las noches del 24 y 31 de diciembre y los turnos de día y de noche del 1 de enero."
            rows={priorityShifts}
          />
        </div>

        <div className="card">
          <h2>Repeticiones de máxima prioridad</h2>
          <p className="muted">Nochebuena, Nochevieja y Año Nuevo se revisan primero.</p>
          {priorityStreaks.length === 0 ? <p className="ok">✓ No hay repeticiones en estas fechas.</p> : (
            <ul className="plain">
              {priorityStreaks.map((t, i) => (
                <li key={i}><GroupChip groups={groups} g={t.group} /><span>trabaja <b>{t.name}</b>{t.shift ? ` (turno ${t.shift === "D" ? "diurno" : "nocturno"})` : ""} durante {plural(t.len, "año")} seguidos ({t.fromYear}–{t.toYear})</span></li>
              ))}
            </ul>
          )}
          <h2>Repeticiones en otros festivos</h2>
          {otherStreaks.length === 0 ? (
            <p className="ok">✓ No hay repeticiones en los demás festivos.</p>
          ) : (
            <ul className="plain">
              {otherStreaks.slice(0, 12).map((t, i) => (
                <li key={i}>
                  <GroupChip groups={groups} g={t.group} />
                  <span className={t.len >= 3 ? "err" : ""}>
                    trabaja <b>{t.name}</b>{t.shift ? ` (turno ${t.shift === "D" ? "diurno" : "nocturno"})` : ""} durante {plural(t.len, "año")} seguidos ({t.fromYear}–{t.toYear}){t.len >= 3 ? " — conviene valorar un intercambio" : ""}
                  </span>
                </li>
              ))}
              {otherStreaks.length > 12 && <li className="muted">… y {otherStreaks.length - 12} más.</li>}
            </ul>
          )}
          <p className="muted">Para mejorar el reparto, <b>Intercambios</b> planifica cambios entre grupos y <b>Optimizar</b> reordena los períodos administrativos.</p>
        </div>
      </div>
    </div>
  );
}
