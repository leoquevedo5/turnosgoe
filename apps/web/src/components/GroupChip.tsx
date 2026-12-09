import type { CSSProperties, ReactNode } from "react";

/** Categorical slots 1–6 of the validated palette, in fixed order: blue, orange, aqua, yellow, magenta, green. */
export const GROUP_COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17"];
export const groupColor = (groups: string[], g: string) => GROUP_COLORS[Math.max(0, groups.indexOf(g)) % GROUP_COLORS.length];

/**
 * A group is always the same colour AND always carries its letter: some of these hues are close for
 * colour-blind readers and the light ones are below 3:1 on white, so identity never rests on colour alone.
 */
export function GroupChip({ groups, g, mark, dim, ring, flag, title, children }: { groups: string[]; g: string; mark?: ReactNode; dim?: boolean; ring?: boolean; flag?: boolean; title?: string; children?: ReactNode }) {
  const c = groupColor(groups, g);
  const style: CSSProperties = { borderColor: c, background: `${c}33`, opacity: dim ? 0.28 : 1 };
  return (
    <span className={`gchip${ring ? " ring" : ""}${flag ? " both" : ""}`} style={style} title={title}>
      <b>{g}</b>
      {mark !== undefined && <span className="gmark">{mark}</span>}
      {children}
    </span>
  );
}
