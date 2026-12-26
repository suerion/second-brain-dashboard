import { Store, secure } from "./router.js";
import { callback, authorizeURL, hash, previewOrigin, random, verifyOwner } from "./oauth.js";
import { Sessions, lifetime } from "./sessions.js";

const flowName = "__Host-Flow";
const sessionName = "__Host-Session";
const deny = (status = 403) => new Response(null, { status });
const valid = value => /^[\w-]{43}$/.test(value ?? "");

function cookie(request, name) {
  const values = (request.headers.get("cookie") || "").split(";")
    .map(v => v.trim()).filter(v => v.startsWith(name + "="));
  const value = values[0]?.slice(name.length + 1);
  return values.length === 1 && valid(value) ? value : "";
}
function setCookie(response, name, value, seconds) {
  response.headers.append("Set-Cookie", name + "=" + value +
    "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=" + seconds);
  return response;
}
function redirect(location) {
  return new Response(null, { status: 303, headers: { Location: location } });
}
async function readProof(request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  let form = "";
  while (true) {
    const {value, done} = await reader.read();
    if (done) break;
    if (value.byteLength + form.length > 49) {
      void reader.cancel();
      return null;
    }
    form += new TextDecoder().decode(value);
  }
  return /^proof=[\w-]{43}$/.test(form) ? form.slice(6) : null;
}

function loginPage(token) {
  return new Response(`<!doctype html><html lang="de"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="dark"><title>Second Brain · Anmeldung</title>
    <main><h1>Second Brain</h1><p>Private Vorschau · Nur synthetische Testdaten</p>
    <form method="post" action="/auth/github/start">
    <input type="hidden" name="proof" value="${token}">
    <button>Mit GitHub anmelden</button></form></main></html>`,
    { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

export class PreviewStore extends Store {
  constructor(ctx, env) {
    super(ctx);
    this.env = env;
    this.sessions = new Sessions(ctx.storage);
    this.storage = ctx.storage;
  }
  async fetch(request) {
    const env = this.env;
    const url = new URL(request.url);
    const origin = previewOrigin(env);
    const path = url.pathname;
    const method = request.method;
    if (!origin || url.origin !== origin) return deny();
    if (method === "POST" && request.headers.get("origin") !== origin) return deny();
    const browser = cookie(request, flowName);
    const sid = cookie(request, sessionName);
    const sessions = this.sessions;

    if (path === "/login" && method === "GET") {
      const nonce = random(), proof = random();
      if (!sessions.issue(await hash("browser:"+nonce), "form", await hash(proof))) return deny(429);
      return setCookie(loginPage(proof), flowName, nonce, 300);
    }
    if (path === "/auth/github/start" && method === "POST") {
      if (!browser || request.headers.get("content-type") !== "application/x-www-form-urlencoded") return deny();
      const proof = await readProof(request);
      if (!proof || !sessions.consume(await hash("browser:"+browser), "form", await hash(proof))) return deny();
      const nonce = random(), state = random();
      // The independent HttpOnly nonce allows re-derivation without storing the verifier.
      const target = await authorizeURL(env, origin, state, await hash("pkce:"+nonce));
      if (!sessions.issue(await hash("browser:"+nonce), "oauth", await hash(state))) return deny(429);
      return setCookie(redirect(target), flowName, nonce, 300);
    }
    const subject = await hash("github:"+env.GITHUB_OWNER_ID);
    const digest = sid ? await hash("session:"+sid) : "";
    if (path === callback && method === "GET") {
      const params = url.searchParams;
      const code = params.get("code"), state = params.get("state");
      if (!browser || params.has("error") || params.getAll("code").length !== 1 ||
          params.getAll("state").length !== 1 || !valid(state) || !code || code.length > 512) return deny();
      const flow = sessions.consume(await hash("browser:"+browser), "oauth", await hash(state));
      if (!flow) return deny();
      await this.storage.sync();
      if (!await verifyOwner(env, origin, code, await hash("pkce:"+browser))) return deny();
      const fresh = random();
      if (!sessions.open(flow, await hash("session:"+fresh), subject, digest)) return deny();
      const response = setCookie(redirect("/"), flowName, "", 0);
      return setCookie(response, sessionName, fresh, lifetime/1000);
    }

    const csrf = sid ? await hash("csrf:"+sid) : "";
    if (!sid || !sessions.check(digest, subject)) {
      return method === "GET" && (path === "/" || path === "/index.html") ? redirect("/login") : deny(401);
    }
    if (method === "POST") {
      if (request.headers.get("x-csrf-token") !== csrf ||
          request.headers.get("content-type") !== "application/json") return deny();
      if (path === "/api/logout" || path === "/api/logout-all") {
        sessions.revoke(digest, path === "/api/logout-all");
        return setCookie(Response.json({ ok: true }), sessionName, "", 0);
      }
    }
    if (path === "/api/session" && method === "GET") return Response.json({ csrf });
    if (path.startsWith("/api/")) {
      const headers = new Headers();
      for (const key of ["origin", "content-type"]) {
        if (request.headers.has(key)) headers.set(key, request.headers.get(key));
      }
      return super.fetch(new Request(request, { headers }));
    }
    return method === "GET" || method === "HEAD" ? new Response(null,{status:204}) : deny();
  }
}

async function handle(request, env) {
  const url = new URL(request.url);
  if (url.origin !== previewOrigin(env) ||
      (request.headers.has("host") && request.headers.get("host") !== url.host)) return deny();
  if (!["GET","HEAD","POST"].includes(request.method)) return deny(405);
  const store = env.STORE.get(env.STORE.idFromName("dashboard-preview-v1"));
  const response = await store.fetch(request);
  if (response.status !== 204 || url.pathname.startsWith("/api/")) return response;
  const asset = new Request(url.origin + url.pathname, {method:request.method, redirect:"manual"});
  return env.ASSETS.fetch(asset);
}

export default {
  async fetch(request, env) {
    try {
      const response = secure(await handle(request, env));
      // Chromium sends Origin: null on form POSTs from no-referrer documents.
      if (response.status === 200 && new URL(request.url).pathname === "/login") {
        response.headers.set("Referrer-Policy", "same-origin");
      }
      return response;
    } catch {
      return secure(deny(503));
    }
  }
};
