# Rotation Checker

Define 24/7 shift-rotation proposals, generate their day-by-day schedules for any date range, and audit them programmatically: labour rules, admin coverage, free days, rest, holiday fairness over many years, trades and premium pay. Built for an operations manager in El Salvador. The specification is [rotation-checker-prompt.md](rotation-checker-prompt.md).

```
packages/engine   pure TypeScript domain logic (no DOM, no deps, deterministic)
packages/excel    import/export of their "HORARIO DEL PERSONAL DE OPERACIÓN" layout (SheetJS)
apps/cli          `rotation check | compare | import | export`
apps/web          Vite + React; calculations run in the browser
server/           Cloudflare Worker API and D1 shared schedule storage
fixtures/         HORARIO_5GRUPOS_SAMPLE.xlsx
```

## Quick start

```bash
npm install
npm test                 # engine + Excel tests, including the golden reference tests
npm run typecheck
npm run build:web         # build the web app; see HOSTING.md for local Worker and D1 setup

npm run rotation -- list
npm run rotation -- check ritmo5-6 --years 10
npm run rotation -- compare ritmo5-6 descanso-6 cuatro1-3 --years 10
npm run rotation -- check fixtures/HORARIO_5GRUPOS_SAMPLE.xlsx --weeks 16 --violations
npm run rotation -- swaps descanso-6                    # plan holiday swaps year by year
npm run rotation -- optimise ritmo5-6 --iterations 20000 --out better.json   # fairer admin stints
npm run rotation -- patterns --rows 5 --top 5           # search patterns that meet every rule
```

For the password-protected shared web app, including free deployment, local development, backups and retirement, follow [HOSTING.md](HOSTING.md). The Vite server alone does not provide the required API or database.

`rotation check` exits with status 1 when there are rule errors, so it can gate CI. Options: `--from --to --years --weeks --json --csv --violations --cap --min-free --no-short-rests --san-salvador`.

## Domain codes

| Code | Meaning |
|---|---|
| `D` | Day shift **starting** that day (default 08:00–20:00, 12 h) |
| `N` | Night shift starting that day (20:00–08:00, 12 h, no lunch deduction) |
| `A` | Admin day, Mon–Fri 08:00–17:00, **counted as 8 h** |
| `O` | No shift starts, but the person comes off a night that morning (hours > 0). Not a free day |
| `L` | Fully free day: 0 worked clock hours |

`L` and `O` are always **derived** from worked hours after any change; the `L`/`O` written in pattern rows are only documentation. A pattern is R rows × 7 codes (Mon..Sun); rotation slot `s` on calendar week `w` does row `(w + s) mod R`. With R rows and R rotating slots, every column must hold exactly one `D` and one `N` (validated live in the editor).

The baseline ("Actual") uses `D` = 08:00 for 8 h and `N` = 16:00 for 16 h (one continuous jornada).

## Rules and defaults (all configurable in the UI / CLI)

1. **Coverage**: every day has exactly 1 `D` and 1 `N` starting.
2. **Admin coverage**: someone on `A` every Mon–Fri when admin is enabled. Exception: the outgoing group's Monday when it comes off a Sunday night (also recognised in imported sheets).
3. **Weekly hours cap**: ≤ 40 h per Mon–Sun week, in clock hours worked inside that week (a Sunday night counts 4 h that week, 8 h the next). Also reported: max rolling 7 days.
4. **Free days**: ≥ 2 `L` per week (error); 2 consecutive is a warning.
5. **Rest**: ≥ 24 h after a night, never relaxed. Between other shifts 24 h, with counted-and-reported exceptions: day→day 12 h, day→admin 12 h, admin→day 15 h. Admin→admin is always fine.
6. **Handover policies**: `skipMondayAfterNight` (default) and `returningCoversSunday`.
7. **Holiday fairness**: repeats, streaks, 24+31 Dec, spreads and a weighted score (weights in `metrics.ts`).
8. **Trades**: like-for-like swaps where both people still pass every rule.

Partial weeks at the edges of the window are reported and excluded from weekly-cap and free-day checks (toggle: "include partial weeks").

## Assumptions and decisions

Things the specification left open, or where I had to pick a reading. Change them in the code if your colleagues read them differently.

- The 40 h cap is per Mon–Sun week by clock hours; admin counts 8 h; 12 h rotation shifts count in full.
- **Short-rest exceptions are allowed by default** (12/12/15 h) and reported as `info`, not as violations. If they were violations, the D→A handover rest would break the "0 violations" reference.
- Violations have a severity: `error` (counted as "rule violations"), `warn` (no consecutive free pair) and `info` (allowed short rest).
- **Admin order**: A → B → D → E → C, and F appended last for six groups. This is an assumption; the order is editable.
- "Group works holiday X" = a `D` or `N` that **starts** that date. The 24/31 Dec "nights" count `N` shifts starting on those dates.
- **`streaks3`** counts distinct (group, holiday) pairs that ever reach a run of 3+ consecutive years on the same shift. Counting runs instead gives 18 (not the reference 17) for the 4+1 proposal, because group A on Holy Thursday has two separate runs. The full run list is in `fairness.streaks`.
- Default holiday years for a window: from the first year through every year whose 31 Dec falls inside the window (2027–2036 for the golden interval).
- Rolling-7-day max is aligned to calendar days. Weekend off = Sat and Sun both `L`. Weekly "consecutive pair" = two adjacent `L` days inside the same Mon–Sun week.
- Admin weeks per group come from the generator's stint list; for explicit/imported schedules they fall back to weeks with ≥ 4 `A` days.
- Pay approaches 3–5 are my reading of the spec: *3* flat regular % in rotation months, 0 in admin months, plus holidays as worked; *4* flat regular % over all group-months plus holidays as worked; *5* the max of the as-worked group-months. A month counts as an admin month with ≥ 10 `A` days. The legal readings (night jornada if > 4 night hours, OT-night 2.25×, holiday surcharge 100%) **must be confirmed with a labour lawyer**. **Base hour (default changed from the specification)**: the daily salary ÷ 8 in a day jornada and ÷ 7 in a night jornada (Art. 142 B) 2) with Art. 161), so every surcharge in a night jornada is worth 8/7 base-hours per hour (`PayParams.hourDivisor: "jornada"`); with this default a 12 h night is 100/7 ≈ 14.29 base-hours instead of 12.5, and 4 rotation weeks are 157.75 → 70.4% instead of 64.8%. `hourDivisor: "eight"` restores the specification. **Night overtime at 225% is flagged** in the app (`PAY_FLAGS` and the Pay tab), because the Code does not say how the night and overtime surcharges combine. The web *Pay* tab ends with a **legal basis** section: each legal parameter next to the article it comes from, quoted verbatim (Código de Trabajo, consolidated text of the Órgano Judicial with reforms up to D.L. 669 of 24 Sept 2026; D.L. 339/2016 for 10 May; D.L. 208/2012 for 17 June), each marked as matching the text, our reading, differing, or not modelled. The texts live in `apps/web/src/legal-text.ts`, copied from the PDFs by script; do not edit them by hand.
- Imports: the sheet's first Monday may start with a `0-8` cell, which is the tail of a night that began the evening before the sheet. It is modelled as an `N` starting the previous Sunday inside a one-week prelude, and the proposal's `analysisFrom` points at the first real Monday (the CLI and web app default their window to it).
- SheetJS is installed from SheetJS's own registry (`xlsx-0.20.3`) because the npm `xlsx@0.18.5` is stale and has known advisories.
- **24 + 31 Dec count NIGHTS only (default)**: for these two dates a group "works" the date only with a night shift (`HolidayOptions.eveNightsOnly`, default true). So the same group is flagged for 24+31 only when it works the night of both dates, and a repeat in consecutive years on 24 or 31 Dec needs a night in both years. A night on one date and a day shift on the other, or a night one year and a day shift the next, are not flagged. Legal holidays count both D and N in workload totals, but consecutive-year repeats and streaks require the same shift in each year. `fairness.both2431List` names each flagged group-year; the web Holidays tab shows it as a banner and tags the chips `24+31`, and the CLI prints the list. **The specification's golden figures (repeats 36 / 61 / 77, 24/31 counts) use the old "any shift" reading**: pass `holidays: { eveNightsOnly: false, sameShiftRepeats: false }` to reproduce them, which the golden, swap, optimiser and `long-rotations.json` tests do. With the default settings, `linea-24` has 1 flagged group-year instead of 6.
- **Pay by cause**: monthly cells carry `night`, `otDay`, `otNight` and `holiday` base-hours (`regular` is the sum of the first three); `payBreakdown` gives the average monthly share of salary per cause, adding up exactly to approach 1 (the flat average). The pay hero, the "why extra pay" bars (average, heaviest, lightest and admin month) and the month chart are all per calendar month, as a share of the monthly salary, split by these four causes; nothing is shown per shift.
- **Longest runs, with optional limits**: *consecutive work days* = the longest run of days whose code is not `L` (any day with worked hours, so the `O` morning after a night counts as work); *weeks without a free weekend day* = the longest run of consecutive complete Mon–Sun weeks in which neither Saturday nor Sunday is `L` (a week with one free weekend day breaks the run; this is not the same as "no full weekend off", which is the *weekend off* percentage). Both are always reported (`CheckResult.longestWorkRun`/`longestWeekendRun`, per group in `GroupMetrics.longestWork`/`longestNoWeekendFree`). They become rules only when you set a limit (`rules.maxConsecutiveWorkDays`, `rules.maxWeeksWithoutFreeWeekendDay`; web: *Rules and thresholds*; CLI: `--max-work-days N`, `--max-weekend-weeks N`). A run over the limit is one `error` violation (`workRun` / `weekendRun`) dated at the start of the run, so it counts in the violations and makes `rotation check` exit 1. They are off by default because the specification sets no limit and the golden results must stay at 0 violations. Runs cut by the edges of the window are measured only inside it.
- **Break and stretch metrics** (per group, over the window): *longest free run* = longest run of consecutive `L` days; *breaks of 4+ / 7+ days* = number of such runs; *longest dense stretch* = most consecutive full Mon–Sun weeks of ≥ 36 counted hours (`denseHours`, default 36).
- **Distribution between groups** (web compare page): besides counting identical cycles, it grades each proposal on its worst cycle (hours gap as a share of a group's cycle hours: ≤ 1.5% near-identical, ≤ 5% small differences, above that unequal), reports the shift-count gaps, whether the gaps cancel out over all cycles, and the worst gap in a calendar year, which matters for very long cycles (Ritmo 5 is identical per 180-week cycle but up to 64 h apart within one year).
- **Equality per cycle**: the cycle is `cycleWeeks` (a line's P; for a fixed stint plan lcm(R, stint length × admin-order length)). For each full cycle in the window, every group's D, N, A and counted hours are compared; shifts are attributed to the cycle in which they start. `Metrics.cycles` reports each cycle's spread and whether all groups are identical; it is `null` when no cycle length is known.
- The engine starts a schedule at `startDate` (a Monday). An analysis window earlier than that is clamped.

## Adding a proposal

Ready-to-import JSON files for the built-in proposals are in [`proposals/`](proposals/). User-created proposals are stored in the shared D1 database and can be saved with the app's JSON export.

**As JSON** (web: *Import JSON*, or `rotation check my.json`):

```json
{
  "id": "mine", "name": "My proposal",
  "groups": "ABCDE",
  "rows": ["DLLNONO", "LNODNOL", "NODLLDN", "ODNODLL"],
  "startDate": "2027-01-04",
  "admin": { "enabled": true, "order": "ABDEC",
             "stints": { "type": "fixed", "first": 3, "length": 3 },
             "handover": "skipMondayAfterNight" }
}
```

Optional fields: `shiftTypes` (`{ "D": {"start":"08:00","hours":8}, "N": {"start":"16:00","hours":16} }`), `initialAdmin`, `initialSlots`, `stints` as `{type:"list"|"periodic", lengths:[…]}`, `overrides` (`[{date, group, code}]`, used for trades), `explicit` (date/group/code entries), and for the embedded-admin model `admin: {enabled:false, embedded:true}` with `adjustments` (see `admin3-nohire` in `packages/engine/src/seeds.ts`).

**As a line** (one P-week sequence; use `"rows": []`):

```json
{
  "id": "my-line", "name": "My line", "groups": "ABDECF", "rows": [],
  "admin": { "enabled": true, "order": "ABDECF" },
  "line": {
    "weeks": ["DNOLLDN", "OLLDNOL", "LDNOLLD", "NOLLDNO", "LLDNOLL", "A"],
    "stintLength": 1,
    "offsets": { "A": 0, "B": 1 }
  }
}
```

Group *g* works line week `(w + offset[g]) mod P` in calendar week *w*. A week is 7 codes (`D N A L O`) or the shorthand `"A"` (= `AAAAALL`, an admin week). `offsets` is optional and may be partial: the default offset of a group is its position in `admin.order` × the spacing, where the spacing is `stintLength`, else the length of the first run of `A` weeks, else P ÷ groups. Coverage (exactly one D and one N every day) is checked on the **generated calendar over one P-week cycle**, never per column of the line, so a line may hold any number of D or N in a column as long as the offsets cover the calendar. Admin comes straight from the `A` weeks (a group on an `A` week is that week's admin group; handovers fall on the Monday after), so lines change admin on week boundaries only. In the web editor, *Rotation model → Line* converts a weekly pattern (appending an `A` week when there is a separate admin group), shows the week grid, a paste box, the offsets with *Reset to default*, and the calendar-coverage result.

**Admin changes on calendar dates** (weekly-pattern model): `"stints": {"type":"monthly","day":1}` changes on the 1st of every month (`"everyMonths": 3` for quarterly, `"first": "2027-02-01"` to anchor it; a day past the month's end, such as 31, falls on the last day), and `{"type":"dates","dates":["2027-02-01","2027-03-15"]}` lists exact dates. Changeovers can land mid-week: the outgoing group stops at midnight, and an incoming group that is coming off a night starts admin the next day (`skipMondayAfterNight`; the handover report and Excel notes show the weekday). Admin weeks per group are then fractional.

**From their Excel layout**: web *Import Excel*, or `rotation import file.xlsx --out proposal.json`. It accepts real Excel dates or Spanish text dates (`10-ago-26`, `1-sept-26`), time-range labels (`0-8`, `8-16`, `16-24`, `8-20`, `20-8`, `8-17`), merges touching blocks of the same group into one jornada, and reads the admin group from the `8-17` row or from `TURNO "X"` in the notes column. **To Excel**: web *XLSX*, or `rotation export <id> --xlsx out.xlsx`.

**As a seed**: add an entry to `packages/engine/src/seeds.ts`.

## Verified against the specification

`packages/engine/test/golden.test.ts` reproduces, for 2027-01-04 → 2037-01-04 (522 weeks), every value in the spec's section 12 table for `ritmo5-6`, `descanso-6` and `cuatro1-3` (violations, hours, free days, weekends, handovers 87/17, 87/35, 173/44, admin weeks, D/N spreads, holiday shifts, eve nights, repeats, streaks, 24+31). It also covers `admin3-nohire` (76 repeats, 6 both-24/31, 42–47 holiday shifts, 38.4 h/week), annual hours, the weekly hours per pattern row (Puente 48/52/32/36, Flex 60/36/40/32, Bloques 48/40/44/36, Actual 48/48/40/32), all pay reference values (8.25, 12.5, 145.25 → 64.8%, 20.75 / 6.75, 60.5 days → 16.8%; these use the specification's base hour of daily ÷ 8, `hourDivisor: "eight"`), Easter, and the structural trade results (Ritmo 5: no trades; Puente 5→7 days with one trade; Flex 5 then 7). `packages/excel/test` verifies the sample sheet: 16 weeks, admin C/A/B/D, the derived pattern `DNODNOL / NOLNODN / ODNOLLD / LLDLDNO`, 24 h minimum gap, B's night ending Monday 08:00 with admin from Tuesday, and a match against the `actual` seed.

## Status against the milestones

| # | Milestone | State |
|---|---|---|
| 1 | Engine: generator, L/O derivation, checks, holidays | done, golden tests pass |
| 2 | Metrics, fairness, pay | done, reference values pass |
| 3 | CLI | done (`check`, `compare`, `list`, `import`, `export`) |
| 4 | Web app | searchable/sortable proposal list with pins (press `/` to search), a Spanish comparison page (key metrics side by side with the best value starred, then the full statistics by section), editor (weekly pattern or line, calendar-date admin), interval presets, calendar, checks, metrics, a holiday map with a "my group" highlight, a pay story (why / five approaches / month by month / benefits offset), trades, why |
| 5 | Excel import/export | done, tested against the fixture |
| 6 | Trades / swap planner / optimisers | `findTrades`, `bestBreakWithTrades`, `planHolidaySwaps`, the stint optimiser (simulated annealing in a Web Worker and the CLI) and the pattern search are done. **Not built**: the annual-adjustment search for the embedded-admin model (it needs the bridge weeks solved too) |

### Notes on the later milestone-6 pieces

- **Holiday swaps** (`planHolidaySwaps`): Ritmo 5 gets zero swaps (rigid, as specified). Descanso gets 48 strictly valid swaps (repeats 61 → 24, max streak 5 → 3, zero rule errors) or 59 with 44 h / 1-free-day weeks allowed in swap weeks only (repeats → 8, max streak 2). The spec's "about 19 repeats with ~3 swaps a year" also uses variable stints, which this planner does not combine with.
- **Stint optimiser**: it lowers the composite fairness score (Ritmo 5 833 → ~700, 4+1 2766 → ~1800) but **does not reach the spec's "best variable stint plan = 19 repeats" for Ritmo 5**; with a repeats-first weighting it gets 36 → 33 (Descanso 61 → 53) in 30k iterations. A better move set or a longer or different search is needed to match that figure.
- **Pattern search**: it is exhaustive. With 4 rotating groups it finds nothing (this confirms the counting argument in "Why"); with 5 it finds a very large family that includes both Ritmo 5 and Descanso, so results are capped by `--max` and ranked by full weekends off. Patterns are checked with the same rule engine, with no admin group and 24 h rest.
