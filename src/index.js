import { route } from "./router.js";
export { Store } from "./router.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!["127.0.0.1", "localhost"].includes(url.hostname)) return new Response(null, { status: 403 });
    return route(request, env);
  }
};
