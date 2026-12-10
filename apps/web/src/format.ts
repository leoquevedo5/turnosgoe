/** Formatting helpers shared by the panels. All of them tolerate empty input (no Infinity / NaN leaking into the UI). */

export const isNum = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);

export const minOf = (v: number[]): number | null => (v.length ? Math.min(...v) : null);
export const maxOf = (v: number[]): number | null => (v.length ? Math.max(...v) : null);
export const avgOf = (v: number[]): number | null => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);

/** [min, max] of the values, or null when there are none. */
export const spanOf = (v: number[]): [number, number] | null => (v.length ? [Math.min(...v), Math.max(...v)] : null);

/** "4" or "4–6"; `na` when the range is unknown. */
export const rg = (r: [number, number] | null, na = "n/d") => (r === null ? na : r[0] === r[1] ? `${r[0]}` : `${r[0]}–${r[1]}`);

export const pct = (x: number | null | undefined, na = "n/d") => (isNum(x) ? `${Math.round(x * 100)}%` : na);

export interface Fraction {
  n: number;
  d: number;
  /** True when n/d only approximates the share. */
  approx: boolean;
}

/**
 * The simplest "n out of d" that describes a share: 0.4 → 2/5, 0.25 → 1/4, 0.33 → 1/3.
 * Exact (within half a percentage point) with a denominator up to 12 when possible; very small or very large shares
 * become "1 in 40" / "39 in 40"; anything else is the closest fraction with a denominator up to 12, marked approximate.
 */
export function fractionOf(share: number, maxDen = 12, tol = 0.005): Fraction | null {
  if (!isNum(share)) return null;
  const s = Math.min(1, Math.max(0, share));
  if (s === 0) return { n: 0, d: 1, approx: false };
  if (s === 1) return { n: 1, d: 1, approx: false };
  for (let d = 1; d <= maxDen; d++) {
    const n = Math.round(s * d);
    if (n === 0 || n === d) continue; // never round a non-zero share to "none" or a share below 1 to "all"
    if (Math.abs(s - n / d) <= tol) return { n, d, approx: false };
  }
  if (s < 1 / maxDen) {
    const d = Math.round(1 / s);
    return { n: 1, d, approx: Math.abs(s - 1 / d) > tol / 10 };
  }
  if (s > 1 - 1 / maxDen) {
    const d = Math.round(1 / (1 - s));
    return { n: d - 1, d, approx: Math.abs(s - (d - 1) / d) > tol / 10 };
  }
  let best: Fraction = { n: 0, d: 1, approx: true };
  let bestErr = Infinity;
  for (let d = 2; d <= maxDen; d++) {
    const n = Math.min(d - 1, Math.max(1, Math.round(s * d)));
    const err = Math.abs(s - n / d);
    if (err < bestErr - 1e-12) {
      best = { n, d, approx: true };
      bestErr = err;
    }
  }
  return best;
}

/** Spanish: "2 de cada 5 semanas", "todas las semanas", "ninguna semana", "≈ 1 de cada 7 semanas". */
export function outOfWeeksEs(share: number | null | undefined, na = "n/d"): string {
  if (!isNum(share)) return na;
  const f = fractionOf(share);
  if (!f) return na;
  if (f.n === 0) return "ninguna semana";
  if (f.n === f.d) return "todas las semanas";
  return `${f.approx ? "≈ " : ""}${f.n} de cada ${f.d} semanas`;
}

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
