import { create, digest, execute } from "./agent.js";
import { check, authorize, reserve, day, limits } from "./policy.js";
export class Ledger {
  constructor(storage) {
    this.storage = storage;
    this.sql = (query, ...args) => storage.sql.exec(query, ...args).toArray();
    this.sql(`
      CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, project TEXT);
      INSERT OR IGNORE INTO users VALUES('demo-01','sandbox');
      CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY, data TEXT);
      CREATE TABLE IF NOT EXISTS approvals(task TEXT,digest TEXT PRIMARY KEY,expires INTEGER,used INTEGER);
      CREATE TABLE IF NOT EXISTS attempts(task TEXT,n INTEGER,digest TEXT UNIQUE,status TEXT,PRIMARY KEY(task,n));
      CREATE TABLE IF NOT EXISTS usage(day TEXT PRIMARY KEY,calls INTEGER,tokens INTEGER);
      CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY,task TEXT,title TEXT,status TEXT,time INTEGER);
      CREATE INDEX IF NOT EXISTS history ON events(task,seq);
    `);
    // A previous instance stopped between reservation and completion.
    storage.transactionSync(() => {
      for (const row of this.sql("SELECT task,n FROM attempts WHERE status='dispatching'")) {
        this.sql("UPDATE attempts SET status='unconfirmed' WHERE task=? AND n=?", row.task, row.n);
        this.save({ ...this.get(row.task), status: "unconfirmed" });
      }
    });
  }
  usage(now) {
    return { ...this.sql("SELECT calls,tokens FROM usage WHERE day=?", day(now))[0] || { calls: 0, tokens: 0 }, limits };
  }
  save(t) {
    this.sql("INSERT INTO tasks VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data", t.id, JSON.stringify(t));
    this.sql("INSERT INTO events(task,title,status,time) VALUES(?,?,?,?)", t.id, t.title, t.status, Date.now());
  }
  read(row) {
    check(row, "Auftrag unbekannt", 404);
    const t = JSON.parse(row.data);
    if (t.status === "approved" && t.expires <= Date.now()) {
      t.status = "expired";
      t.version++;
      this.save(t);
    }
    return t;
  }
  get(id) {
    return this.read(this.sql("SELECT data FROM tasks WHERE id=?", id)[0]);
  }
  async handle(action, id, body, offset) {
    const sql = this.sql;
    if (action === "usage") return this.usage(Date.now());
    if (action === "events") return sql("SELECT * FROM events ORDER BY seq DESC LIMIT 25 OFFSET ?", offset);
    if (action === "tasks") return sql("SELECT data FROM tasks ORDER BY rowid DESC LIMIT 25 OFFSET ?", offset).map((r) => this.read(r));
    if (action === "overview") return sql(`SELECT CASE
      WHEN json_extract(data,'$.status')='approved' AND json_extract(data,'$.expires')<=? THEN 'expired'
      ELSE json_extract(data,'$.status') END status,count(*) n FROM tasks GROUP BY status`, Date.now());
    if (action === "create") {
      const task2 = create(body);
      this.storage.transactionSync(() => this.save(task2));
      return task2;
    }
    const snapshot = this.get(id);
    const hash = await digest(snapshot);
    if (action === "details" || action === "export") return {
      ...snapshot,
      digest: hash,
      events: sql("SELECT * FROM events WHERE task=? ORDER BY seq", id)
    };
    // No await inside the reservation. Recheck persisted input after async hashing.
    const task = this.storage.transactionSync(() => {
      const now = Date.now();
      const t = this.get(id);
      check(JSON.stringify(t) === JSON.stringify(snapshot), "Auftrag wurde geändert");
      authorize(t, action);
      if (action !== "review") check(hash === body.digest, "Auftrag stimmt nicht überein");
      if (action === "approval") {
        t.status = body.accept ? "approved" : "rejected";
        if (body.accept) {
          t.expires = now + limits.ttl;
          sql("INSERT INTO approvals VALUES(?,?,?,0)", id, hash, t.expires);
        }
      } else if (action === "review") {
        t.status = body.accept ? "accepted" : "declined";
      } else {
        const grant = sql("SELECT * FROM approvals WHERE task=? AND digest=?", id, hash)[0];
        reserve(t, grant, hash, this.usage(now), now);
        sql("UPDATE approvals SET used=1 WHERE digest=?", hash);
        sql("INSERT INTO usage VALUES(?,1,?) ON CONFLICT(day) DO UPDATE SET calls=calls+1,tokens=tokens+excluded.tokens", day(now), t.budget);
        t.status = "dispatching";
        sql("INSERT INTO attempts VALUES(?,?,?,?)", id, ++t.count, hash, t.status);
      }
      this.save(t);
      return t;
    });
    if (action === "run") {
      await this.storage.sync();
      const outcome = execute(task);
      this.storage.transactionSync(() => {
        Object.assign(task, outcome);
        sql("UPDATE attempts SET status=? WHERE task=? AND n=?", task.status, id, task.count);
        this.save(task);
      });
    }
    return task;
  }
}
