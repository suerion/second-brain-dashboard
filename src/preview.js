import { api } from "./api.js";
import { identity } from "./policy.js";
import { Store, secure, icon } from "./router.js";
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

const loginStyle = `
  *{box-sizing:border-box}body{display:grid;place-items:center;min-height:100svh;margin:0;
  background:radial-gradient(ellipse at top,#163337,#0b0f16 65%);color:#eff4fc;font:16px/1.6 system-ui}
  main{background:#141b26;border:1px solid #283343;border-radius:20px;padding:clamp(24px,6vw,48px);width:min(90%,420px)}
  small{color:#66e4ce;letter-spacing:2px}h1{margin:12px 0 0;letter-spacing:-1px}
  p{color:#bdcada;margin:6px 0 24px}button{background:#66e4ce;color:#091820;border:0;border-radius:10px;
  padding:14px;width:100%;font:inherit;font-weight:650;cursor:pointer}button:focus-visible{outline:3px solid white}
`;
function loginPage(token) {
  return new Response(`<!doctype html><html lang="de"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="dark"><title>Second Brain · Anmeldung</title>
    <style>${loginStyle}</style>
    <main><small>PRIVATE VORSCHAU</small><h1>Second Brain</h1><p>Lokale KI-Simulation · Nur öffentliche oder synthetische Testdaten</p>
    <form method="post" action="/auth/github/start">
    <input type="hidden" name="proof" value="${token}">
    <button>Mit GitHub anmelden</button></form></main></html>`,
    { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

export class PreviewStore extends Store {
  constructor(ctx, env) {
    super(ctx);
    this.env = env;
    this.sessions = new Sessions(ctx.storage, id=>this.ledger.revoke(id));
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

    if (path === "/favicon.ico" && method === "GET") return icon();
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
      // Only this entry can attest an owner session and a validated CSRF header.
      const actor = {...identity, session:digest, owner:true, csrfVerified:method === "POST",
        valid:()=>sessions.check(digest,subject)};
      return api(new Request(request, { headers }),this.ledger,actor);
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

function apiError(request,status) {
  if (!new URL(request.url).pathname.startsWith("/api/")) return deny(status);
  return Response.json({error:status === 401 ? "Anmeldung erforderlich" :
    status === 403 ? "Zugriff verweigert" : "Dienst nicht verfügbar"}, {status});
}

export default {
  async fetch(request, env) {
    try {
      const raw = await handle(request, env);
      const response = secure(raw.status >= 400 && !raw.body ? apiError(request,raw.status) : raw);
      // Chromium sends Origin: null on form POSTs from no-referrer documents.
      if (response.status === 200 && new URL(request.url).pathname === "/login") {
        response.headers.set("Referrer-Policy", "same-origin");
        const styleHash = await hash(loginStyle);
        const base64 = styleHash.replaceAll("-", "+").replaceAll("_", "/") + "=";
        response.headers.set("Content-Security-Policy",
          response.headers.get("Content-Security-Policy")+"; style-src 'sha256-"+base64+"'");
      }
      return response;
    } catch {
      return secure(apiError(request,503));
    }
  }
};
