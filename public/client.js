export async function request(path, data, csrf) {
  const hint = data ? " Status vor einer weiteren Aktion prüfen." : "";
  let r;
  try {
    r = await fetch("/api/"+path, {
      method:data ? "POST" : "GET", redirect:"error", cache:"no-store",
      headers:data ? {"Content-Type":"application/json", ...(csrf ? {"X-CSRF-Token":csrf} : {})} : {},
      body:data ? JSON.stringify(data) : undefined
    });
  } catch {
    throw Error("Keine Verbindung."+hint);
  }
  const type = (r.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  const safeType = ["text/html","application/json","text/plain"].includes(type) ? type : "unbekannt";
  const route = path.split("?")[0].replace(/[a-f0-9-]{36}/g,":id");
  const version = r.headers.get("x-dashboard-version");
  const info = " · "+(data ? "POST" : "GET")+" /api/"+route+" · HTTP "+r.status+" · "+safeType+
    " · "+new Date().toISOString()+(/^\d+\.\d+\.\d+$/.test(version) ? " · v"+version : "");
  if (r.status === 401) {
    location.replace("/login");
    throw Error("Anmeldung erforderlich.");
  }
  if (r.status === 403) throw Error("Zugriff verweigert."+info+hint);
  if (r.status === 503) throw Error("Dienst vorübergehend nicht verfügbar."+info+hint);
  if (type !== "application/json") throw Error("Unerwartete Antwort."+info+hint);
  let value;
  try { value = await r.json(); }
  catch { throw Error("Antwort nicht lesbar."+info+hint); }
  if (!r.ok) {
    const message = {
      400:"Eingabe prüfen. Nur öffentliche oder synthetische Daten ohne Schlüssel.",
      404:"Eintrag nicht gefunden.",409:"Status oder Freigabe prüfen.",
      413:"Eingabe zu groß.",429:"Limit erreicht. Bitte Nutzung und Wartezeit prüfen."
    }[r.status];
    throw Error((message ?? "Anfrage fehlgeschlagen.")+info+hint);
  }
  const valid = {
    overview: () => Array.isArray(value) && value.every(row => Number.isInteger(row?.n)),
    events: () => Array.isArray(value) && value.every(row => typeof row?.task === "string"),
    tasks: () => Array.isArray(value) && value.every(row => typeof row?.id === "string"),
    usage: () => value.mockMonth && value.fixtureMonth && value.fixture && value.quota && value.limits && Array.isArray(value.attempts),
    providers: () => value.templates?.length && Array.isArray(value.catalog) && value.scenarios && value.live === false,
    session: () => typeof value.csrf === "string"
  };
  if (!value || typeof value !== "object" || (!data && valid[route] && !valid[route]()))
    throw Error("Unvollständige Antwort."+info+hint);
  return value;
}
