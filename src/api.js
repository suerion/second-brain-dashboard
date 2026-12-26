import { schemas } from "./contracts.js";
import { check, Problem, verify } from "./policy.js";
import { templates, scenarios } from "./fixtures.js";
import { provider, catalog } from "./adapters/registry.js";
import { markdown, filename } from "./export.js";
export async function api(request, ledger, actor) {
  try {
    const url = new URL(request.url);
    const unlock = url.pathname === "/api/usage/unlock";
    if (unlock) check(actor?.owner === true, "Eigentümersitzung erforderlich", 401);
    const route = unlock ? [url.pathname,"unlock"] : url.pathname.match(/^\/api\/(tasks|usage|overview|events|providers)(?:\/([a-f0-9-]{36})(?:\/(revise|approval|run|review|export))?)?$/);
    check(route && (!route[2] || route[1] === "tasks"), "Unbekannter Pfad", 404);
    const [, path, id, operation] = route;
    const action = operation || (id ? "details" : path === "tasks" && request.method === "POST" ? "create" : path);
    const schema = schemas[action];
    check(request.method === (schema ? "POST" : "GET"), "Methode nicht erlaubt", 405);
    let body;
    if (schema) {
      check(request.headers.get("origin") === url.origin, "Fremder Ursprung", 403);
      check(request.headers.get("content-type") === "application/json", "JSON erforderlich", 415);
      const reader = request.body?.getReader();
      check(reader, "Leere Anfrage", 400);
      const chunks = [];
      let size = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 4096) {
          void reader.cancel();
          throw new Problem("Zu groß", 413);
        }
        chunks.push(value);
      }
      const bytes = await new Blob(chunks).arrayBuffer();
      let data;
      try { data = JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)); }
      catch { throw new Problem("Ungültiges JSON",400); }
      const parsed = schema.safeParse(data);
      check(parsed.success, "Ungültige Eingabe", 400);
      body = parsed.data;
    }
    verify(actor);
    if (action === "providers") return Response.json({ ...provider, catalog, live:false, templates: templates.map(([title, input]) => ({ title, input })), scenarios });
    const offset = Number(url.searchParams.get("offset") || 0);
    check(Number.isSafeInteger(offset) && offset >= 0, "Ungültige Position", 400);
    const data = await ledger.handle(action, id, body, offset, actor);
    if (action === "export") return new Response(markdown(data), { headers: { "Content-Type": "text/markdown; charset=utf-8", "Content-Disposition": 'attachment; filename="' + filename(data) + '"' } });
    return Response.json(data);
  } catch (e) {
    if (e instanceof Problem) return Response.json({ error: e.message }, { status: e.status });
    return Response.json({ error: "Anfrage fehlgeschlagen" }, { status: e instanceof SyntaxError ? 400 : 500 });
  }
}
