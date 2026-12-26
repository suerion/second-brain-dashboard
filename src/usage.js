import { check, day, limits } from "./policy.js";

// One owner/project and one SQLite object. Old usage rows remain mock reservations.
export function migrate(sql) {
  sql('CREATE TABLE IF NOT EXISTS schema_version(version INTEGER PRIMARY KEY)');
  const version = sql("SELECT max(version) v FROM schema_version")[0].v ?? 1;
  check(version <= 2, "Unbekannte Datenversion", 503);
  if (version === 2) {
    // The unpublished first candidate used incompatible five-column tables.
    check(sql("SELECT 1 FROM sqlite_master WHERE type='table' AND name='approval_session'").length,
      "Inkompatibler Teststand. Separaten lokalen Speicher verwenden.",503);
    return;
  }
  // v1 writes four positional values to approvals and attempts. Keep both layouts.
  sql("CREATE TABLE approval_session(digest TEXT PRIMARY KEY REFERENCES approvals(digest),session TEXT NOT NULL)");
  sql("CREATE TABLE attempt_usage(task TEXT,n INTEGER,version INTEGER,provider TEXT,model TEXT,mode TEXT,day TEXT,started INTEGER,finished INTEGER,reserved INTEGER,input INTEGER,output INTEGER,total INTEGER,quality TEXT,reasoning INTEGER,cached INTEGER,PRIMARY KEY(task,n))");
  sql("CREATE INDEX pending_grants ON approval_session(session)");
  sql("CREATE INDEX open_approvals ON approvals(task) WHERE used=0");
  sql("CREATE INDEX latest_usage ON attempt_usage(started DESC)");
  sql("CREATE INDEX pending_usage ON attempt_usage(mode) WHERE finished IS NULL");
  sql("CREATE INDEX period_usage ON attempt_usage(mode,day)");
  sql("CREATE INDEX active_attempts ON attempts(status)");
  sql("CREATE TABLE quota_state(pool TEXT PRIMARY KEY, updated INTEGER, next_start INTEGER, blocked TEXT, rate TEXT)");
  sql("INSERT INTO schema_version VALUES(2)");
}

// Infer only a missing expiry, never a new allowance. Reads cannot extend a window.
function withFallbacks(raw, updated) {
  if (!raw) return null;
  const rate = {...raw};
  for (const [key, duration] of [["tpm",60_000],["rpd",86_400_000]]) {
    const window = rate[key];
    if (!window || window.resetAt != null || (window.remaining == null && window.limit == null)) continue;
    if (Number.isSafeInteger(updated) && updated >= 0)
      rate[key] = {...window,resetAt:updated+duration,estimated:true};
  }
  return rate;
}

export function quota(sql) {
  const row = sql("SELECT * FROM quota_state WHERE pool='fixture'")[0];
  const lastUnlock = sql("SELECT * FROM quota_audit WHERE pool='fixture' ORDER BY seq DESC LIMIT 1")[0] ?? null;
  return {source:"fixture", lastUnlock, updated:row?.updated ?? null, nextStart:row?.next_start ?? 0,
    blocked:row?.blocked ?? null, rate:row?.rate ? withFallbacks(JSON.parse(row.rate),row.updated) : null};
}

// Caller rechecks owner/session/CSRF and retires outstanding fixture grants in this transaction.
export function unlockQuota(sql, actor, body, revoked, now) {
  const q = quota(sql);
  check(body.confirmed === true && q.blocked && q.updated === body.blockedAt &&
    (q.lastUnlock?.seq ?? 0) === body.previous, "Sperre geändert oder bereits aufgehoben");
  check(!sql("SELECT 1 FROM attempt_usage WHERE mode='fixture' AND finished IS NULL LIMIT 1").length,
    "Ein Versuch läuft bereits");
  // Only clear the manual hold. Keep the original timestamps, counters, rates and reservations.
  sql("UPDATE quota_state SET blocked=NULL WHERE pool='fixture'");
  sql("INSERT INTO quota_audit(pool,actor,project,time,blocked_at,reason,revoked) VALUES('fixture',?,?,?,?,?,?)",
    actor.user,actor.project,now,q.updated,q.blocked,revoked);
  return {ok:true,revoked};
}

function summary(sql, mode, period) {
  const range = [period, period+"~"];
  const [failures] = sql(
    "SELECT count(*) errors FROM attempt_usage u JOIN attempts a USING(task,n) WHERE u.mode=? AND u.day BETWEEN ? AND ? AND a.status IN ('failed','limited','unconfirmed')",
    mode,...range);
  if (mode === "mock") {
    const [old] = sql("SELECT coalesce(sum(calls),0) calls,coalesce(sum(tokens),0) tokens FROM usage WHERE day BETWEEN ? AND ?", ...range);
    return {...old, ...failures, unknown:old.calls, input:null, output:null, total:null};
  }
  const [values] = sql(
    "SELECT count(*) calls,coalesce(sum(reserved),0) reserved,sum(input) input,sum(output) output,"+
    "sum(total) total,count(*)-count(total) unknown,count(CASE WHEN quality='calculated' THEN 1 END) calculated,"+
    "coalesce(sum(max(reserved,coalesce(total,0))),0) tokens FROM attempt_usage WHERE mode=? AND day BETWEEN ? AND ?",
    mode,...range);
  return {...values, ...failures, quality:values.calculated ? "calculated" : "reported"};
}

// Keep the reservation hot path independent of history and monthly reporting.
export function budget(sql, mode, now) {
  if (mode === "mock") return sql("SELECT calls,tokens FROM usage WHERE day=?",day(now))[0] ?? {calls:0,tokens:0};
  return sql("SELECT count(*) calls,coalesce(sum(max(reserved,coalesce(total,0))),0) tokens "+
    "FROM attempt_usage WHERE mode=? AND day=?",mode,day(now))[0];
}

export function report(sql, now) {
  const today = day(now), month = today.slice(0,7);
  const local = summary(sql,"mock",today);
  return {...local, limits, at:now, day:today, month,
    mockMonth:summary(sql,"mock",month), fixture:summary(sql,"fixture",today),
    fixtureMonth:summary(sql,"fixture",month), quota:quota(sql), live:false};
}

export function reserveUsage(sql, t, now) {
  const mode = t.mode ?? "mock";
  if (mode === "fixture") {
    const q = quota(sql);
    check(!q.blocked, "Versand zur Prüfung gesperrt", 409);
    check(now >= q.nextStart, "Testkontingent pausiert", 429);
    check(!sql("SELECT 1 FROM attempt_usage WHERE mode='fixture' AND finished IS NULL LIMIT 1").length,
      "Ein Versuch läuft bereits");
    for (const [window, need] of [["tpm",t.budget],["rpd",1]]) {
      const rate = q.rate?.[window];
      if (!rate || (rate.resetAt && now >= rate.resetAt)) continue;
      check((rate.remaining ?? Infinity) >= need && (rate.limit ?? Infinity) >= need,
        "Anbieterlimit erreicht",429);
    }
    sql("INSERT INTO quota_state(pool,updated,next_start) VALUES('fixture',?,?) ON CONFLICT(pool) DO UPDATE SET next_start=excluded.next_start",now,now+60000);
  } else {
    sql("INSERT INTO usage VALUES(?,1,?) ON CONFLICT(day) DO UPDATE SET calls=calls+1,tokens=tokens+excluded.tokens",day(now),t.budget);
  }
  sql("INSERT INTO attempt_usage(task,n,version,provider,model,mode,day,started,reserved,quality) VALUES(?,?,?,?,?,?,?,?,?,?)",
    t.id,t.count,t.version,t.provider,t.model,mode,day(now),now,t.budget,"unknown");
}

export function finishUsage(sql, t, outcome, now) {
  const u = outcome.usage;
  sql("UPDATE attempt_usage SET finished=?,input=?,output=?,total=?,quality=?,reasoning=?,cached=? WHERE task=? AND n=? AND finished IS NULL",
    now,u?.input ?? null,u?.output ?? null,u?.total ?? null,u?.quality ?? "unknown",
    u?.reasoning ?? null,u?.cached ?? null,t.id,t.count);
  if (t.mode !== "fixture") return;
  const rate = withFallbacks(outcome.rate,now);
  // A healthy daily counter must not turn a short token pause into a 24-hour wait.
  const pause = (window, need) => {
    if (!window?.resetAt) return 0;
    const available = Math.min(window.remaining ?? Infinity,window.limit ?? Infinity);
    return available < need || (window.remaining == null && !window.estimated) ? window.resetAt : 0;
  };
  const until = Math.max(rate?.retryAt ?? 0,pause(rate?.rpd,1),pause(rate?.tpm,t.budget));
  let reason = null;
  if (outcome.blocked) reason = "Anbieterzugang prüfen";
  if (outcome.status === "limited" && !until) reason = "Wartezeit unbekannt";
  if ((outcome.status === "review" || outcome.failure === "empty_response") && !u) reason = "Nutzungsnachweis fehlt";
  if (u && (u.total > t.budget || u.output > t.output || u.input > t.budget-t.output))
    reason = "Verbrauch über Reservierung";
  sql("UPDATE quota_state SET updated=?,blocked=?,rate=?,next_start=max(next_start,?) WHERE pool='fixture'",
    now,reason,JSON.stringify(rate ?? null),outcome.status === "limited" ? until : 0);
}

export function history(sql, id) {
  return sql("SELECT a.n,a.status,u.version,u.mode,u.provider,u.model,u.started,u.finished,u.reserved,u.input,u.output,u.total,u.quality,u.reasoning,u.cached FROM attempts a LEFT JOIN attempt_usage u ON u.task=a.task AND u.n=a.n WHERE a.task=? ORDER BY a.n",id);
}
