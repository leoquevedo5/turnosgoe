import { useCallback, useEffect, useState } from "react";
import { proposalsFromJson, type Proposal } from "@rotation/engine";

/** useState backed by localStorage (JSON). */
export function usePersisted<T>(key: string, initial: T): [T, (v: T | ((p: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : initial;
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
