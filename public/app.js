import { request } from "./client.js";
import { usageCards, total } from "./usage.js";
const $ = (s) => document.querySelector(s);
const content = $("#content"), modal = $("dialog"), panel = $("#body");
const labels = { pending: "Freigabe offen", approved: "Freigegeben", expired: "Abgelaufen", rejected: "Abgelehnt", dispatching: "Versand gestartet", review: "Prüfung offen", accepted: "Angenommen", declined: "Verworfen", failed: "Fehler", limited: "Rate-Limit", unconfirmed: "Versand ungeklärt" };
const attemptLabel = status => status === "review" ? "Ergebnis geliefert" : labels[status];
const el = (tag, text, cls = "") => {
  const n = document.createElement(tag);
  n.textContent = text ?? "";
  n.className = cls;
  return n;
};
function button(text, fn, cls) {
  const n = el("button", text, cls);
  n.onclick = async () => {
    n.disabled = true;
    const dialogAction = modal.contains(n);
    if (dialogAction) modal.inert = true;
    try {
      await guard(fn);
    } finally {
      if (dialogAction) modal.inert = false;
      n.disabled = false;
    }
  };
  return n;
}
async function guard(fn) {
  const alert = $("[role=alert]");
  alert.textContent = "";
  try {
    await fn();
  } catch (e) {
    modal.close();
    alert.textContent = e.message;
    $("#refresh").hidden = false;
  }
}
let csrf;
const api = (path, data) => request(path, data, csrf);
let page = 0, offset = 0, config, configError;
const nav = [...document.querySelectorAll("nav button")];
const stamp = (time) => new Date(time).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" });
function rows(items, events = false) {
  const list = el("div");
  if (!items.length) list.append(el("p", events ? "Noch keine Ereignisse." : "Erstelle deinen ersten Testauftrag mit „Neuer Auftrag“."));
  for (const item of items) {
    const row = button("", () => details(item.task || item.id), "row");
    const name = el("span", item.title);
    name.append(el("small", events ? stamp(item.time) : item.id.slice(0, 8) + " · " + item.model));
    row.append(name, el("b", labels[item.status], item.status));
    list.append(row);
  }
  return list;
}
function card(title) {
  const n = el("article");
  n.append(el("h2", title));
  return n;
}
async function render() {
  const view = page, start = offset;
  const root = el("div");
  if (view === 0 || view === 3) {
    const errors = configError ? [configError] : [];
    const read = async path => {
      try { return await api(path); }
      catch (e) { errors.push(e.message); return null; }
    };
    const [stats, u, tasks, events] = view === 3 ? [null,await read("usage?offset="+start)] :
      await Promise.all(["overview","usage","tasks","events"].map(read));
    if (page !== view || offset !== start) return;
    $("[role=alert]").textContent = errors.join(" ");
    $("#refresh").hidden = !errors.length;
    const count = (...states) => stats == null ? "?" : stats.reduce((n, r) => n + (!states.length || states.includes(r.status) ? r.n : 0), 0);
    const grid = el("div", "", "grid");
    for (const [title, n] of [["Aufträge", count()], ["Freigabe offen", count("pending", "expired")], ["Prüfung offen", count("review")]]) {
      const metric = el("article");
      metric.append(el("small", title), el("em", n));
      grid.append(metric);
    }
    const cards = u ? usageCards(u,card,el,stamp,view===0,csrf ? unlockButton : null) : [card("Nutzung unbekannt")];
    if (view === 3) {
      root.className = "usage-grid";
      root.append(...cards);
      if (u) {
        const journal = card("Versuche seit v0.2 · ab Eintrag "+(start+1));
        journal.className = "journal";
        if (!u.attempts.length) journal.append(el("p","Noch keine Versuche erfasst."));
        for (const item of u.attempts) {
          const row = button("",()=>details(item.task),"row");
          const name = el("span",item.task.slice(0,8)+" · Version "+item.version+
            " · Versuch "+item.n+" · "+item.model);
          name.append(el("small",stamp(item.started)+" · "+item.reserved+" reserviert · "+total(item)));
          row.append(name,el("b",attemptLabel(item.status),item.status));
          journal.append(row);
        }
        pagination(journal,u.attempts.length);
        root.append(journal);
      }
    } else {
      const layout = el("div", "", "layout"), left = el("div"), right = el("div");
      const recent = card("Aktuelle Aufträge"), history = card("Letzte Ereignisse");
      recent.append(tasks ? rows(tasks.slice(0,5)) : "Aufträge nicht verfügbar");
      history.append(events ? rows(events.slice(0,3),true) : "Ereignisse nicht verfügbar");
      left.append(recent, history);
      const provider = card("KI-Anbieter");
      provider.append(el("b","Mock · Standard"),el("p","Groq · lokaler Test"),el("small","Kein Versand an KI-Anbieter"));
      right.append(provider,...cards.slice(0,2));
      layout.append(left, right);
      root.append(grid, layout);
    }
  } else {
    const items = await api((view === 1 ? "tasks" : "events") + "?offset=" + start);
    const list = card("Ab Eintrag " + (start + 1));
    list.append(rows(items, view === 2));
    pagination(list,items.length);
    root.append(list);
  }
  if (page === view && offset === start) content.replaceChildren(root);
}
function pagination(list,length) {
  if (offset) list.append(button("Zurück", () => {
    offset -= 25;
    return render();
  }));
  if (length === 25) list.append(button("Weiter", () => {
    offset += 25;
    return render();
  }));
}
function open(title) {
  $("#heading").textContent = title;
  panel.replaceChildren();
  modal.showModal();
  modal.scrollTop = 0;
}
function select(title, options) {
  const label = el("label", title), node = el("select");
  for (const [value, name] of Object.entries(options)) node.add(new Option(name, value));
  label.append(node);
  panel.append(label);
  return node;
}
function templateForm() {

  const template = select("Synthetische Vorlage", config.templates.map((t) => t.title));
  const preview = el("pre", config.templates[0].input);
  template.onchange = () => preview.textContent = config.templates[template.value].input;
  panel.append(preview);
  const scenario = select("Simulation · " + config.model, config.scenarios);
  const budget = select("Tokenbudget", { 500: "500", 1e3: "1.000", 2e3: "2.000" });
  panel.append(button("Auftrag erstellen", async () => {
    const t = await api("tasks", { template: +template.value, scenario: scenario.value, budget: +budget.value });
    offset = 0;
    await render();
    await details(t.id);
  }, "primary"));
}
function form(previous) {
  open(previous ? "Neue Version" : "Neuer Auftrag");
  const kind = select("Auftragsart", {template:"Mock · Vorlage",mock:"Mock · Freitext",groq:"Groq · lokaler Test"});
  kind.value = previous?.provider ?? "template";
  kind.disabled = !!previous;
  function refresh() {
    panel.replaceChildren(kind.parentElement);
    if (kind.value === "template") return templateForm();
    const groq = kind.value === "groq";
    const source = config.catalog.find(p => p.provider === kind.value);
    panel.append(el("p",source.model+" · Nur Simulation. Externer Versand gesperrt."),
      el("small","Nur öffentliche oder synthetische Testtexte. Keine privaten Daten oder Schlüssel."));
    function field(name,tag,value) {
      const label = el("label",name), control = el(tag);
      control.value = value ?? "";
      label.append(control);
      panel.append(label);
      return control;
    }
    const title = field("Titel · bleibt lokal","input",previous?.title);
    const input = field("Auftrag und gewünschtes Ergebnis","textarea",previous?.input);
    const classification = select("Datenklasse",{synthetic:"Synthetisch",public:"Öffentlich"});
    const output = select("Maximale Ausgabe in Token",{256:"256",512:"512"});
    const scenario = select("Testverlauf",config.scenarios);
    if (previous) {
      classification.value = previous.classification;
      output.value = previous.output;
      scenario.value = previous.scenario;
    }
    const counter = el("small");
    const save = button(previous ? "Version speichern" : "Auftrag erstellen", async () => {
      const body = {title:title.value,input:input.value,classification:classification.value,
        provider:source.provider,output:+output.value,scenario:scenario.value};
      if (previous) body.digest = previous.digest;
      const task = await api(previous ? "tasks/"+previous.id+"/revise" : "tasks",body);
      offset = 0;
      await render();
      await details(task.id);
    },"primary");
    function validate() {
      const size = new TextEncoder().encode(input.value.trim()).length;
      const length = [...title.value.trim()].length;
      counter.textContent = length+"/80 Zeichen im Titel · "+size+"/2.000 Byte · "+
        (size+256+Number(output.value))+" Token reserviert pro Start";
      save.disabled = !size || size>2000 || !length || length>80;
    }
    title.oninput = input.oninput = output.onchange = validate;
    validate();
    panel.append(counter,el("p",groq ? "Simulierte Anbieterdaten · 0 €" : "Lokaler Mock · 0 €"),save);
  }
  kind.onchange = refresh;
  refresh();
}
function unlockButton(q) {
  return button("Sperre prüfen", () => {
    open("Groq-Tests entsperren?");
    panel.append(el("p",q.blocked+" · "+stamp(q.updated),"limited"),
      el("p","Alle offenen Groq-Freigaben verfallen. Budgets, Reservierungen und Wartezeiten bleiben erhalten."),
      el("p","Es startet kein Auftrag. Die Entsperrung wird protokolliert."));
    const actions = el("div","","pair");
    actions.append(button("Abbrechen",()=>modal.close()),
      button("Geprüft und entsperren",async ()=>{
        await api("usage/unlock",{confirmed:true,blockedAt:q.updated,previous:q.lastUnlock?.seq ?? 0});
        modal.close();
        await render();
      },"primary"));
    panel.append(actions);
  });
}

async function details(id) {
  const path = "tasks/" + id;
  // Always refresh, including when opening from tasks or events. Never reuse stale budget data.
  const [t,usage] = await Promise.all([api(path),api("usage").catch(()=>null)]);
  open(t.title);
  panel.append(
    el("b", labels[t.status], t.status),
    el("p", id.slice(0, 8) + " · " + t.model + " · " + (config?.scenarios[t.scenario] ?? t.scenario)),
    el("pre", t.input),
    el("p", t.budget + " Token je Versuch · " + t.count + " / 2 Versuche")
  );
  panel.append(el("small","Version "+t.version+" · "+(t.classification === "public" ? "Öffentlich" : "Synthetisch")+
    " · "+(t.output ? "Ausgabe bis "+t.output+" Token · " : "")+"Simulation · 0 €"),
    el("p",t.mode === "fixture" ? "Groq-Test · Nur der angezeigte Text geht an die lokale Simulation." : "Lokale Verarbeitung ohne KI-Versand."));
  if (t.failure === "empty_response")
    panel.append(el("p","Die bestätigte Antwort enthielt keinen Text. Ein neuer Versuch benötigt eine neue Freigabe.","failed"));
  if (t.result) panel.append(el("h2", "Testergebnis"+(t.finish === "length" ? " · gekürzt" : "")), el("pre", t.result));
  for (const a of t.attempts) panel.append(el("small","Versuch "+a.n+" · "+attemptLabel(a.status)+
    " · "+(a.reserved ?? t.budget)+" reserviert · "+total(a)));
  if (t.count >= 2) panel.append(el("p","2/2 Versuche erreicht. Kein weiterer Start möglich.","limited"));
  const actions = el("div", "", "pair");
  function act(title, op, data, primary = true) {
    actions.append(button(title, async () => {
      await api(path + "/" + op, data);
      await render();
      await details(id);
    }, primary ? "primary" : ""));
  }
  const digest = t.digest;
  const pool = t.mode === "fixture" ? usage?.fixture : usage;
  if (pool) panel.append(el("small","Tagesbudget · "+pool.tokens+" / "+usage.limits.tokens+
    " Token belegt · Stand "+stamp(usage.at)));
  let blocked;
  if (!config || !pool) blocked = "Anbieter oder Nutzung unbekannt. Ansicht neu laden.";
  else if (pool.calls >= usage.limits.calls || pool.tokens+t.budget > usage.limits.tokens)
    blocked = "Tagesbudget reicht für diesen Start nicht aus.";
  else if (t.mode === "fixture") {
    const q = usage.quota;
    if (q.blocked) blocked = q.blocked;
    else if (q.nextStart > usage.at) blocked = "Pause bis "+stamp(q.nextStart)+". Danach Auftrag erneut öffnen.";
    else for (const [key,need] of [["tpm",t.budget],["rpd",1]]) {
      const rate = q.rate?.[key];
      if (!rate || (rate.resetAt && rate.resetAt <= usage.at)) continue;
      if (Math.min(rate.remaining ?? Infinity,rate.limit ?? Infinity) < need) {
        blocked = "Anbieterlimit erreicht"+(rate.resetAt ? " bis "+stamp(rate.resetAt) : "")+".";
        break;
      }
    }
  }
  if (config && t.template == null && t.count < 2 && ["pending","expired","limited","failed","approved"].includes(t.status))
    actions.append(button("Bearbeiten · Freigabe verwerfen",()=>form(t)));
  if (["pending", "expired", "limited", "failed"].includes(t.status) && t.count < 2) {
    panel.append(el("small", "Einmalige simulierte Freigabe für Versuch " + (t.count + 1) + " · 15 Minuten gültig"));
    if (blocked) panel.append(el("p",blocked,"limited"));
    else act("Freigeben", "approval", { digest, accept: true });
    act("Ablehnen", "approval", { digest, accept: false }, false);
  }
  if (t.status === "approved") {
    panel.append(el("small", "Freigegeben bis " + stamp(t.expires)));
    if (blocked) panel.append(el("p",blocked,"limited"));
    else act(t.mode === "fixture" ? "Groq-Test einmal starten" : "Mock starten", "run", { digest });
  }
  if (["unconfirmed", "dispatching"].includes(t.status)) panel.append(el("p", "Kein gesichertes Ergebnis. Der Versand bleibt gesperrt."));
  if (t.status === "review") {
    act("Annehmen", "review", { digest, accept: true });
    act("Verwerfen", "review", { digest, accept: false }, false);
  }
  if (t.result) {
    const link = el("a", "Markdown ↓");
    link.href = "/api/" + path + "/export";
    link.download = "";
    if (t.status === "review") link.textContent = "Markdown · Ungeprüft ↓";
    actions.append(link);
  }
  panel.append(actions, el("h2", "Verlauf"), rows(t.events, true));
}
$("#refresh").onclick = () => location.reload();
modal.oncancel = e => { if (modal.inert) e.preventDefault(); };
$("#close").onclick = () => modal.close();
nav.forEach((n) => n.setAttribute("aria-label", n.textContent));
nav.forEach((n, i) => n.onclick = () => guard(() => {
  page = i;
  offset = 0;
  nav.forEach((m) => m.classList.toggle("active", m === n));
  $("h1").textContent = n.textContent;
  return render();
}));
guard(async () => {
  if (!["localhost","127.0.0.1"].includes(location.hostname)) {
    ({csrf} = await api("session"));
    const session = $("#session");
    session.hidden = false;
    session.className = "pair";
    for (const [label, path] of [["Abmelden","logout"],["Alle Sitzungen beenden","logout-all"]]) {
      session.append(button(label, async () => {
        await api(path, {});
        location.replace("/login");
      }));
    }
    window.addEventListener("pageshow", e => { if (e.persisted) location.reload(); });
  }
  try {
    config = await api("providers");
    $("#new").onclick = () => form();
    $("#new").disabled = false;
  } catch (e) { configError = e.message; }
  nav[0].click();
});
