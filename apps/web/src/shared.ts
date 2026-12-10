import { useCallback, useEffect, useRef, useState } from "react";
import type { Proposal } from "@rotation/engine";

type Job = { method: string; path: string; body?: unknown };

export class ApiError extends Error {
  constructor(message: string, public readonly status: number) { super(message); this.name = "ApiError"; }
}

export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({})) as { error?: string };
  if (!response.ok) throw new ApiError(data.error || (response.status === 401 ? "La sesión ha expirado. Vuelve a ingresar." : `Error del servidor (${response.status}).`), response.status);
  return data as T;
}

/** Serialize mutations: a failed operation stays queued until the user retries. */
export function useSharedProposals() {
  const [users, setUsers] = useState<Proposal[]>([]);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [authRequired, setAuthRequired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(0);
  const jobs = useRef<Job[]>([]);
  const running = useRef(false);
  const version = useRef(0);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const refresh = useCallback(async () => {
    if (jobs.current.length || running.current) return;
    const requestedVersion = version.current;
    try {
      const result = await api<{ proposals: Proposal[] }>("/api/proposals");
      if (mounted.current && requestedVersion === version.current && !jobs.current.length && !running.current) { setUsers(result.proposals); setError(null); setReady(true); setAuthRequired(false); }
    } catch (e) { if (mounted.current) { setError((e as Error).message); if (e instanceof ApiError && e.status === 401) setAuthRequired(true); } }
    finally { if (mounted.current) setLoading(false); }
  }, []);
  useEffect(() => {
    void refresh();
    const onFocus = () => { void refresh(); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh]);
  const pump = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    while (jobs.current.length) {
      const job = jobs.current[0];
      try { await api(job.path, job.method, job.body); }
      catch (e) {
        let reconciled = e instanceof ApiError && e.status === 404 && job.method === "DELETE";
        // A POST may have committed even when its response was lost. Only accept a conflict if
        // every requested schedule already exists with the identical payload; never mask a real ID collision.
        if (!reconciled && e instanceof ApiError && e.status === 409 && job.method === "POST" && job.path === "/api/proposals") {
          try {
            const intended = (job.body as { proposals?: Proposal[] } | undefined)?.proposals;
            if (Array.isArray(intended) && intended.length) {
              const result = await api<{ proposals: Proposal[] }>("/api/proposals");
              const byId = new Map(result.proposals.map((p) => [p.id, p]));
              reconciled = intended.every((p) => JSON.stringify(byId.get(p.id)) === JSON.stringify(p));
            }
          } catch (reconcileError) { e = reconcileError; }
        }
        if (!reconciled) {
          if (mounted.current) { setError(`No se guardaron los cambios: ${(e as Error).message}`); if (e instanceof ApiError && e.status === 401) setAuthRequired(true); }
          break;
        }
      }
      jobs.current.shift();
      if (mounted.current) { setPending(jobs.current.length); setError(null); setAuthRequired(false); }
    }
    running.current = false;
    // A refresh after draining also handles a write that started while the initial read was in flight.
    if (!jobs.current.length) void refresh();
  }, [refresh]);
  const enqueue = useCallback((job: Job) => {
    version.current++;
    jobs.current.push(job);
    setPending(jobs.current.length);
    void pump();
  }, [pump]);
  useEffect(() => {
    const preventLoss = (event: BeforeUnloadEvent) => {
      if (!jobs.current.length) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", preventLoss);
    return () => window.removeEventListener("beforeunload", preventLoss);
  }, []);
  const add = useCallback((proposals: Proposal[]) => {
    setUsers((prev) => [...proposals, ...prev]);
    enqueue({ method: "POST", path: "/api/proposals", body: { proposals } });
  }, [enqueue]);
  const update = useCallback((proposal: Proposal) => {
    setUsers((prev) => prev.map((p) => p.id === proposal.id ? proposal : p));
    enqueue({ method: "PUT", path: `/api/proposals/${encodeURIComponent(proposal.id)}`, body: proposal });
  }, [enqueue]);
  const remove = useCallback((id: string) => {
    setUsers((prev) => prev.filter((p) => p.id !== id));
    enqueue({ method: "DELETE", path: `/api/proposals/${encodeURIComponent(id)}` });
  }, [enqueue]);
  const reconnect = useCallback(async (password: string) => {
    await api("/api/login", "POST", { password });
    if (mounted.current) { setAuthRequired(false); setError(null); }
    if (jobs.current.length) await pump();
    else await refresh();
  }, [pump, refresh]);
  return { users, loading, ready, authRequired, error, pending, add, update, remove, retry: pump, reconnect, refresh };
}
