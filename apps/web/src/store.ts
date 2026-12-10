import { useCallback, useEffect, useState } from "react";
import { proposalsFromJson, type Proposal } from "@rotation/engine";

/**
 * useState backed by localStorage (JSON). `valid` guards against stale or hand-edited storage: a stored value that
 * fails it is ignored and `initial` is used instead.
 */
export function usePersisted<T>(key: string, initial: T, valid?: (v: unknown) => boolean): [T, (v: T | ((p: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return initial;
      const parsed: unknown = JSON.parse(raw);
      return !valid || valid(parsed) ? (parsed as T) : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* quota or private mode: keep working in memory */
    }
  }, [key, value]);
  const set = useCallback((v: T | ((p: T) => T)) => setValue(v), []);
  return [value, set];
}

export const USER_KEY = "rotation-checker.proposals.v1";
export const PINS_KEY = "rotation-checker.pinned.v1";
export const COMPARE_KEY = "rotation-checker.compare.v1";
export const LIST_PREFS_KEY = "rotation-checker.list-prefs.v1";

export const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
export const isString = (v: unknown): v is string => typeof v === "string";
/** Stored user proposals must at least look like proposals, or the whole app would fail to render. */
export const isProposalArray = (v: unknown): boolean =>
  Array.isArray(v) && v.every((p) => p && typeof p === "object" && typeof (p as { id?: unknown }).id === "string" && typeof (p as { name?: unknown }).name === "string");

export function newId(base: string, taken: Set<string>): string {
  const slug = base.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "proposal";
  let id = slug;
  for (let i = 2; taken.has(id); i++) id = `${slug}-${i}`;
  return id;
}

/** Accepts a single proposal, an array, or a `{ proposals: [...] }` file, in the native or the compact line form. */
export function parseProposalsJson(text: string): Proposal[] {
  return proposalsFromJson(text);
}
