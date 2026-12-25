import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { mkdtempSync, mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { Ledger } from "../src/store.js";
const input = { template: 0, budget: 500, scenario: "success" };
test("T26 forced SQL rollback after reservation", async () => {
  const db = new DatabaseSync(":memory:");
  const ledger = new Ledger({
    sql: { exec(q, ...args) {
      return { toArray() {
        if (q.includes("CREATE TABLE")) {
          db.exec(q);
          return [];
        }
        return db.prepare(q).all(...args);
      } };
    } },
    transactionSync(fn) {
      db.exec("BEGIN");
      try {
        const r = fn();
        db.exec("COMMIT");
        return r;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    }
  });
  const { id } = await ledger.handle("create", null, input);
  const { digest } = await ledger.handle("details", id);
  await ledger.handle("approval", id, { digest, accept: true });
  db.exec("CREATE TRIGGER stop BEFORE INSERT ON attempts BEGIN SELECT RAISE(ABORT,'fixture'); END");
  await assert.rejects(ledger.handle("run", id, { digest }), /fixture/);
  assert.equal(ledger.usage(Date.now()).calls, 0);
  assert.equal(db.prepare("SELECT used FROM approvals").get().used, 0);
  assert.equal(ledger.get(id).status, "approved");
  db.close();
});
test("T06–T07 T11–T18 T23–T25 local Wrangler with restart", { timeout: 9e4 }, async (t) => {
  mkdirSync(".wrangler", { recursive: true });
  const dir = mkdtempSync(".wrangler/test-");
  const port = 18e3 + Math.floor(Math.random() * 9e3);
  const origin = "http://127.0.0.1:" + port;
  const send = (path2, body) => fetch(origin + "/api/" + path2, body ? {
    method: "POST",
    headers: { origin, "Content-Type": "application/json" },
    body: JSON.stringify(body)
  } : {});
  async function call(path2, body) {
    const r = await send(path2, body);
    const value = await r.json();
    assert.equal(r.status, 200, path2 + JSON.stringify(value));
    return value;
  }
  let child;
  async function stop() {
    if (child?.exitCode === null && !child.signalCode) {
      const ended = once(child, "exit");
      process.kill(-child.pid, "SIGTERM");
      await ended;
    }
  }
  t.after(stop);
  async function start() {
    child = spawn("node_modules/.bin/wrangler", ["dev", "--config", "wrangler.local.jsonc", "--local", "--ip", "127.0.0.1", "--port", String(port), "--inspector-port", "0", "--persist-to", dir, "--no-show-interactive-dev-session"], {
      detached: true,
      stdio: "ignore",
      env: { ...process.env, WRANGLER_SEND_METRICS: "false" }
    });
    for (let i = 0; i < 150; i++) {
      if (child.exitCode !== null) throw Error("Wrangler exited " + child.exitCode);
      if (await send("tasks").then((r) => r.ok, () => false)) return;
      await delay(150);
    }
    throw Error("Wrangler timeout");
  }
  await start();
  const path = "tasks/" + (await call("tasks", input)).id;
  const { digest } = await call(path);
  assert.equal((await send(path + "/run", { digest })).status, 409);
  assert.equal((await send(path + "/review", { accept: true })).status, 409);
  assert.equal((await send(path + "/approval", { digest: "0".repeat(64), accept: true })).status, 409);
  for (const [op, data] of [["approval", { digest, accept: true }], ["run", { digest }]]) {
    const responses = await Promise.all(Array.from({ length: 8 }, () => send(path + "/" + op, data)));
    assert.equal(responses.filter((r) => r.status === 200).length, 1);
    assert.equal(responses.filter((r) => r.status === 409).length, 7);
  }
  assert.equal((await call("usage")).calls, 1);
  await call(path + "/review", { accept: true });
  const before = await call(path);
  assert.deepEqual(before.events.map((e) => e.status), ["pending", "approved", "dispatching", "review", "accepted"]);
  await stop();
  await start();
  assert.deepEqual(await call(path), before);
  assert.equal((await call("usage")).tokens, 500);
  assert.equal((await send(path + "/run", { digest })).status, 409);
  for (const scenario of ["failed", "limited", "unconfirmed"]) {
    const p = "tasks/" + (await call("tasks", { ...input, scenario })).id;
    const { digest: digest2 } = await call(p);
    await call(p + "/approval", { accept: true, digest: digest2 });
    assert.equal((await call(p + "/run", { digest: digest2 })).status, scenario);
    assert.equal((await send(p + "/run", { digest: digest2 })).status, 409);
    const next = await call(p);
    assert.equal(next.count, 1);
    if (scenario === "unconfirmed") assert.equal((await send(p + "/approval", { accept: true, digest: next.digest })).status, 409);
    else {
      await call(p + "/approval", { accept: true, digest: next.digest });
      await call(p + "/run", { digest: next.digest });
      assert.equal((await call(p)).count, 2);
    }
  }
  assert.equal((await call("usage")).calls, 6);
  const rejected = "tasks/" + (await call("tasks", input)).id;
  const deny = { digest: (await call(rejected)).digest, accept: false };
  await call(rejected + "/approval", deny);
  assert.equal((await send(rejected + "/run", { digest: deny.digest })).status, 409);
  // Two independent jobs compete for the last 1,000 tokens.
  async function prepare(budget) {
    const p = "tasks/" + (await call("tasks", { ...input, budget })).id;
    const { digest: digest2 } = await call(p);
    await call(p + "/approval", { digest: digest2, accept: true });
    return { p, digest: digest2 };
  }
  for (let i = 0; i < 8; i++) {
    const job = await prepare(2e3);
    await call(job.p + "/run", { digest: job.digest });
  }
  const jobs = await Promise.all([prepare(1e3), prepare(1e3)]);
  await stop();
  await start();
  const race = await Promise.all(jobs.map((j) => send(j.p + "/run", { digest: j.digest })));
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 429]);
  const blocked = await call(jobs[race.findIndex((r) => r.status === 429)].p);
  assert.equal(blocked.status, "approved");
  assert.equal(blocked.count, 0);
  assert.equal((await call("usage")).tokens, 2e4);
  assert.equal((await call("usage")).calls, 15);
});
test("Interrupted dispatch becomes unconfirmed on initialization", async () => {
  const db = new DatabaseSync(":memory:");
  const storage = {
    sql: { exec(q, ...args) {
      return { toArray() {
        if (q.includes("CREATE TABLE")) {
          db.exec(q);
          return [];
        }
        return db.prepare(q).all(...args);
      } };
    } },
    transactionSync: (fn) => fn(),
    sync: async () => {
      throw Error("interrupted");
    }
  };
  const l = new Ledger(storage);
  const { id } = await l.handle("create", null, input);
  const { digest } = await l.handle("details", id);
  await l.handle("approval", id, { digest, accept: true });
  await assert.rejects(l.handle("run", id, { digest }), /interrupted/);
  const recovered = new Ledger(storage);
  assert.equal(recovered.get(id).status, "unconfirmed");
  assert.equal(recovered.usage(Date.now()).calls, 1);
  await assert.rejects(recovered.handle("run", id, { digest }));
  db.close();
});
