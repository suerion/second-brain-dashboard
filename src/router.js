import { Ledger } from "./store.js";
import { api } from "./api.js";
import { identity } from "./policy.js";
export class Store {
  constructor(ctx) {
    this.ledger = new Ledger(ctx.storage);
  }
  fetch(request) {
    return api(request, this.ledger);
  }
}

export async function route(request, env) {
  const url = new URL(request.url);
  const service = url.pathname.startsWith("/api/")
    ? env.STORE.get(env.STORE.idFromName(identity.project + ":" + identity.user))
    : env.ASSETS;
  const upstream = await service.fetch(request);
  return secure(upstream);
}

export function secure(upstream) {
  const response = new Response(upstream.body, upstream);
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'");
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}
