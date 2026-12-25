import { check } from "./policy.js";
export function markdown(t) {
  check(t.result, "Kein Ergebnis");
  return [
    `# ${t.title}`,
    "Simulation · " + t.id,
    "## Arbeitsauftrag",
    t.input,
    "## Arbeitsfreigabe",
    t.provider + " / " + t.model + " · einmalig verbraucht",
    "## Ergebnis",
    t.result,
    "## Prüfung",
    { accepted: "Angenommen", declined: "Abgelehnt" }[t.status] || "Offen",
    "## Simulierte Nutzung",
    t.count + " Versuch(e) · " + t.count * t.budget + " Token reserviert · 0,00 €",
    "## Ereignishistorie",
    ...t.events.map((e) => "- " + new Date(e.time).toISOString() + " · " + e.status)
  ].join("\n\n");
}
