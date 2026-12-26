import { Ledger } from "./store.js";
import { api } from "./api.js";
import { identity, loopback } from "./policy.js";
export class Store {
  constructor(ctx) {
    this.ledger = new Ledger(ctx.storage);
  }
  fetch(request) {
    return api(request, this.ledger, loopback);
  }
}

export async function route(request, env) {
  const url = new URL(request.url);
  if (url.pathname === "/favicon.ico") return secure(icon());
  const service = url.pathname.startsWith("/api/")
    ? env.STORE.get(env.STORE.idFromName(identity.project + ":" + identity.user))
    : env.ASSETS;
  const upstream = await service.fetch(request);
  return secure(upstream);
}

export function secure(upstream) {
  const response = new Response(upstream.body, upstream);
  response.headers.set("X-Dashboard-Version", "0.2.0");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'");
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}

export function icon() {
  return new Response('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><path fill="#66e4ce" d="M1 10 16 2l15 8-15 8zM1 16l4-2 11 6 11-6 4 2-15 8zM1 22l4-2 11 6 11-6 4 2-15 8z"/></svg>',
    {headers:{"Content-Type":"image/svg+xml"}});
}
