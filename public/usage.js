export const fmt = n => n == null ? "unbekannt" : n.toLocaleString("de-DE");
export function total(row) {
  if (row.total == null) return "Tokenverbrauch unbekannt";
  return fmt(row.input)+" ein + "+fmt(row.output)+" aus = "+fmt(row.total)+" Token"+
    (row.quality === "calculated" ? " (berechnet)" : " (Testantwort)")+
    (row.unknown ? " · Teilsumme" : "");
}

export function usageCards(u, card, el, stamp, compact, unlockButton) {
  const cards = [];
  for (const [label, today, month] of [
    ["Mock",u,u.mockMonth],["Groq-Test",u.fixture,u.fixtureMonth]
  ]) {
    const pane = card(label+" · Simulation");
    for (const [key,title] of [["calls","Versuche"],["tokens","Budget belegt"]]) {
      const bar = el("progress");
      bar.max = u.limits[key];
      bar.value = today[key];
      bar.setAttribute("aria-label",title);
      const ratio = today[key]/bar.max;
      const warning = ratio >= 1 ? "Limit erreicht" : ratio >= .9 ? "90 % erreicht" : ratio >= .7 ? "70 % erreicht" : "";
      pane.append(el("small",title+" · "+fmt(today[key])+" / "+fmt(bar.max)+" · Rest "+fmt(Math.max(0,bar.max-today[key]))));
      if (warning) pane.append(el("b",warning,"limited"));
      pane.append(bar);
    }
    if (compact) {
      pane.append(el("small",u.day+" UTC · "+(today.calls ? total(today) : "Noch keine Versuche")));
      cards.push(pane);
      continue;
    }
    for (const [date,row] of [[u.day,today],[u.month,month]]) {
      pane.append(el("h3",date+" UTC"), el("p",row.calls+(row.calls === 1 ? " Versuch · " : " Versuche · ")+fmt(row.reserved ?? row.tokens)+" reserviert"),
        el("small",total(row)+" · "+row.unknown+" ohne Messwert · "+row.errors+" Fehler seit v0.2"));
    }
    pane.append(el("small","Quelle: lokales Journal · "+stamp(u.at)));
    cards.push(pane);
  }
  if (compact) return cards;
  const q = u.quota;
  const rate = card("Groq · Testgrenzen");
  rate.append(el("p","openai/gpt-oss-120b · kein Netzversand"),
    el("small","1 Start pro 60 s · maximal 2 Versuche je Auftrag"));
  if (q.blocked) {
    rate.append(el("p",q.blocked,"limited"));
    if (u.canUnlock && unlockButton) rate.append(unlockButton(q));
    else rate.append(el("small","Entsperrung nur in einer angemeldeten Eigentümersitzung."));
  }
  if (q.lastUnlock) {
    const audit = q.lastUnlock;
    rate.append(el("small","Zuletzt entsperrt am "+stamp(audit.time)+" · "+audit.actor+
      " · "+audit.reason+" · Ungültige Freigaben: "+audit.revoked));
  }
  if (q.nextStart > u.at) rate.append(el("p","Pause bis "+stamp(q.nextStart),"limited"));
  for (const [key,title] of [["rpd","Anfragen pro Tag"],["tpm","Token pro Minute"]]) {
    const window = q.rate?.[key];
    const v = window?.resetAt && window.resetAt <= u.at ? null : window;
    rate.append(el("small",title+" · Rest "+fmt(v?.remaining)+" / "+fmt(v?.limit)+
      (v?.resetAt ? (v.estimated ? " · Ersatzfrist bis " : " · Reset ")+stamp(v.resetAt) : "")));
  }
  rate.append(el("small","Testdaten · Stand "+(q.updated ? stamp(q.updated) : "unbekannt")));
  const costs = card("Zusatzbudget · 0 €");
  costs.append(el("p","Externe KI-Aufrufe gesperrt. Beide Simulationen kosten 0 €."),
    el("small","Keine Kontoschnittstelle · Ist-Kosten und Prognose unbekannt"));
  for (const line of ["Groq API · Organisation und andere Aufrufe", "Webabos · ChatGPT und Codex gemeinsam",
    "Zusatzcredits", "Cloudflare Workers · Requests und CPU", "Durable Objects · Requests und GB-s",
    "SQLite · Zeilen gelesen / geschrieben und Speicher","Builds · Minuten", "Workers AI · Token und Neurons"])
    costs.append(el("small",line+" · unbekannt"));
  return [...cards,rate,costs];
}
