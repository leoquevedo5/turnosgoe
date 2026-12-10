/// <reference lib="dom" />
import { validateProposalStructure } from "../packages/engine/src/proposal-structure";
/** Minimal shared schedule API. The application and all schedule calculations remain client-side. */
interface Statement {
  bind(...values: unknown[]): Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number } }>;
}
interface Database {
  prepare(sql: string): Statement;
  batch(statements: Statement[]): Promise<unknown[]>;
}
interface Env {
  DB: Database;
  ASSETS: { fetch(request: Request): Promise<Response> };
  APP_PASSWORD: string;
  SESSION_SECRET: string;
}

const encoder = new TextEncoder();
const COOKIE = "rotation_session";
const SESSION_SECONDS = 7 * 24 * 60 * 60;
const MAX_BODY = 2 * 1024 * 1024;

function reply(data: unknown, status = 200, extra: HeadersInit = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...extra },
  });
}
function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
async function digest(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
}
function equal(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let different = 0;
  for (let i = 0; i < a.length; i++) different |= a[i] ^ b[i];
  return different === 0;
}
async function signature(expiry: string, env: Env): Promise<string> {
  // Incorporating the password invalidates existing cookies after either secret is rotated.
  const keyBytes = await crypto.subtle.digest("SHA-256", encoder.encode(`${env.SESSION_SECRET}\0${env.APP_PASSWORD}`));
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(expiry))));
}
async function authenticated(request: Request, env: Env): Promise<boolean> {
  const cookie = request.headers.get("Cookie")?.split(";").map((x) => x.trim()).find((x) => x.startsWith(`${COOKIE}=`));
  if (!cookie) return false;
  const token = cookie.slice(COOKIE.length + 1);
  const match = /^(\d{1,12})\.([a-f0-9]{64})$/.exec(token);
  if (!match || Number(match[1]) <= Math.floor(Date.now() / 1000)) return false;
  const expected = await signature(match[1], env);
  return equal(encoder.encode(match[2]), encoder.encode(expected));
}
function sameOrigin(request: Request): boolean {
  // Browsers attach Origin to these fetch writes. Refuse missing as well as foreign origins.
  const origin = request.headers.get("Origin");
  return origin === new URL(request.url).origin && request.headers.get("Sec-Fetch-Site") !== "cross-site";
}
async function body(request: Request): Promise<unknown> {
  if (!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json")) throw new Error("Se requiere contenido JSON.");
  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > MAX_BODY) throw new Error("El archivo es demasiado grande.");
  const text = await request.text();
  if (encoder.encode(text).byteLength > MAX_BODY) throw new Error("El archivo es demasiado grande.");
  try { return JSON.parse(text); } catch { throw new Error("El JSON no es válido."); }
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function validProposal(value: unknown): value is Record<string, unknown> & { id: string } {
  return isRecord(value) && typeof value.id === "string" && value.id.length > 0 && value.id.length <= 160 && !value.id.includes("/")
    && typeof value.name === "string" && value.name.length > 0 && value.name.length <= 500
    && (typeof value.groups === "string" || (Array.isArray(value.groups) && value.groups.every((g) => typeof g === "string")))
    && Array.isArray(value.rows) && value.rows.every((r) => typeof r === "string") && isRecord(value.admin);
}

// The built-in schedules are bundled with the UI, so the assets themselves must also be private.
const LOGIN_PAGE = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Acceso · Turnos</title><style>
  *{box-sizing:border-box}body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#f3f5f4;color:#17342e;font:16px/1.5 system-ui,sans-serif;padding:24px}
  main{width:min(100%,420px);background:white;border:1px solid #dce5e0;border-radius:20px;box-shadow:0 15px 50px #1d3c2d16;padding:32px}
  h1{margin:0 0 8px;font-size:1.8rem}p{color:#526b62;margin:0 0 24px}label{font-weight:650;display:block;margin-bottom:8px}
  input,button{width:100%;min-height:48px;border-radius:10px;font:inherit}input{border:1px solid #a9bcb2;padding:10px 12px}button{border:0;background:#196d54;color:white;font-weight:700;margin-top:16px;cursor:pointer}
  button:disabled{opacity:.6}#error{color:#a32323;margin:14px 0 0;min-height:1.5em}input:focus-visible,button:focus-visible{outline:3px solid #75c7ab;outline-offset:2px}
  </style></head><body><main><h1>Horarios compartidos</h1><p>Ingresa la contraseña del equipo para continuar.</p><form id="login"><label for="password">Contraseña</label><input id="password" name="password" type="password" autocomplete="current-password" required autofocus><button type="submit">Entrar</button><p id="error" role="alert"></p></form></main><script>
  document.getElementById('login').addEventListener('submit',async function(event){event.preventDefault();const button=this.querySelector('button');const error=document.getElementById('error');button.disabled=true;error.textContent='';try{const response=await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:document.getElementById('password').value})});const result=await response.json();if(!response.ok){error.textContent=result.error||'No se pudo iniciar sesión.';return}location.reload()}catch{error.textContent='No se pudo conectar. Inténtalo de nuevo.'}finally{button.disabled=false}});
  </script></body></html>`;

async function api(request: Request, env: Env): Promise<Response> {
  if (!env.DB || !env.APP_PASSWORD || !env.SESSION_SECRET || env.SESSION_SECRET.length < 32) {
    return reply({ error: "El servicio aún no está configurado." }, 503);
  }
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  if (!["GET", "HEAD", "OPTIONS"].includes(method) && !sameOrigin(request)) return reply({ error: "Origen no permitido." }, 403);
  if (path === "/api/session" && method === "GET") return reply({ authenticated: await authenticated(request, env) });
  if (path === "/api/login" && method === "POST") {
    // Cloudflare supplies this header; hash it so the rate-limit table does not retain IP addresses.
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const key = hex(await digest(`${env.SESSION_SECRET}\0${ip}`));
    const now = Math.floor(Date.now() / 1000);
    const attempt = await env.DB.prepare(`INSERT INTO login_attempts (key, window_start, attempts) VALUES (?, ?, 1)
      ON CONFLICT(key) DO UPDATE SET
        attempts = CASE WHEN window_start <= ? THEN 1 ELSE attempts + 1 END,
        window_start = CASE WHEN window_start <= ? THEN ? ELSE window_start END
      RETURNING attempts`).bind(key, now, now - 900, now - 900, now).first<{ attempts: number }>();
    if (!attempt || attempt.attempts > 10) return reply({ error: "Demasiados intentos. Inténtalo de nuevo en 15 minutos." }, 429);
    let value: unknown;
    try { value = await body(request); } catch (error) { return reply({ error: (error as Error).message }, 400); }
    const password = isRecord(value) && typeof value.password === "string" ? value.password : "";
    if (!equal(await digest(password), await digest(env.APP_PASSWORD))) return reply({ error: "Contraseña incorrecta." }, 401);
    await env.DB.prepare("DELETE FROM login_attempts WHERE key = ?").bind(key).run();
    const expiry = String(now + SESSION_SECONDS);
    const token = `${expiry}.${await signature(expiry, env)}`;
    return reply({ authenticated: true }, 200, { "Set-Cookie": `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_SECONDS}` });
  }
  if (path === "/api/logout" && method === "POST") {
    return reply({ authenticated: false }, 200, { "Set-Cookie": `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0` });
  }
  if (!await authenticated(request, env)) return reply({ error: "Inicia sesión para continuar." }, 401);
  if (path === "/api/proposals" && method === "GET") {
    const rows = await env.DB.prepare("SELECT payload FROM proposals ORDER BY updated_at DESC, id ASC").all<{ payload: string }>();
    return reply({ proposals: rows.results.map((row) => JSON.parse(row.payload)) });
  }
  if (path === "/api/proposals" && method === "POST") {
    let value: unknown;
    try { value = await body(request); } catch (error) { return reply({ error: (error as Error).message }, 400); }
    const proposals = isRecord(value) ? value.proposals : null;
    if (!Array.isArray(proposals) || !proposals.length || proposals.length > 100 || !proposals.every(validProposal)) return reply({ error: "La lista de horarios no es válida." }, 400);
    if (new Set(proposals.map((p) => p.id)).size !== proposals.length) return reply({ error: "Hay identificadores duplicados en la importación." }, 409);
    try { proposals.forEach((proposal, i) => validateProposalStructure(proposal, i)); }
    catch (error) { return reply({ error: (error as Error).message }, 400); }
    try {
      await env.DB.batch(proposals.map((p) => env.DB.prepare("INSERT INTO proposals (id, payload, updated_at) VALUES (?, ?, ?)").bind(p.id, JSON.stringify(p), Date.now())));
    } catch (error) {
      if (String(error).includes("UNIQUE constraint failed")) return reply({ error: "Ya existe un horario con ese identificador. Actualiza la lista e inténtalo de nuevo." }, 409);
      throw error;
    }
    return reply({ proposals }, 201);
  }
  if (path.startsWith("/api/proposals/") && (method === "PUT" || method === "DELETE")) {
    let id: string;
    try { id = decodeURIComponent(path.slice("/api/proposals/".length)); } catch { return reply({ error: "Identificador no válido." }, 400); }
    if (!id || id.includes("/")) return reply({ error: "Identificador no válido." }, 400);
    if (method === "DELETE") {
      const result = await env.DB.prepare("DELETE FROM proposals WHERE id = ?").bind(id).run();
      return result.meta.changes ? reply({ ok: true }) : reply({ error: "Horario no encontrado." }, 404);
    }
    let proposal: unknown;
    try { proposal = await body(request); } catch (error) { return reply({ error: (error as Error).message }, 400); }
    if (!validProposal(proposal) || proposal.id !== id) return reply({ error: "El horario no es válido." }, 400);
    try { validateProposalStructure(proposal); } catch (error) { return reply({ error: (error as Error).message }, 400); }
    const result = await env.DB.prepare("UPDATE proposals SET payload = ?, updated_at = ? WHERE id = ?").bind(JSON.stringify(proposal), Date.now(), id).run();
    return result.meta.changes ? reply({ proposal }) : reply({ error: "Horario no encontrado." }, 404);
  }
  return reply({ error: "Ruta no encontrada." }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      if (new URL(request.url).pathname.startsWith("/api/")) return await api(request, env);
      if (!env.DB || !env.APP_PASSWORD || !env.SESSION_SECRET || env.SESSION_SECRET.length < 32) return reply({ error: "El servicio aún no está configurado." }, 503);
      if (await authenticated(request, env)) return env.ASSETS.fetch(request);
      if (request.method === "GET" && request.headers.get("Accept")?.includes("text/html")) {
        return new Response(LOGIN_PAGE, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
      }
      return reply({ error: "Inicia sesión para continuar." }, 401);
    }
    catch (error) {
      console.error("Error de API:", error);
      return reply({ error: "No se pudo acceder a los horarios. Inténtalo de nuevo." }, 503);
    }
  },
};
