import { schemas } from "./contracts.js";
import { check, Problem } from "./policy.js";
import { templates, scenarios } from "./fixtures.js";
import { provider } from "./adapters/registry.js";
import { markdown } from "./export.js";
export async function api(request, ledger) {
  try {
    const url = new URL(request.url);
    const route = url.pathname.match(/^\/api\/(tasks|usage|overview|events|providers)(?:\/([a-f0-9-]{36})(?:\/(approval|run|review|export))?)?$/);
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
      const parsed = schema.safeParse(JSON.parse(new TextDecoder().decode(bytes)));
      check(parsed.success, "Ungültige Eingabe", 400);
      body = parsed.data;
    }
    if (action === "providers") return Response.json({ ...provider, templates: templates.map(([title, input]) => ({ title, input })), scenarios });
    const offset = Number(url.searchParams.get("offset") || 0);
    check(Number.isSafeInteger(offset) && offset >= 0, "Ungültige Position", 400);
    const data = await ledger.handle(action, id, body, offset);
    if (action === "export") return new Response(markdown(data), { headers: { "Content-Type": "text/markdown; charset=utf-8", "Content-Disposition": 'attachment; filename="' + id + '.md"' } });
    return Response.json(data);
  } catch (e) {
    if (e instanceof Problem) return Response.json({ error: e.message }, { status: e.status });
    return Response.json({ error: "Anfrage fehlgeschlagen" }, { status: e instanceof SyntaxError ? 400 : 500 });
  }
}
