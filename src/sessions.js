import { identity } from "./policy.js";

const idle = 30 * 60_000;
export const lifetime = 8 * 60 * 60_000;
const flowTTL = 5 * 60_000;

// One dedicated preview object serializes the owner's sign-ins and revocations.
export class Sessions {
  constructor(storage, revokeApprovals) {
    this.revokeApprovals = revokeApprovals;
    this.tx = fn => storage.transactionSync(fn);
    this.sql = (q, ...args) => storage.sql.exec(q, ...args).toArray();
    this.sql(`
      CREATE TABLE IF NOT EXISTS login_flow(
        browser TEXT PRIMARY KEY, phase TEXT, proof TEXT, expires INTEGER);
      CREATE TABLE IF NOT EXISTS login_session(
        digest TEXT PRIMARY KEY, user_id TEXT, subject TEXT, touched INTEGER, expires INTEGER);
      CREATE TABLE IF NOT EXISTS login_control(
        id INTEGER PRIMARY KEY, epoch INTEGER, minute INTEGER, starts INTEGER);
      INSERT OR IGNORE INTO login_control VALUES(1,0,0,0);
    `);
  }
  cleanup(now) {
    this.sql("DELETE FROM login_flow WHERE expires<=?", now);
    for (const {digest} of this.sql("DELETE FROM login_session WHERE expires<=? OR touched<=? RETURNING digest",now,now-idle))
      this.revokeApprovals(digest);
  }
  issue(browser, phase, proof) {
    return this.tx(() => {
      const now = Date.now();
      this.cleanup(now);
      const minute = Math.floor(now/60000);
      const state = this.sql("SELECT * FROM login_control")[0];
      const starts = state.minute === minute ? state.starts + 1 : 1;
      if (starts > 30 || this.sql("SELECT count(*) n FROM login_flow")[0].n >= 60) return false;
      this.sql("UPDATE login_control SET starts=?,minute=?", starts, minute);
      this.sql("INSERT INTO login_flow VALUES(?,?,?,?)", browser, phase, proof, now+flowTTL);
      return true;
    });
  }
  consume(browser, phase, proof) {
    return this.tx(() => {
      const [flow] = this.sql("SELECT * FROM login_flow WHERE browser=?", browser);
      if (!flow || flow.phase !== phase || flow.expires <= Date.now() || flow.proof !== proof) return null;
      this.sql("DELETE FROM login_flow WHERE browser=?", browser);
      return { epoch: this.sql("SELECT epoch FROM login_control")[0].epoch, expires: flow.expires };
    });
  }
  open(flow, digest, subject, previous) {
    return this.tx(() => {
      const now = Date.now();
      if (flow.epoch !== this.sql("SELECT epoch FROM login_control")[0].epoch || now >= flow.expires) return false;
      this.cleanup(now);
      if (previous) this.revokeApprovals(previous);
      this.sql("DELETE FROM login_session WHERE digest=?", previous);
      this.sql("INSERT INTO login_session VALUES(?,?,?,?,?)", digest, identity.user, subject, now, now+lifetime);
      return true;
    });
  }
  check(digest, subject) {
    const now = Date.now();
    const [row] = this.sql("SELECT * FROM login_session WHERE digest=?", digest);
    if (!row || row.subject !== subject || row.user_id !== identity.user ||
        row.expires <= now || row.touched <= now-idle) return false;
    if (row.touched < now) this.sql("UPDATE login_session SET touched=? WHERE digest=?", now, digest);
    return true;
  }
  revoke(digest, all) {
    this.tx(() => {
      this.revokeApprovals(all ? null : digest);
      if (!all) return this.sql("DELETE FROM login_session WHERE digest=?", digest);
      this.sql("UPDATE login_control SET epoch=epoch+1");
      this.sql("DELETE FROM login_session");
      this.sql("DELETE FROM login_flow");
    });
  }
}
