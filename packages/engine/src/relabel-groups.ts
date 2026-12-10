import { groupList } from "./generate";
import type { Proposal } from "./types";

/** Rotate group labels while keeping each group's schedule and every group-specific entry together. */
export function rotateGroupLabels(p: Proposal, source: string, target: string): Proposal {
  const groups = groupList(p);
  const from = groups.indexOf(source), to = groups.indexOf(target);
  if (from < 0 || to < 0) throw new Error("El grupo seleccionado no existe en este horario.");
  const names = new Map(groups.map((g, i) => [g, groups[(i + to - from + groups.length) % groups.length]]));
  const rename = (g: string) => names.get(g) ?? g;
  const renameKeys = <T>(values: Record<string, T>) => Object.fromEntries(Object.entries(values).map(([g, value]) => [rename(g), value]));
  const mapped = groups.map(rename);
  return {
    ...p,
    groups: typeof p.groups === "string" ? mapped.join("") : mapped,
    admin: { ...p.admin, ...(p.admin.order !== undefined ? { order: [...p.admin.order].map(rename).join("") } : {}) },
    ...(p.initialAdmin !== undefined ? { initialAdmin: rename(p.initialAdmin) } : {}),
    ...(p.initialSlots ? { initialSlots: renameKeys(p.initialSlots) } : {}),
    ...(p.line ? { line: { ...p.line, ...(p.line.offsets ? { offsets: renameKeys(p.line.offsets) } : {}) } } : {}),
    ...(p.adjustments ? { adjustments: p.adjustments.map((a) => ({ ...a, codes: renameKeys(a.codes) })) } : {}),
    ...(p.explicit ? { explicit: p.explicit.map((e) => ({ ...e, group: rename(e.group) })) } : {}),
    ...(p.overrides ? { overrides: p.overrides.map((e) => ({ ...e, group: rename(e.group) })) } : {}),
  };
}
