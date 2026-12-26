import { check } from "./policy.js";

const states = {
  pending:"Freigabe offen", approved:"Freigegeben", expired:"Abgelaufen", rejected:"Abgelehnt",
  dispatching:"Versand gestartet", review:"Ungeprüft", accepted:"Angenommen", declined:"Verworfen",
  failed:"Fehler", limited:"Rate-Limit", unconfirmed:"Versand ungeklärt"
};
const local = new Intl.DateTimeFormat("de-AT",{timeZone:"Europe/Vienna",dateStyle:"medium",timeStyle:"long"});
function block(value) {
  const text = String(value ?? "");
  const fence = "~".repeat(Math.max(2,...Array.from(text.matchAll(/~+/g), m=>m[0].length))+1);
  return fence+"\n"+text+"\n"+fence;
}
export function filename(t) {
  const slug = t.title.normalize("NFKD").replace(/\p{M}/gu,"").replace(/[^a-z0-9]+/gi,"-").slice(0,48).replace(/^-|-$/g,"");
  const date = new Date(t.events[0].time).toISOString().slice(0,10);
  return [t.project,date,slug || "Auftrag",t.id.slice(0,8)].join("-")+".md";
}
export function markdown(t) {
  check(t.result, "Kein Ergebnis");
  const lines = [
    "# Simulation · "+(states[t.status] ?? "Ungeprüft"),
    t.id+" · Version "+t.version+" · "+t.provider+" / "+t.model+" · keine externe Übertragung",
    "## Auftrag", block(t.title), block(t.input),
    "## Arbeitsfreigabe", "Einmalig verbraucht je Versuch · "+t.count+(t.count === 1 ? " Versuch" : " Versuche"),
    "## Ergebnis"+(t.finish === "length" ? " (gekürzt)" : ""), block(t.result),
    "## Nutzung · Simulation · 0,00 €"
  ];
  for (const a of t.attempts ?? [{n:1}]) {
    const source = a.quality === "calculated" ? "Summe berechnet" : "simuliert";
    lines.push("Versuch "+a.n+" · Version "+(a.version ?? t.version ?? 1)+" · "+
      (a.status === "review" ? "Ergebnis geliefert" : states[a.status] ?? "Simulation")+" · "+(a.reserved ?? t.budget)+" Token reserviert · "+
      (a.total == null ? "Verbrauch unbekannt" :
        a.input+" Eingabe + "+a.output+" Ausgabe = "+a.total+" Token ("+source+")"));
  }
  lines.push("## Ereignishistorie",t.events.map(e =>
    "- "+new Date(e.time).toISOString()+" · "+local.format(e.time)+" (Europe/Vienna) · "+states[e.status]).join("\n"));
  return lines.join("\n\n");
}
