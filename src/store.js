import { create, digest, execute } from "./agent.js";
import { adapter } from "./adapters/registry.js";
import { check, authorize, reserve, limits, loopback, verify } from "./policy.js";
import { migrate, budget, report, reserveUsage, finishUsage, history, quota, unlockQuota } from "./usage.js";

const scope = "json_extract(data,'$.user')=? AND json_extract(data,'$.project')=?";

const openGrant = "SELECT a.*,s.session FROM approvals a JOIN approval_session s USING(digest) WHERE a.used=0";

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
    storage.transactionSync(() => {
      migrate(this.sql);
      this.sql("CREATE TABLE IF NOT EXISTS quota_audit(seq INTEGER PRIMARY KEY, pool TEXT NOT NULL, "+
        "actor TEXT NOT NULL, project TEXT NOT NULL, time INTEGER NOT NULL, blocked_at INTEGER NOT NULL, "+
        "reason TEXT NOT NULL, revoked INTEGER NOT NULL)");
      this.recover(true);
    });
  }
  retireGrants(id) {
    this.sql("DELETE FROM approval_session WHERE digest IN (SELECT digest FROM approvals WHERE task=? AND used=0)",id);
    this.sql("UPDATE approvals SET used=1 WHERE task=? AND used=0",id);
  }
  // Inside the same transaction as logout, session replacement or expiry.
  revoke(session) {
    for (const {task} of this.sql(openGrant+" AND (s.session=? OR ? IS NULL)",session,session)) {
      const t = this.get(task);
      this.retireGrants(task);
      if (t.status === "approved") {
        t.status = "expired";
        t.version++;
        this.save(t);
      }
    }
  }
  unlock(actor, body) {
    return this.storage.transactionSync(() => {
      verify(actor);
      check(actor.owner === true, "Eigentümersitzung erforderlich", 401);
      check(actor.csrfVerified === true, "CSRF-Prüfung erforderlich", 403);
      const grants = this.sql("SELECT DISTINCT task FROM approvals JOIN tasks ON tasks.id=approvals.task "+
        "WHERE used=0 AND json_extract(data,'$.mode')='fixture' AND "+scope,actor.user,actor.project);
      const result = unlockQuota(this.sql,actor,body,grants.length,Date.now());
      for (const {task} of grants) {
        this.retireGrants(task);
        // read() expires unbound grants and advances the revision.
        this.get(task);
      }
      return result;
    });
  }
  recover(restart = false) {
    if (restart) {
      // v1 can mark interrupted attempts unconfirmed without closing their v2 journal rows.
      this.sql("UPDATE attempt_usage SET finished=? WHERE finished IS NULL AND EXISTS ("+
        "SELECT 1 FROM attempts a WHERE a.task=attempt_usage.task AND a.n=attempt_usage.n AND a.status='unconfirmed')",
        Date.now());
    }
    const cutoff = restart ? Number.MAX_SAFE_INTEGER : Date.now()-60000;
    // A v1 attempt has no attempt_usage row and must also fail closed.
    for (const {task,n} of this.sql(
      "SELECT a.task,a.n FROM attempts a LEFT JOIN attempt_usage u USING(task,n) "+
      "WHERE a.status='dispatching' AND (u.started IS NULL OR u.started<=?)",cutoff)) {
      this.complete(task,n,{status:"unconfirmed"});
    }
  }
  complete(id,n,outcome) {
    const t = this.get(id);
    check(t.count === n && t.status === "dispatching","Versuch bereits abgeschlossen");
    t.status = outcome.status;
    if (outcome.failure) t.failure = outcome.failure;
    if (outcome.result) {
      t.result = outcome.result;
      t.finish = outcome.finish ?? "stop";
    }
    finishUsage(this.sql,t,outcome,Date.now());
    this.sql("UPDATE attempts SET status=? WHERE task=? AND n=?",t.status,id,n);
    this.save(t);
    return t;
  }
  usage(now) {
    return report(this.sql,now);
  }
  save(t) {
    this.sql("INSERT INTO tasks VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data", t.id, JSON.stringify(t));
    this.sql("INSERT INTO events(task,title,status,time) VALUES(?,?,?,?)", t.id,
      t.template == null ? "Freitext · "+t.id.slice(0,8) : t.title,t.status,Date.now());
  }
  read(row) {
    check(row, "Auftrag unbekannt", 404);
    const t = JSON.parse(row.data);
    if (t.status !== "approved") t.mode ??= "mock";
    if (t.status === "approved" && (t.expires <= Date.now() || !t.mode ||
        !this.sql(openGrant+" AND a.task=?",t.id).length)) {
      // v1 approvals have no session binding. Keep their history but never use them.
      this.retireGrants(t.id);
      t.status = "expired";
      t.version++;
      t.mode ??= "mock";
      this.save(t);
    }
    return t;
  }
  get(id) {
    return this.read(this.sql("SELECT data FROM tasks WHERE id=?", id)[0]);
  }
  async handle(action, id, body, offset=0, actor=loopback) {
    const sql = this.sql;
    verify(actor);
    if (action === "unlock") return this.unlock(actor,body);
    this.storage.transactionSync(() => this.recover());
    const owner = [actor.user, actor.project];
    if (action === "usage") {
      const attempts = sql("SELECT u.*,a.status FROM attempt_usage u JOIN attempts a USING(task,n) "+
        "JOIN tasks ON tasks.id=u.task WHERE "+scope+" ORDER BY u.started DESC,u.rowid DESC LIMIT 25 OFFSET ?",...owner,offset);
      return {...this.usage(Date.now()),attempts,canUnlock:actor.owner === true};
    }
    if (action === "events") return sql("SELECT events.* FROM events JOIN tasks ON tasks.id=events.task WHERE "+
      scope+" ORDER BY seq DESC LIMIT 25 OFFSET ?",...owner,offset);
    if (action === "tasks") return sql("SELECT data FROM tasks WHERE "+scope+" ORDER BY rowid DESC LIMIT 25 OFFSET ?",...owner,offset)
      .map(row => {
        const t = this.read(row);
        verify(actor,t);
        return {id:t.id,title:t.title,model:t.model,status:t.status};
      });
    if (action === "overview") return sql(`SELECT CASE
      WHEN json_extract(data,'$.status')='approved' AND
        (json_extract(data,'$.expires')<=? OR json_extract(data,'$.mode') IS NULL OR
        NOT EXISTS (${openGrant} AND a.task=tasks.id)) THEN 'expired'
      ELSE json_extract(data,'$.status') END status,count(*) n FROM tasks WHERE ${scope} GROUP BY status`,Date.now(),...owner);
    if (action === "create") {
      const task = create(body, actor);
      this.storage.transactionSync(() => this.save(task));
      return task;
    }
    const snapshot = this.get(id);
    verify(actor,snapshot);
    const hash = await digest(snapshot);
    const task = this.storage.transactionSync(() => {
      const now = Date.now();
      const t = this.get(id);
      verify(actor,t);
      check(JSON.stringify(t) === JSON.stringify(snapshot),"Auftrag wurde geändert");
      if (action === "details" || action === "export") return {
        ...t, digest:hash, attempts:history(sql,id),
        events:sql("SELECT * FROM events WHERE task=? ORDER BY seq",id)
      };
      authorize(t,action);
      check(hash === body.digest,"Auftrag stimmt nicht überein");
      if (action === "revise") {
        check(t.template == null && t.provider === body.provider,"Neue Aufgabe erforderlich");
        this.retireGrants(id);
        const next = {...create(body,actor),id,version:t.version+1,count:t.count};
        this.save(next);
        return next;
      }
      if (action === "approval") {
        t.status = body.accept ? "approved" : "rejected";
        if (body.accept) {
          if (t.mode === "fixture") check(!quota(sql).blocked,"Anbietersperre prüfen");
          t.mode ??= "mock";
          t.expires = now + limits.ttl;
          sql("INSERT INTO approvals(task,digest,expires,used) VALUES(?,?,?,0)",id,hash,t.expires);
          sql("INSERT INTO approval_session(digest,session) VALUES(?,?)",hash,actor.session);
        }
      } else if (action === "review") {
        t.status = body.accept ? "accepted" : "declined";
      } else {
        const grant = sql(openGrant+" AND a.task=? AND a.digest=?",id,hash)[0];
        check(grant?.session === actor.session,"Freigabe gehört zu anderer Sitzung",403);
        const pool = adapter(t).mode;
        reserve(t,grant,hash,budget(sql,pool,now),now);
        this.retireGrants(id);
        delete t.failure;
        t.status = "dispatching";
        sql("INSERT INTO attempts(task,n,digest,status) VALUES(?,?,?,?)",id,++t.count,hash,t.status);
        reserveUsage(sql,t,now);
      }
      this.save(t);
      return t;
    });
    if (action !== "run") return task;
    await this.storage.sync();
    // Revocation or recovery during sync cannot start a late dispatch.
    const current = this.get(id);
    check(current.status === "dispatching" && current.count === task.count);
    if (!actor.valid()) {
      this.storage.transactionSync(() => this.complete(id,task.count,{status:"failed"}));
      check(false,"Sitzung ungültig",401);
    }
    // Never hold the SQL transaction open across the adapter boundary.
    const outcome = await execute(task);
    const result = this.storage.transactionSync(() => this.complete(id,task.count,outcome));
    verify(actor);
    return result;
  }
}
