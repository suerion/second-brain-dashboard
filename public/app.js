const $ = (s) => document.querySelector(s);
const content = $("#content"), modal = $("dialog"), panel = $("#body");
const labels = { pending: "Freigabe offen", approved: "Freigegeben", expired: "Abgelaufen", rejected: "Abgelehnt", dispatching: "Versand gestartet", review: "Prüfung offen", accepted: "Angenommen", declined: "Verworfen", failed: "Fehler", limited: "Rate-Limit", unconfirmed: "Versand ungeklärt" };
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
    try {
      await guard(fn);
    } finally {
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
  }
}
let csrf;
async function api(path, data) {
  const r = await fetch("/api/" + path, data ? { method: "POST", headers: { "Content-Type": "application/json", ...(csrf ? {"X-CSRF-Token": csrf} : {}) }, body: JSON.stringify(data) } : {});
  if (r.status === 401) location.replace("/login");
  if (r.status === 403 || r.status === 401 || r.status === 503) throw Error("Zugriff gesperrt. Bitte Seite neu laden.");
  const value = await r.json();
  if (!r.ok) throw Error(value.error);
  return value;
}
let page = 0, offset = 0, config;
const nav = [...document.querySelectorAll("nav button")];
const stamp = (time) => new Date(time).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" });
function rows(items, events = false) {
  const list = el("div");
  if (!items.length) list.append(el("p", events ? "Noch keine Ereignisse." : "Erstelle deinen ersten synthetischen Auftrag mit „Neuer Auftrag“."));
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
    const [stats, u, tasks, events] = await Promise.all(["overview", "usage", "tasks", "events"].map((p) => api(p)));
    const count = (...states) => stats.reduce((n, r) => n + (!states.length || states.includes(r.status) ? r.n : 0), 0);
    const grid = el("div", "", "grid");
    for (const [title, n] of [["Aufträge", count()], ["Freigabe offen", count("pending", "expired")], ["Prüfung offen", count("review")]]) {
      const metric = el("article");
      metric.append(el("small", title), el("em", n));
      grid.append(metric);
    }
    const usage = card("Simulierte Nutzung");
    for (const [key, title] of [["calls", "Versuche"], ["tokens", "Token reserviert"]]) {
      const bar = el("progress");
      bar.max = u.limits[key];
      bar.value = u[key];
      bar.setAttribute("aria-label", title);
      usage.append(el("small", title + " · " + u[key] + " / " + bar.max), bar);
    }
    usage.append(el("small", "Pro UTC-Tag · 0,00 €"));
    const provider = card("KI-Anbieter");
    provider.append(el("b", "● Lokal · " + config.model), el("p", "Simulation ohne externe Verbindung"));
    if (view === 3) root.append(usage, provider);
    else {
      const layout = el("div", "", "layout"), left = el("div"), right = el("div");
      const recent = card("Aktuelle Aufträge"), history = card("Letzte Ereignisse");
      recent.append(rows(tasks.slice(0, 5)));
      history.append(rows(events.slice(0, 3), true));
      left.append(recent, history);
      right.append(usage, provider);
      layout.append(left, right);
      root.append(grid, layout);
    }
  } else {
    const items = await api((view === 1 ? "tasks" : "events") + "?offset=" + start);
    const list = card("Ab Eintrag " + (start + 1));
    list.append(rows(items, view === 2));
    if (start) list.append(button("Zurück", () => {
      offset -= 25;
      return render();
    }));
    if (items.length === 25) list.append(button("Weiter", () => {
      offset += 25;
      return render();
    }));
    root.append(list);
  }
  if (page === view && offset === start) content.replaceChildren(root);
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
function form() {
  open("Neuer Auftrag");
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
async function details(id) {
  const path = "tasks/" + id, t = await api(path);
  open(t.title);
  panel.append(
    el("b", labels[t.status], t.status),
    el("p", id.slice(0, 8) + " · " + t.model + " · " + config.scenarios[t.scenario]),
    el("pre", t.input),
    el("p", t.budget + " Token je Versuch · " + t.count + " / 2 Versuche")
  );
  if (t.result) panel.append(el("h2", "Mock-Ergebnis"), el("pre", t.result));
  const actions = el("div", "", "pair");
  function act(title, op, data, primary = true) {
    actions.append(button(title, async () => {
      await api(path + "/" + op, data);
      await render();
      await details(id);
    }, primary ? "primary" : ""));
  }
  const digest = t.digest;
  if (["pending", "expired", "limited", "failed"].includes(t.status) && t.count < 2) {
    panel.append(el("small", "Einmalige simulierte Freigabe für Versuch " + (t.count + 1) + " · 15 Minuten gültig"));
    act("Freigeben", "approval", { digest, accept: true });
    act("Ablehnen", "approval", { digest, accept: false }, false);
  }
  if (t.status === "approved") {
    panel.append(el("small", "Freigegeben bis " + stamp(t.expires)));
    act("Mock starten", "run", { digest });
  }
  if (["unconfirmed", "dispatching"].includes(t.status)) panel.append(el("p", "Kein gesichertes Ergebnis. Der Versand bleibt gesperrt."));
  if (t.status === "review") {
    act("Annehmen", "review", { accept: true });
    act("Verwerfen", "review", { accept: false }, false);
  }
  if (t.result) {
    const link = el("a", "Markdown ↓");
    link.href = "/api/" + path + "/export";
    link.download = id + ".md";
    actions.append(link);
  }
  panel.append(actions, el("h2", "Verlauf"), rows(t.events, true));
}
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
  config = await api("providers");
  $("#new").onclick = form;
  nav[0].click();
});
