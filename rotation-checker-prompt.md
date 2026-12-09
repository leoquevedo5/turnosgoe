# Prompt: build "Rotation Checker", a TypeScript/React app to define, generate and audit 24/7 shift rotations

You are starting a new repository. Build a lightweight web app (TypeScript, React, Node) that lets an operations manager in El Salvador **define shift-rotation proposals, generate their day-by-day schedules for any date range, and check them programmatically**: labour rules, admin coverage, free days, rest, holiday fairness over many years, equality between groups, trades, and premium pay. It must ship with the proposals listed below already seeded, and make it easy to add colleagues' proposals (as JSON, or imported from their usual Excel layout).

Everything below comes from a long design session. Treat the rules, definitions and reference results as the specification. Where something is ambiguous, implement it as a configurable option with the stated default, and note the choice in the README.

---

## 1. Tech stack and repo layout

- Node 20+, TypeScript strict mode, pnpm or npm workspaces. Keep dependencies minimal.
- `packages/engine`: pure TypeScript library, no DOM and no React. All domain logic lives here: schedule generation, rule checks, metrics, holidays, pay, trades. 100% deterministic.
- `apps/web`: Vite + React + TypeScript. Client-side only; no backend needed. Persist user-defined proposals in `localStorage`, with JSON import/export.
- `apps/cli`: Node script (`tsx`) that runs any proposal over any interval and prints/exports results (JSON, CSV). Useful for batch-checking colleagues' proposals and for CI.
- Tests: Vitest in `packages/engine`, including the golden reference tests in section 12.
- Excel import/export: SheetJS (`xlsx`) in the web app and CLI.
- Dates: use plain ISO date strings and integer day offsets in the engine, so there are no time-zone bugs. Treat all times as local wall-clock time in America/El_Salvador, which has no DST.

---

## 2. Domain vocabulary

- **Groups**: crews named by letters (`A`–`E` for 5 groups, `A`–`F` for 6). Crews are mixed: nobody is day-only or night-only.
- **Shift types** (configurable per proposal; the defaults are the 12 h design):
  - `D`: day, 08:00–20:00, 12 h counted.
  - `N`: night, 20:00–08:00 next day, 12 h counted. **No lunch deduction on rotation shifts.**
  - `A`: administrative ("turno administrativo"), Mon–Fri 08:00–17:00, **counted as 8 h** (1 h unpaid lunch).
  - The current, baseline rotation uses `D` = 08:00–16:00 (8 h) and `N` = 16:00–08:00 next day (16 h, one continuous jornada).
- **Day codes in a per-group daily sequence**:
  - `D`, `N`, `A` = a shift or admin day **starting** that calendar day.
  - `O` = no shift starts, but the person comes off a night that morning ("salida de noche"). Not a free day.
  - `L` = fully free day ("día libre"): zero worked clock hours that calendar day.
  - Define them generically: `L` = a calendar day with 0 worked clock hours; `O` = a day with no shift start but >0 worked hours. Patterns may contain `L`/`O`, but they are derived and recomputed after any change.
- **Pattern / rows**: a rotation pattern is R rows of 7 codes (Mon..Sun). Rotating groups use a **week-offset** structure: rotation slot `s` on calendar week `w` (weeks start Monday) does row `(w + s) mod R`. With R rows and R rotating slots, every calendar day has exactly one `D` and one `N` across the slots. This requirement is enforced and checked.
- **Admin group**: when admin is enabled, exactly one group is out of the rotation on admin (Mon–Fri `A`, Sat/Sun `L`) for a **stint** of some weeks. At each changeover, the next group in the admin order leaves its slot to go on admin. The returning admin group takes over **that same slot** (this is what "C x A" means in their sheets: C covers A's position).

---

## 3. Requirements and rules (hard checks, thresholds configurable)

1. **Coverage**: every calendar day has exactly 1 `D` and 1 `N` (24/7 = 168 h of coverage a week).
2. **Admin coverage**: when admin is enabled, someone is on `A` every Monday–Friday. Allowed exception (see handover): the outgoing group's Monday when it comes off a Sunday night.
3. **Weekly hours cap**: at most **40 h per calendar week (Mon 00:00 – Sun 24:00)**, counted in clock hours actually worked inside that week. A Sunday 20:00–08:00 night counts 4 h in its week and 8 h in the next. Admin day = 8 h. Also report (but don't fail by default) the **max hours in any rolling 7-day window**, because a stricter reading of "any week" is possible.
4. **Free days**: at least **2 `L` days in every calendar week**, preferably **2 consecutive**; weekend (Sat+Sun) rest preferred. Report weeks with fewer than 2 and weeks without a consecutive pair.
5. **Rest**:
   - After a **night**: at least **24 h** until the next shift of any kind. This is rigid and never relaxed.
   - Between other shifts: 24 h by default. Configurable exceptions, each **counted and reported**: day→day next morning (12 h), day→admin (12 h), admin→day (15 h). Admin→admin is always fine.
   - Nights can never be back to back (that would be 12 h after a night).
6. **Day/night balance**: over any 4–8-week window, and over the whole period, every group should get equal day and night shifts. Report the spread.
7. **Admin stint length is flexible**, but stable lengths are preferred. Default admin order is A → B → D → E → C, cyclic. With 6 groups, F is appended (A → B → D → E → C → F). That position for F is an assumption; make the order editable.
8. **Handover policies** (selectable per proposal):
   - `skipMondayAfterNight` (current default): if the outgoing group's last rotation day (Sunday) is a night ending Monday 08:00, it simply doesn't show up to admin that Monday. Those 8 night hours count for its Monday, and admin starts Tuesday. If the outgoing group's Sunday is a day shift, admin on Monday follows a 12 h rest; flag it as a short rest.
   - `returningCoversSunday` (older v1 policy): any shift the outgoing group would start on Sunday at 08:00 or later is worked by the returning admin group instead.
9. **Holiday fairness** (multi-year, default 10 years 2027–2036): avoid the same group working the same holiday in consecutive years; avoid the same group working both 24 and 31 Dec (especially both nights); balance holiday shifts across groups.
10. **Trades** ("cambios"): people trade shifts like-for-like (day for day, night for night), and every rule must still hold for both people after the trade. Staff value strategic trades: today, 1 trade can give 5 days off and 2 trades a full week.

The UI must let the user toggle and re-parameterise every threshold: weekly cap, min free days, rest hours, allowed short-rest types, admin hours, holiday set and holiday surcharge.

---

## 4. Holidays (El Salvador)

- Legal paid holidays (Código de Trabajo Art. 190): 1 Jan; Holy Thursday, Holy Friday and Holy Saturday (Easter − 3, −2, −1); 1 May; 10 May; 17 Jun; 6 Aug; 15 Sep; 2 Nov; 25 Dec. That's 11 days. Optional toggle (off by default): 3 Aug and 5 Aug for the San Salvador district.
- Culturally important, tracked but not legal holidays: **24 Dec (Nochebuena)** and **31 Dec (Nochevieja)**.
- Compute Easter with the anonymous Gregorian algorithm. Check: 2027 Easter = 28 Mar, so Holy Thursday is 25 Mar 2027.
- **"Group works holiday X"** = the group has a `D` or `N` that **starts** on that date. (For pay, the hours falling on the holiday date count, including the 00:00–08:00 tail of a night that started the previous evening.)
- An admin day falling on a holiday is a paid day off.

---

## 5. Schedule generation model

A proposal generates, for a chosen interval, a per-group daily code sequence. Support these generators, which can be combined:

1. **Pattern + slots + admin stints** (main model):
   - Inputs: `rows` (R × 7 codes), `groups`, `adminEnabled`, `adminOrder`, `stints`, `startDate` (a Monday), `initialAdmin`, `initialSlots` (default: the non-admin groups in alphabetical order map to slots 0..R−1), and `handoverPolicy`.
   - `stints` can be `{type:"fixed", first:n, length:k}` (the first stint can differ, to line up the start), `{type:"list", lengths:[...]}`, or a periodic list.
   - At each changeover week `w`: `out` = next group in the admin order, `in` = current admin. `in` takes `out`'s slot from week `w`, and `out` does admin weeks `AAAAALL`. Apply the handover policy.
   - After generating, recompute `L`/`O` from worked clock hours.
2. **Embedded admin, no separate admin group** (the v2 idea): all groups rotate, and `A` codes appear inside the pattern rows. Group k (A=0, B=1, …) on week w does row `(w + k + cum(w)) mod R`.
   - Optional **annual adjustment weeks**: in a given week (default: the first Monday on or after 8 Jan), the codes come from an explicit "bridge" table, and `cum` increases by `delta` from the following week.
3. **Explicit schedule**: a CSV/JSON of (date, group, code), or an import from their Excel layout (section 10).
4. **Overrides**: a list of manual changes `{date, group, code}` (used for trades and holiday swaps), applied last.

The engine must work **for any interval**, even one starting mid-cycle or mid-week. Generators define the schedule from `startDate`, and the analysis window `[from, to]` is independent of it. Handle partial weeks at the edges: report them, but exclude them from weekly-cap and free-day checks unless the user asks otherwise.

---

## 6. Checks and metrics (all for an arbitrary `[from, to]`)

**Rule check output**: a list of violations `{date, group, rule, detail}`. Rules: coverage, admin coverage, weekly hours over the cap, free days under the minimum, no consecutive free pair, rest after night, short rests (by type), same-day conflicts.

**Per-group metrics**:
- Totals of `D`, `N`, `A` shifts and of hours.
- Weekly hours: average, max and distribution, plus the rolling-7-day max.
- Free days: average and minimum per week, share of weeks with a consecutive pair, full weekends off (Sat and Sun both `L`) as a share of weeks.
- Longest run of `L` days, and longest stretch without an `L` day.
- Admin weeks.
- Holiday shifts (legal only), of which nights.
- 24/31 Dec nights.
- Years working both 24 and 31 Dec (any shift).
- Longest same-holiday streak in consecutive years.
- Monthly and annual hours.
- Weeks with no `L` at all (rest-day risk under Art. 171–175).

**Proposal-level fairness metrics**:
- `repeats`: sum over the 13 dates (11 legal + 24 and 31 Dec) and consecutive year pairs of |groups working it in year y ∩ groups working it in year y+1|.
- `maxStreak`: the longest run of consecutive years in which one group works the same holiday. Also count streaks of 3 or more.
- `both2431`: (group, year) pairs working both 24 and 31 Dec with any shift; also report pairs where both are nights.
- Spreads: holiday shifts per group (min–max), 24/31 nights per group, admin weeks per group, D and N per group.
- A configurable composite fairness score, used by the optimisers in section 9. Default weights: 100 × maxStreak + 30 × streaks≥3 + 1 × repeats + 300 × both2431 + 25 × holidaySpread + 40 × eveSpread + 10 × adminWeeksSpread + 2 × (D spread + N spread).

**Handover report**: every changeover, with who leaves and who returns, the outgoing group's Sunday code (`L`/`O`/`N`/`D`), and whether Monday admin was skipped.

---

## 7. Pay model (El Salvador; every parameter editable, not legal advice)

- Hourly base = monthly salary ÷ 30 ÷ 8. The default example salary is $800.
- Day hours are 06:00–19:00; night hours are 19:00–06:00 (Art. 161). A jornada with more than 4 night hours is a night jornada. Ordinary maximum: 8 h for a day jornada, 7 h for a night jornada. Weekly limits are 44 h (day) and 39 h (night).
- Per jornada: the first 8 h (day jornada) or 7 h (night jornada) are ordinary; the rest is overtime. Classify each hour as day or night by the clock.
- Hour value multipliers: ordinary day 1 (covered by salary); ordinary night 1 + night surcharge (25%, Art. 168); overtime day 1 + OT surcharge (100%, Art. 169); overtime night 1 + 100% + 25% = 2.25×. Make OT-night configurable, since some read it as 2.5×.
- Extra pay for an hour = multiplier − (1 if it's an ordinary hour, already in the salary, else 0).
- Holidays (Arts. 190–192): every hour worked on the holiday date adds multiplier × holiday surcharge. The default surcharge is 100%; offer 200% for payrolls that pay the worked holiday on top of the paid day off.
- Admin days: 8 ordinary day hours, so no extra pay.
- **Continuous same-person coverage is one jornada.** If a group's consecutive shift blocks touch (e.g. 16–24 then 00–08), merge them into one jornada for both pay and rest. Also offer the alternative reading, "paid as separate 8 h shifts", for the baseline.
- Express extra pay as **% of salary for a period** = extra base-hours ÷ (days in period × 8).
- Pay approaches to compute and compare:
  1. Flat average: one % for everyone every month, admin included.
  2. As worked: per period.
  3. Flat in rotation months, none in admin months, holidays as worked.
  4. Hybrid: flat OT + night pay, holidays as worked.
  5. Compliant flat: the max of the as-worked periods.
- **Benefits-offset what-if** (count only the part above the legal minimum): offset % per month = Σ(paid days − legal minimum days) ÷ 30 ÷ 12. Defaults:
  - aguinaldo 30 days paid vs a 15-day minimum (19 or 21 with seniority);
  - June bonus 30 vs 0;
  - vacation extra on top of the month's normal salary 20 vs 4.5 (30% of 15 days).
  
  Show the net flat % and the gap against the **current flat 10%** monthly extra.
- Flag, without blocking: overtime is meant to be occasional; special schedules may need approval from the Dirección General de Trabajo; working the weekly rest day adds at least 50% plus a compensatory day.

---

## 8. Trades and holiday swaps

- `findTrades(schedule, group, date, window=±14 days)`: list every like-for-like swap. The group gives its shift on day i to partner p, who is free (`L`) that day; p gives back a shift of the same type on day j, where the group is `L`. Both resulting sequences must pass every rule in section 3, and the result is shown as a diff.
- `bestBreakWithTrades(group, nTrades)`: the longest `L` block that includes a weekend reachable with 1 or 2 trades, per pattern and per dated schedule. Prior analysis: in the backup "Puente" pattern, 1 Thursday day-for-day trade turned a 5-day break into 7 days. In "Flex", 1 night trade gave 5 days and 2 trades gave 7. Trades between groups two weeks apart in a 4-week pattern were mutual: both people got the same benefit.
- `planHolidaySwaps(schedule, years)`: process years in order. For each holiday where a group repeats last year's holiday, find a like-for-like swap with a group that didn't work it last year (non-holiday return date within ±14 days, all rules hold). Report how many swaps there are per year and which repeats are left. Options: allow a 44 h week and/or a 1-free-day week **only in swap weeks**.
- Known structural result to reproduce: in **Ritmo 5** (a D,N,O,L,L cycle), no 1-for-1 like-for-like trade is ever possible under these rules. The groups' phases interlock, so when a partner works the matching shift you're always working or on `O`. Descanso does allow trades.

---

## 9. Optimisers (nice to have; implement after the core works)

- **Stint optimiser**: choose admin stint lengths (bounds 2–8, a stability penalty for |length − preferred|, and a forbidden "Sunday day shift then admin" exit) to minimise the fairness score. Use simulated annealing: one evaluation takes about 3 ms in Python, so tens of thousands of iterations are fine in a Web Worker or the CLI.
- **Pattern search** (optional, CLI only): enumerate or search week-offset patterns that satisfy the rules. Prior work used a CP-SAT model; a backtracking search over columns with pruning is enough for R ≤ 5.
- **Annual adjustment search** (embedded-admin model): choose the yearly `delta` to minimise the fairness score. Bridge weeks must be supplied or solved separately.

---

## 10. Import of their Excel layout ("HORARIO DEL PERSONAL DE OPERACIÓN")

Colleagues will submit proposals in this layout, so make the importer robust.

- One sheet. A title in row 1. A header row with `LUN MAR MIE/MIÉ JUE VIE SAB/SÁB DOM` in columns B–H.
- Then repeating weekly blocks:
  - a **date row** with 7 dates in B–H (real Excel dates or text like `10-ago-26`, `1-sept-26`, with Spanish month abbreviations);
  - then **shift rows**, each with a time-range label in column A (`0-8`, `8-16`, `16-24`, or `8-20`, `20-8`, `8-17`) and a group letter per day in B–H (blank = nobody, which is allowed in the admin row);
  - column I holds notes. In the 8-h-crew format, the notes are `" E x C"` (E covers C's slot), `TURNO "C"` and `DE DIA`, meaning group C is on admin that week. In the 12 h format, the `8-17` row carries the admin letter directly.
- Convert to shift blocks with clock times. **Merge touching blocks of the same group** (e.g. `16-24` on Monday plus `0-8` on Tuesday, both by the same group, is one 16 h jornada starting Monday 16:00).
- Fixture: `HORARIO_5GRUPOS_SAMPLE.xlsx` (the user will add it to `fixtures/`). It covers 2 Nov 2026 – 21 Feb 2027 (16 weeks) with admin groups C (2–29 Nov), A (30 Nov – 27 Dec), B (28 Dec – 24 Jan) and D (25 Jan – 21 Feb). Expected import results:
  - each rotating group works 7 × 8 h days and 7 × 16 h nights per 4 rotation weeks;
  - the minimum gap between a group's shifts is 24 h;
  - group B finishes a night at 08:00 on Mon 28 Dec 2026 and goes straight into admin (valid under `skipMondayAfterNight`);
  - the derived 4-week pattern in the D/N/O/L notation, with D = 08–16 and N = 16–08, is `DNODNOL / NOLNODN / ODNOLLD / LLDLDNO`;
  - in week 1 (2 Nov 2026), A is on row 1, D on row 2, B on row 3, E on row 4, and C is on admin.
- Also export any proposal back to this layout, in Spanish, with the `8-20` / `20-8` / `8-17` rows and a notes column listing holidays (e.g. `Jueves Santo (jue)`) and handovers (e.g. `Cambio: B entra a administrativo; A regresa a rotación`, or `… entra el martes (sale del 20-8 el lunes)`).

---

## 11. Seed proposals (`packages/engine/src/seeds.ts`)

Unless noted, every seed uses 12 h `D`/`N`, admin 8 h, start date **2027-01-04** (a Monday), with the admin order's first group on admin first and the other groups in slots 0..R−1 in alphabetical order.

```json
[
  {
    "id": "ritmo5-6", "name": "Ritmo 5 (5+1) ★", "status": "recommended",
    "groups": "ABCDEF", "rows": ["DNOLLDN","OLLDNOL","LDNOLLD","NOLLDNO","LLDNOLL"],
    "admin": {"enabled": true, "order": "ABDECF", "stints": {"type":"fixed","first":2,"length":6}, "handover": "skipMondayAfterNight"},
    "notes": "Day, night, then 3 days off, repeating. Fairest on holidays; no 1-for-1 trades possible."
  },
  {
    "id": "descanso-6", "name": "Descanso (5+1)",
    "groups": "ABCDEF", "rows": ["DNODLLL","NONODLL","LDLLLDN","OLLLNOD","LLDNONO"],
    "admin": {"enabled": true, "order": "ABDECF", "stints": {"type":"fixed","first":3,"length":6}, "handover": "skipMondayAfterNight"},
    "notes": "3-day breaks, 2 full weekends off per 5 rotation weeks; allows trades."
  },
  {
    "id": "cuatro1-3", "name": "4+1 closest possible",
    "groups": "ABCDE", "rows": ["DLLNONO","LNODNOD","NODLLDN","ODNODLL"],
    "admin": {"enabled": true, "order": "ABDEC", "stints": {"type":"fixed","first":3,"length":3}, "handover": "skipMondayAfterNight"},
    "notes": "Cannot meet 40 h (weeks 36/48/40/44) or 2 free days (one week in four has 1)."
  },
  {
    "id": "actual", "name": "Actual (baseline, 8 h / 16 h)",
    "shiftTypes": {"D": {"start":"08:00","hours":8}, "N": {"start":"16:00","hours":16}},
    "groups": "ABCDE", "rows": ["DNODNOL","NOLNODN","ODNOLLD","LLDLDNO"],
    "startDate": "2026-11-02", "initialAdmin": "C", "initialSlots": {"A":0,"D":1,"B":2,"E":3},
    "admin": {"enabled": true, "order": "ABDEC", "stints": {"type":"fixed","first":4,"length":4}, "handover": "skipMondayAfterNight"},
    "notes": "Today's rotation, derived from HORARIO_5GRUPOS_SAMPLE.xlsx; its weeks reach 48 h."
  },
  {
    "id": "admin3-nohire", "name": "Admin 3 days (5 groups, no hire)",
    "groups": "ABCDE", "rows": ["DNODLLL","AALLNOD","NONODLL","LLDNODN","ODLLANO"],
    "admin": {"enabled": false, "embedded": true},
    "adjustments": [
      {"year":2029,"delta":3,"monday":"2029-01-08","codes":{"A":"NODLDLN","B":"DLNOLNO","C":"LDLDNOL","D":"AALNOLD","E":"ONOALDL"}},
      {"year":2030,"delta":3,"monday":"2030-01-14","codes":{"A":"LNODNOL","B":"NONODLL","C":"DLAALLD","D":"ODLLANO","E":"LLDNODN"}},
      {"year":2031,"delta":3,"monday":"2031-01-13","codes":{"A":"LNODNOL","B":"NONODLL","C":"DLAALLD","D":"ODLLANO","E":"LLDNODN"}},
      {"year":2032,"delta":2,"monday":"2032-01-12","codes":{"A":"LDLDNON","B":"LLDLDNO","C":"DNOAALL","D":"OLANODL","E":"NONOLLD"}},
      {"year":2033,"delta":3,"monday":"2033-01-10","codes":{"A":"NODLDLN","B":"DLNOLNO","C":"LDLDNOL","D":"AALNOLD","E":"ONOALDL"}},
      {"year":2034,"delta":3,"monday":"2034-01-09","codes":{"A":"NODLDLN","B":"DLNOLNO","C":"LDLDNOL","D":"AALNOLD","E":"ONOALDL"}},
      {"year":2035,"delta":3,"monday":"2035-01-08","codes":{"A":"NODLDLN","B":"DLNOLNO","C":"LDLDNOL","D":"AALNOLD","E":"ONOALDL"}},
      {"year":2036,"delta":2,"monday":"2036-01-14","codes":{"A":"LDLDNON","B":"LLDLDNO","C":"DNOAALL","D":"OLANODL","E":"NONOLLD"}}
    ],
    "notes": "All 5 groups rotate; admin only Mon, Tue, Fri. Meets every rule except full admin coverage. About 2,004 h per person per year."
  },
  {
    "id": "puente", "name": "Puente (backup, 4+1, no 40 h cap)", "status": "backup",
    "groups": "ABCDE", "rows": ["DNOONOD","NODNODN","ODODOOO","OONODNO"],
    "admin": {"enabled": true, "order": "ABDEC", "stints": {"type":"fixed","first":4,"length":4}, "handover": "returningCoversSunday"}
  },
  {
    "id": "flex", "name": "Flex (backup, 4+1, no 40 h cap)", "status": "backup",
    "groups": "ABCDE", "rows": ["DNODNOD","NOOODNO","OODNODN","ODNOOOO"],
    "admin": {"enabled": true, "order": "ABDEC", "stints": {"type":"fixed","first":4,"length":4}, "handover": "returningCoversSunday"}
  },
  {
    "id": "bloques", "name": "Bloques Cortos (backup, 4+1)", "status": "backup",
    "groups": "ABCDE", "rows": ["DNOONOD","NOODODN","ODNODOO","OODNONO"],
    "admin": {"enabled": true, "order": "ABDEC", "stints": {"type":"fixed","first":4,"length":4}, "handover": "returningCoversSunday"}
  }
]
```

Notes on the seeds:
- In the embedded-admin model (`admin3-nohire`), group k on week w does row `(w + k + cum(w)) mod 5`. Each adjustment replaces that Monday's week with the given codes, then adds `delta` to `cum` from the following week.
- Pattern `O` codes mark the day after a night. The generator recomputes `L`/`O` anyway.

---

## 12. Reference results (golden tests)

These values come from the prior Python analysis. Interval: **2027-01-04 to 2037-01-04 inclusive** (522 weeks). Holidays: years **2027–2036** (1 Jan 2027 falls before the start). Definitions are as in sections 4 and 6. Reproduce them exactly. If anything differs, find out which definition differs, document it, and don't silently change the tests.

| Metric | ritmo5-6 | descanso-6 | cuatro1-3 |
|---|---|---|---|
| Rule violations | 0 | 0 | only weekly-hours (999) and free-days < 2 (522) |
| Max Mon–Sun hours | 40 | 40 | 48 |
| Max rolling 7-day hours | 56 | 56 | 60 |
| Min free days in a week | 2 | 2 | 1 |
| Weeks with a consecutive free pair | 100% | 100% | ~80% |
| Full weekends off (share of weeks) | 33% | 50% | 40% |
| Handovers / Monday admin skipped | 87 / 17 | 87 / 35 | 173 / 44 |
| Admin weeks per group | 84–90 | 84–90 | 102–105 |
| D per group / N per group | 605–613 / 605–613 | 605–614 / 604–614 | 729–735 / 729–735 |
| Legal holiday shifts per group | 31–40 | 35–39 | 40–49 |
| 24/31 Dec nights per group | 2–5 | 2–4 | 1–6 |
| `repeats` | 36 | 61 | 77 |
| `maxStreak` (streaks ≥3) | 3 (2) | 5 (9) | 5 (17) |
| `both2431` any shift / both nights | 0 / 0 | 4 / 0 | 4 / 0 |

The first stints are A 2027-01-04 (2 weeks), then B 2027-01-18, then D 2027-03-01 for ritmo5-6. For descanso-6 they are A (3 weeks), then B 2027-01-25, then D 2027-03-08.

Further reference values:
- Descanso's longest streak is group E working 1 Jan in 2031–2035 (5 years). Ritmo 5's longest streaks are D on 1 May and B on 2 Nov in 2034–2036.
- `admin3-nohire`: 0 violations; repeats 76, maxStreak 3, both2431 6, holiday shifts 42–47, eve nights 2–5, average 38.4 h per week.
- Annual hours per person (2028–2035): 6-group options ≈ 1,776–1,840; 4+1 ≈ 2,148–2,192; admin3-nohire ≈ 1,992–2,024.
- Weekly hours per pattern row (4-week backups, no adjustment): Puente 48/52/32/36; Flex 60/36/40/32; Bloques 48/40/44/36; Actual (8 h/16 h) 48/48/40/32.
- Pay, in base-hours of extra pay per shift with default multipliers:
  - 12 h day 08–20: 8.25 (3 h OT day + 1 h OT night);
  - 12 h night 20–08: 12.5 (7 ordinary night × 0.25 + 3 OT night × 2.25 + 2 OT day × 2);
  - 4 rotation weeks (7 D + 7 N) = 145.25, which is 64.8% of salary for 28 days.
- Baseline 16 h night: 20.75 if one jornada (4 ordinary night h × 0.25 + 7 OT night × 2.25 + 2 OT day × 2); 6.75 if paid as two separate 8 h shifts.
- Benefits offset with defaults: 60.5 days above minimum, which is 16.8% of salary per month.

---

## 13. Analysis facts to surface in the UI ("why" panel)

- **4 rotating groups can't meet the rules, by counting alone.** Every week has 168 h of coverage, so 4 groups average 42 h and at least one exceeds 40 h every week. With a 40 h admin group it's 208 h over 5 groups, or 41.6 h. Free days: every 4 weeks a group has 7 D, 7 N and 7 recovery days, leaving 7 free days (1.75 a week).
- **Full admin coverage at exactly 40 h needs 5.2 groups.** 5 groups is 4% short; 6 groups has about 13% spare capacity, which can cover vacations, sick leave and training.
- **Short rests (day→day 12 h) don't add free days.** The free-day count is fixed by D, N and their recovery days. The 40 h cap (at most 3 shifts per calendar week) blocks the denser packing that short rests would allow. Search results: no gain with 0–2 embedded admin days, and +1 three-day break per 5 weeks with 3. The only rest relaxation that adds free days is back-to-back nights, which is deliberately forbidden.
- **With 5 groups and embedded admin, at most 3 admin days a week fit.** A 4th is infeasible.
- **Zero consecutive-year holiday repeats is not reachable with admin stints alone.** The best variable stint plan has 19 repeats for Ritmo 5, against 36 with stable stints. For Descanso, variable stints plus about 3 planned holiday swaps a year also reach 19, with a max streak of 2. For comparison, random assignment would give about 78.
- **Ritmo 5 is rigid: no 1-for-1 trades are possible.**

---

## 14. UI requirements

- **Proposal list**: seeds plus user proposals; duplicate, edit, delete, import and export JSON.
- **Proposal editor**: a grid editor for the pattern rows (click a cell to cycle D/N/A/L), shift-type times, groups, admin order, stint plan, handover policy and start date, with live validation of the week-offset coverage (each column must have exactly one D and one N).
- **Interval picker** (from/to) with presets: 5 weeks, 1 year, 10 years.
- **Calendar view**: the weekly "HORARIO DEL PERSONAL DE OPERACIÓN" layout. Spanish labels (LUN…DOM, dates like `4-ene-27`), rows 8-20 / 20-8 / 8-17 with group letters, and a notes column for holidays and handovers. Optional per-group view with D/N/A/L/O colour coding (D yellow, N blue, L green, A purple).
- **Checks panel**: violations grouped by rule, each clicking through to the date in the calendar.
- **Metrics**: a comparison table across selected proposals; per-group tables; a holiday matrix (holiday × year, cell such as `D:C N:E`); a holiday streak list; the admin stints table (group, from, to, weeks, Monday or Tuesday start).
- **Pay panel**: editable inputs (salary, surcharges, holiday surcharge, OT-night multiplier, readings), the per-shift split, the results by approach, and the benefits what-if against the current 10%.
- **Trades panel**: choose a group and date to see possible trades; the holiday-swap planner.
- **Export**: CSV, JSON, and XLSX in their layout.

---

## 15. Milestones

1. Engine: types, shift types, schedule generator (pattern + slots + stints + handover), `L`/`O` derivation, rule checks, holidays with Easter. Golden tests for ritmo5-6, descanso-6 and cuatro1-3 must pass.
2. Metrics, fairness and pay modules, with tests for the reference values above.
3. CLI: `rotation check <proposal.json|seedId> --from --to [--json|--csv]`, plus `rotation compare a b c`.
4. Web app: proposal list, editor, calendar, checks, metrics.
5. Excel import/export of their layout, tested against the sample fixture.
6. Trades, the holiday-swap planner and the stint optimiser (Web Worker).

Write a README that explains the domain codes, the rules and their defaults, the assumptions (admin counted as 8 h, F's position in the admin order, holiday definitions, pay readings), and how to add a proposal.

**Assumptions to keep visible**:
- The 40 h cap is per Mon–Sun week by clock hours.
- Admin counts as 8 h.
- 12 h rotation shifts count in full.
- The legal readings in the pay model must be confirmed with a labour lawyer.
