import { describe, expect, it } from "vitest";
import worker from "../../../server/worker";

// Small D1 test double: assertions exercise the API rather than Cloudflare's SQLite implementation.
class FakeDB {
  proposals = new Map<string, string>();
  attempts = new Map<string, number>();
  prepare(sql: string) { return new FakeStatement(this, sql); }
  async batch(statements: FakeStatement[]) {
    const ids = statements.map((s) => String(s.values[0]));
    if (new Set(ids).size !== ids.length || ids.some((id) => this.proposals.has(id))) throw new Error("UNIQUE constraint failed: proposals.id");
    for (const statement of statements) await statement.run();
    return [];
  }
}
class FakeStatement {
  values: unknown[] = [];
  constructor(private db: FakeDB, private sql: string) {}
  bind(...values: unknown[]) { this.values = values; return this; }
  async first() {
    const key = String(this.values[0]);
    const attempts = (this.db.attempts.get(key) ?? 0) + 1;
    this.db.attempts.set(key, attempts);
    return { attempts };
  }
  async all() { return { results: Array.from(this.db.proposals.values(), (payload) => ({ payload })) }; }
  async run() {
    if (this.sql.startsWith("DELETE FROM login_attempts")) this.db.attempts.delete(String(this.values[0]));
    if (this.sql.startsWith("INSERT INTO proposals")) this.db.proposals.set(String(this.values[0]), String(this.values[1]));
    if (this.sql.startsWith("UPDATE proposals")) {
      const id = String(this.values[2]);
      if (!this.db.proposals.has(id)) return { meta: { changes: 0 } };
      this.db.proposals.set(id, String(this.values[0]));
    }
    if (this.sql.startsWith("DELETE FROM proposals")) return { meta: { changes: Number(this.db.proposals.delete(String(this.values[0]))) } };
    return { meta: { changes: 1 } };
  }
}

const proposal = { id: "turno-1", name: "Turno 1", groups: "AB", rows: ["DLLLLLL"], admin: { enabled: false } };
function setup() {
  const db = new FakeDB();
  const env = { DB: db, ASSETS: { fetch: async () => new Response("app") }, APP_PASSWORD: "test-password", SESSION_SECRET: "x".repeat(40) };
  async function call(path: string, method = "GET", value?: unknown, cookie?: string, origin = "https://example.test") {
    const headers: Record<string, string> = { Origin: origin, "CF-Connecting-IP": "192.0.2.1" };
    if (value !== undefined) headers["Content-Type"] = "application/json";
    if (cookie) headers.Cookie = cookie;
    return worker.fetch(new Request(`https://example.test${path}`, { method, headers, ...(value !== undefined ? { body: JSON.stringify(value) } : {}) }), env as never);
  }
  return { db, env, call };
}

describe("shared schedule API", () => {
  it("requires login, rejects cross-origin writes, and invalidates a session after password rotation", async () => {
    const { call, env } = setup();
    expect((await call("/api/proposals")).status).toBe(401);
    expect((await call("/api/login", "POST", { password: "test-password" }, undefined, "https://other.test")).status).toBe(403);
    expect((await call("/api/login", "POST", { password: "incorrect" })).status).toBe(401);
    const login = await call("/api/login", "POST", { password: "test-password" });
    expect(login.status).toBe(200);
    const cookie = login.headers.get("set-cookie")!.split(";")[0];
    expect(login.headers.get("set-cookie")).toContain("HttpOnly; Secure; SameSite=Strict");
    expect(await (await call("/api/session", "GET", undefined, cookie)).json()).toEqual({ authenticated: true });
    env.APP_PASSWORD = "new-password";
    expect((await call("/api/proposals", "GET", undefined, cookie)).status).toBe(401);
  });

  it("keeps the bundled schedules private until login", async () => {
    const { env, call } = setup();
    const document = await worker.fetch(new Request("https://example.test/", { headers: { Accept: "text/html" } }), env as never);
    expect(await document.text()).toContain("Contraseña del equipo".toLowerCase());
    expect((await worker.fetch(new Request("https://example.test/assets/app.js"), env as never)).status).toBe(401);
    const login = await call("/api/login", "POST", { password: "test-password" });
    const cookie = login.headers.get("set-cookie")!.split(";")[0];
    const asset = await worker.fetch(new Request("https://example.test/assets/app.js", { headers: { Cookie: cookie } }), env as never);
    expect(await asset.text()).toBe("app");
  });

  it("stores, updates and removes shared schedules and rejects duplicate batch IDs", async () => {
    const { call } = setup();
    const login = await call("/api/login", "POST", { password: "test-password" });
    const cookie = login.headers.get("set-cookie")!.split(";")[0];
    expect((await call("/api/proposals", "POST", { proposals: [proposal] }, cookie)).status).toBe(201);
    expect((await call("/api/proposals", "POST", { proposals: [proposal] }, cookie)).status).toBe(409);
    expect((await call("/api/proposals", "PUT", { ...proposal, name: "Nuevo" }, cookie)).status).toBe(404);
    expect((await call("/api/proposals/turno-1", "PUT", { ...proposal, name: "Nuevo" }, cookie)).status).toBe(200);
    const list = await (await call("/api/proposals", "GET", undefined, cookie)).json() as { proposals: typeof proposal[] };
    expect(list.proposals[0].name).toBe("Nuevo");
    expect((await call("/api/proposals/turno-1", "DELETE", undefined, cookie)).status).toBe(200);
    expect((await call("/api/proposals/turno-1", "DELETE", undefined, cookie)).status).toBe(404);
  });

  it("throttles repeated bad passwords using the shared database", async () => {
    const { call } = setup();
    for (let i = 0; i < 10; i++) expect((await call("/api/login", "POST", { password: "wrong" })).status).toBe(401);
    expect((await call("/api/login", "POST", { password: "test-password" })).status).toBe(429);
  });

  it("rejects malformed schedules before persisting any of a batch and on update", async () => {
    const { call, db } = setup();
    const cookie = (await call("/api/login", "POST", { password: "test-password" })).headers.get("set-cookie")!.split(";")[0];
    const invalid = { ...proposal, id: "bad", explicit: [{ date: "2027-01-04", group: "Z", code: "D" }] };
    const response = await call("/api/proposals", "POST", { proposals: [proposal, invalid] }, cookie);
    expect(response.status).toBe(400);
    expect((await response.json() as { error: string }).error).toMatch(/explicit\[0\]\.group/);
    expect(db.proposals.size).toBe(0);
    expect((await call("/api/proposals", "POST", { proposals: [proposal] }, cookie)).status).toBe(201);
    const update = await call("/api/proposals/turno-1", "PUT", { ...invalid, id: proposal.id }, cookie);
    expect(update.status).toBe(400);
    expect(JSON.parse(db.proposals.get(proposal.id)!).name).toBe(proposal.name);
  });
});
