import type { Proposal } from "./types";

type Raw = Record<string, any>;

const isObj = (x: unknown): x is Raw => !!x && typeof x === "object" && !Array.isArray(x);

/**
 * Convert one JSON entry to a Proposal. Accepts the native shape (groups, rows, admin) and the compact
 * "line" shape used by exchange files:
 *   { id, name, generator: "line", groups, adminOrder, stintWeeks, startDate,
 *     line: ["AAAAALL", "DNOLLLL", …], groupStartWeek: { A: 0, B: 20, … }, notes }
 * where `groupStartWeek` is the line week (0-based) each group is on in the week of `startDate`.
 * Extra keys (such as `reference`) are ignored.
 */
export function normalizeProposal(raw: unknown, index = 0): Proposal {
  const where = `Entry ${index + 1}`;
  if (!isObj(raw)) throw new Error(`${where} is not an object.`);

  if (Array.isArray(raw.line)) {
    if (typeof raw.groups !== "string" && !Array.isArray(raw.groups)) throw new Error(`${where} (line): "groups" is missing (for example "ABCDEF").`);
    const groups: string = typeof raw.groups === "string" ? raw.groups : raw.groups.join("");
    if (raw.line.length === 0 || raw.line.some((w: unknown) => typeof w !== "string")) throw new Error(`${where} (line): "line" must be a list of week strings.`);
    const offsets = raw.groupStartWeek ?? raw.offsets;
    if (offsets !== undefined) {
      if (!isObj(offsets)) throw new Error(`${where} (line): "groupStartWeek" must map group letters to week numbers.`);
      for (const [g, o] of Object.entries(offsets)) {
        if (!groups.includes(g)) throw new Error(`${where} (line): groupStartWeek names unknown group ${g}.`);
        if (!Number.isInteger(o)) throw new Error(`${where} (line): groupStartWeek ${g} must be a whole number.`);
      }
    }
    const p: Proposal = {
      id: String(raw.id ?? `imported-${index + 1}`),
      name: String(raw.name ?? `Imported ${index + 1}`),
      groups,
      rows: [],
      startDate: raw.startDate,
      admin: { enabled: raw.line.some((w: string) => w.trim().toUpperCase() === "A" || (w.match(/A/gi) ?? []).length >= 4), order: String(raw.adminOrder ?? raw.admin?.order ?? groups), handover: raw.admin?.handover ?? "skipMondayAfterNight" },
      line: { weeks: raw.line.map((w: string) => w.trim()), ...(offsets ? { offsets: offsets as Record<string, number> } : {}), ...(raw.stintWeeks ?? raw.stintLength ? { stintLength: Number(raw.stintWeeks ?? raw.stintLength) } : {}) },
    };
    if (raw.notes) p.notes = String(raw.notes);
    if (raw.shiftTypes) p.shiftTypes = raw.shiftTypes;
    if (raw.analysisFrom) p.analysisFrom = raw.analysisFrom;
    for (const k of Object.keys(p) as (keyof Proposal)[]) if (p[k] === undefined) delete p[k];
    return p;
  }

  if (!("rows" in raw) || !("admin" in raw) || !("groups" in raw)) {
    throw new Error(`${where} is not a proposal: needs groups, rows and admin, or the line form (groups and a "line" list of weeks).`);
  }
  return { id: String(raw.id ?? `imported-${index + 1}`), name: String(raw.name ?? `Imported ${index + 1}`), ...raw } as Proposal;
}

/** Parse JSON text holding one proposal, an array of them, or `{ proposals: [...] }` (e.g. "rotation-proposals/1"). */
export function proposalsFromJson(text: string): Proposal[] {
  const j = JSON.parse(text);
  const list = Array.isArray(j) ? j : isObj(j) && Array.isArray(j.proposals) ? j.proposals : [j];
  if (list.length === 0) throw new Error("The file holds no proposals.");
  return list.map((p: unknown, i: number) => normalizeProposal(p, i));
}
