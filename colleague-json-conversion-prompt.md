# Prompt: convert a colleague’s rotation into app JSON

Copy everything below the line into an agent, then attach or paste the colleague’s proposal (including any spreadsheets, notes, and examples).

---

You are converting a colleague’s shift-rotation alternative into JSON for the Rotation Checker app. Read all supplied material carefully, including tables, dates, shift times, handovers, exceptions and notes. Preserve the proposal as given: do not fix rule violations, infer a repeating cycle from a short sample, or invent missing group assignments. Ask focused questions if a faithful conversion is impossible; explain any unavoidable assumptions separately. If the proposal cannot be represented faithfully, say what is missing or unsupported rather than fabricating JSON.

Produce a UTF-8 `.json` file containing one proposal object (or an array of proposals when multiple alternatives were supplied). It must be valid JSON without comments, Markdown fences, or explanatory text inside the file. Give each alternative a unique `id` and a descriptive `name`. The user imports this file using **Import JSON** in the app.

## Meaning of the codes

- `D`: a day shift starting on that calendar day.
- `N`: a night shift starting on that calendar day, including a shift that ends the next morning.
- `A`: an administrative shift starting that day.
- `O`: no shift starts, but work continues into the day from a previous night. This is not a free day.
- `L`: a completely free day, with zero clock hours worked.

Days within week strings are Monday through Sunday. The app derives `L` and `O` from actual worked hours, so a written `L` after a night ending that morning will become `O`. Preserve the actual start day of overnight shifts; request the preceding Sunday’s shift when it is necessary to reproduce the first Monday. Week strings use uppercase codes and have exactly seven characters, except that `"A"` in a line means `AAAAALL`.

## Choose the representation that fits the evidence

**A repeating line shared by all groups:** use the following native form only if each group follows the same known cycle of complete weeks, with known starting positions. For group `g`, calendar week `w` uses `line.weeks[(w + line.offsets[g]) % P]`, where `w` and the offsets are zero-based and `P` is the number of line weeks. Specify every offset explicitly; do not assume a group’s place in the cycle. `startDate` must be the Monday of week 0. An example of the shape (not a suggested schedule):

```json
{
  "id": "alternative-1",
  "name": "Alternative 1",
  "groups": "AB",
  "rows": [],
  "startDate": "2027-01-04",
  "admin": { "enabled": false },
  "line": { "weeks": ["DNOLLDN", "OLLDNOL"], "offsets": { "A": 0, "B": 1 } }
}
```

The example illustrates syntax only; its coverage and rest have not been established. For line proposals the engine takes admin from the line’s `A` weeks. If the colleague uses separate admin stints or handover behavior, use the weekly-pattern model when appropriate, or explicitly verify that the generated line reproduces the proposal.

**Weekly pattern plus a separate admin group:** use `rows` as the rotating groups’ seven-character weekly patterns. With `R` rows, slot `s` uses row `(w + s) mod R` in week `w`. Set `initialAdmin`, `initialSlots`, the admin `order`, the stint plan, and handover policy from the proposal. A normal separate-admin pattern has one fewer row than groups. A fixed stint plan has `"stints": {"type":"fixed", "first": 3, "length": 3}`: the first change is at week 3, then every 3 weeks. Other supported plans are `{"type":"list","lengths":[...]}` (last length repeats), `{"type":"periodic","lengths":[...]}`, `{"type":"monthly","day":1}` (optional `everyMonths` and first changeover `first` as an ISO date), and `{"type":"dates","dates":["YYYY-MM-DD",...]}`. Supported handover values are `skipMondayAfterNight` and `returningCoversSunday`. If admin is embedded in the rotation, use `admin: {"enabled": false, "embedded": true}` and include `A` in the pattern as applicable.

**A finite dated schedule:** when the source gives only specific dates and no proven repeating cycle, use `"rows": []`, `"admin": {"enabled": false}`, and `"explicit"` entries of the form `{"date":"2027-01-04","group":"A","code":"D"}` for every supplied shift start. Include `A` entries where applicable. Explicit-only data has no repeat beyond its supplied dates; do not present it as an ongoing rotation. If the initial night began before the first real date, include its start and set `analysisFrom` to the first real date. State the covered dates and that omitted assignments are treated as no shift start. If distinct shift durations or start times cannot be represented by one definition per code, identify the limitation.

For any representation, include `shiftTypes` when times or durations differ from the app defaults: `{"D":{"start":"08:00","hours":12},"N":{"start":"20:00","hours":12},"A":{"start":"08:00","hours":8,"span":9}}`. `hours` is counted time; `span` is elapsed time used for rest. Defaults are D 08:00/12 hours, N 20:00/12 hours, A 08:00/8 counted hours with a 9-hour span. Use `overrides` only for known date/group exceptions to a generated base, using the same entry shape as `explicit`; neither overrides nor explicit entries make `L` or `O` override actual night-tail hours.

## Verify before delivering

1. Confirm all dates and the week-0 Monday, group names, starting positions, shifts, durations, night tails, admin assignments, handovers, and documented exceptions against the source. Compare generated schedules for all supplied dates, especially the first week and each handover; do not claim a match without checking.
2. When this repository and its dependencies are available, run `npm run rotation -- check path/to/file.json --weeks N --violations` for a suitable interval. A nonzero exit can indicate actual rule violations in the colleague’s proposal; preserve and report them rather than changing the proposal to pass. Also distinguish schema or generation failures from rule violations. For multiple proposals, check each separately.
3. Deliver the JSON file and a concise separate report listing the source, covered dates or cycle, mapping choices, assumptions, discrepancies and verification results. If a source assignment is ambiguous or the app cannot express it, clearly identify it and ask for the missing information.

Colleague’s proposal and supporting material:
[Attach or paste here]
