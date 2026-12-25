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
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!["127.0.0.1", "localhost"].includes(url.hostname)) return new Response(null, { status: 403 });
    const service = url.pathname.startsWith("/api/") ? env.STORE.get(env.STORE.idFromName(identity.project + ":" + identity.user)) : env.ASSETS;
    const upstream = await service.fetch(request);
    const response = new Response(upstream.body, upstream);
    response.headers.set("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'");
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("X-Content-Type-Options", "nosniff");
    return response;
  }
};
