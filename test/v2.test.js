import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { Ledger } from "../src/store.js";
import { create, digest, execute } from "../src/agent.js";
import { groq, model, origin } from "../src/adapters/groq.js";
import { adapter } from "../src/adapters/registry.js";
import { api } from "../src/api.js";
import { filename, markdown } from "../src/export.js";
import { schemas } from "../src/contracts.js";
import { loopback, limits, day } from "../src/policy.js";

const draft = {title:"Lokaler Titel",input:"Sortiere drei Farben.",classification:"synthetic",
  scenario:"success", provider:"groq",output:256};
const mock = {...draft,provider:"mock"};
const time = Date.UTC(2026,1,1,23,59,30);

function fixture(t, init = ()=>{}) {
  const db = new DatabaseSync(":memory:");
  t.after(()=>db.close());
  init(db);
  const storage = {
    sql:{exec(q,...args) {
      if (q.includes("CREATE TABLE")) { db.exec(q); return {toArray:()=>[]}; }
      return {toArray:()=>db.prepare(q).all(...args)};
    }},
    transactionSync(fn) {
      db.exec("BEGIN");
      try { const result=fn(); db.exec("COMMIT"); return result; }
      catch (e) { db.exec("ROLLBACK"); throw e; }
    },
    async sync() {}
  };
  const ledger = new Ledger(storage);
  const details = id => ledger.handle("details",id);
  async function approve(id) {
    const {digest} = await details(id);
    await ledger.handle("approval",id,{digest,accept:true});
    return {digest};
  }
  async function prepared(body=draft) {
    const {id} = await ledger.handle("create",null,body);
    const grant = await approve(id);
    return {id,grant,run:()=>ledger.handle("run",id,grant)};
  }
  return {ledger,prepared,approve,details,storage};
}

test("B: strict text, UTF-8 bytes, public classification and server-only fields",()=>{
  assert.equal(schemas.create.parse({...draft,input:"ä".repeat(1000)}).input.length,1000);
  assert.ok(schemas.create.safeParse({...mock,classification:"public",output:512}).success);
  for (const patch of [{title:" "},{title:"a".repeat(81)},{input:"\ud800"},{input:"  "},
    {input:"ä".repeat(1001)},{input:"bearer "+"x".repeat(20)},{title:"password=demo"},
    {input:"gsk_"+"x".repeat(10)},{input:"\u202eabc"},{output:1024},{model:"other"},
    {user:"admin"},{url:"http://localhost"},{budget:1},{classification:"private"},{provider:"live"}])
    assert.equal(schemas.create.safeParse({...draft,...patch}).success,false);
});

test("B: invalid UTF-8, escaped body size and empty submission",async()=>{
  for (const [body,status] of [[new Uint8Array([0xff]),400],["",400],
    [JSON.stringify({...draft,input:'"'.repeat(2000)}),413]]) {
    const req = new Request("http://localhost/api/tasks",{method:"POST",
      headers:{origin:"http://localhost","content-type":"application/json"},body});
    assert.equal((await api(req)).status,status);
  }
});

test("B: revision retires consent, review binds exact result, history omits free text",async t=>{
  const {ledger,prepared,approve,details} = fixture(t);
  const {id,grant,run} = await prepared(mock);
  await ledger.handle("revise",id,{...mock,input:"Neu",...grant});
  await assert.rejects(run());
  const revised = await approve(id);
  await assert.rejects(run());
  assert.equal((await ledger.handle("run",id,revised)).status,"review");
  const task = await details(id);
  assert.equal(task.version,2);
  assert.equal(task.count,1);
  assert.notEqual(task.digest,await digest({...task,result:"changed"}));
  await assert.rejects(ledger.handle("review",id,{...revised,accept:true}));
  const decision = {digest:task.digest,accept:false};
  assert.equal((await ledger.handle("review",id,decision)).status,"declined");
  await assert.rejects(ledger.handle("review",id,decision));
  assert.doesNotMatch(JSON.stringify(await ledger.handle("events")),/Lokaler Titel|Neu/);
});

test("B: expiry at 15 min and revocation immediately before reservation",async t=>{
  let now = time;
  t.mock.method(Date,"now",()=>now);
  const {ledger,prepared,approve,details} = fixture(t);
  const {id,grant,run} = await prepared();
  now += limits.ttl;
  await assert.rejects(run());
  assert.equal((await details(id)).status,"expired");
  const again = await approve(id);
  assert.notEqual(again.digest,grant.digest);
  let checks = 0;
  await assert.rejects(ledger.handle("run",id,again,0,{...loopback,valid:()=>++checks<3}),{status:401});
  assert.equal(ledger.usage(now).fixture.calls,0);
  assert.equal((await details(id)).status,"approved");
});

test("B: ownership applies to lists, events, details, approval and export",async t=>{
  const {ledger} = fixture(t);
  const foreign = create(draft,{user:"other",project:"sandbox"});
  ledger.save(foreign);
  for (const action of ["tasks","overview","events"]) assert.deepEqual(await ledger.handle(action),[]);
  for (const action of ["details","approval","export"])
    await assert.rejects(ledger.handle(action,foreign.id),{status:403});
});

test("C: v1 schema migration preserves mock data and rejects legacy grants across restarts",async t=>{
  const old = create({template:0,scenario:"success",budget:500});
  delete old.mode;
  delete old.classification;
  Object.assign(old,{status:"approved",expires:Date.now()+60000});
  const {storage,ledger} = fixture(t,db=>{
    db.exec("CREATE TABLE tasks(id TEXT PRIMARY KEY,data TEXT);"+
      "CREATE TABLE approvals(task TEXT,digest TEXT PRIMARY KEY,expires INTEGER,used INTEGER);"+
      "CREATE TABLE attempts(task TEXT,n INTEGER,digest TEXT UNIQUE,status TEXT,PRIMARY KEY(task,n));"+
      "CREATE TABLE usage(day TEXT PRIMARY KEY,calls INTEGER,tokens INTEGER);");
    db.prepare("INSERT INTO tasks VALUES(?,?)").run(old.id,JSON.stringify(old));
    db.prepare("INSERT INTO approvals VALUES(?,?,?,0)").run(old.id,"legacy",old.expires);
    db.prepare("INSERT INTO usage VALUES(?,1,500)").run(day(time));
  });
  assert.equal(ledger.get(old.id).status,"expired");
  const again = new Ledger(storage);
  assert.equal(again.usage(time).tokens,500);
  assert.equal(again.usage(time).total,null);
  assert.equal(again.usage(time).fixture.calls,0);
  assert.equal(again.get(old.id).mode,"mock");
  assert.equal(again.sql("SELECT used FROM approvals")[0].used,1);
});

test("C: last mock reservation has one winner, losing grant remains valid",async t=>{
  t.mock.method(Date,"now",()=>time);
  const {ledger,prepared} = fixture(t);
  const body = {template:0,budget:500,scenario:"success"};
  const a = await prepared(body), b = await prepared(body);
  ledger.sql("INSERT INTO usage VALUES(?,19,19500)",day(time));
  const results = await Promise.allSettled([a.run(),b.run()]);
  assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
  assert.equal(results.find(r=>r.status==="rejected").reason.status,429);
  assert.equal(ledger.usage(time).tokens,20000);
  assert.equal(ledger.sql("SELECT sum(used) n FROM approvals")[0].n,1);
});

test("C: sync failure, abandoned attempts and late completion cannot dispatch twice",async t=>{
  let now = time;
  t.mock.method(Date,"now",()=>now);
  const {storage,ledger,prepared,details} = fixture(t);
  const {id,run} = await prepared();
  storage.sync = async()=>{ throw Error("offline"); };
  await assert.rejects(run(),/offline/);
  now += 60001;
  assert.equal((await details(id)).status,"unconfirmed");
  assert.throws(()=>ledger.complete(id,1,{status:"review",result:"late"}));
  await assert.rejects(run());
  assert.equal(ledger.usage(time).fixture.calls,1);
  assert.equal(ledger.usage(time).fixture.errors,1);
  assert.equal(ledger.usage(now).fixture.calls,0);
});

test("C: logout during sync prevents result creation",async t=>{
  const {storage,ledger,prepared,details} = fixture(t);
  const {id,grant} = await prepared();
  let active = true;
  storage.sync = async()=>{active=false;};
  await assert.rejects(ledger.handle("run",id,grant,0,{...loopback,valid:()=>active}),{status:401});
  assert.equal((await details(id)).status,"failed");
  assert.equal((await details(id)).result,undefined);
});

test("D: fixed envelope, no titles, credentials, fetch, alternate models or fallback",async t=>{
  const spy = t.mock.method(globalThis,"fetch",()=>{throw Error("forbidden");});
  const task = create(draft);
  assert.throws(()=>adapter({...task,model:"other"}));
  assert.throws(()=>adapter({...task,mode:"live"}));
  assert.equal((await execute(task)).status,"review");
  assert.equal((await execute({...task,scenario:"unconfirmed"})).status,"unconfirmed");
  const r = await groq(task,async (body,scenario,options)=>{
    assert.equal(options.url,origin);
    assert.equal(options.method,"POST");
    assert.equal(options.redirect,"error");
    assert.equal(options.headers,undefined);
    assert.deepEqual(body,{model,messages:[{role:"user",content:draft.input}],stream:false,
      n:1,tool_choice:"none",include_reasoning:false,reasoning_effort:"low",max_completion_tokens:256});
    return new Response(null,{status:503});
  });
  assert.equal(r.status,"unconfirmed");
  assert.equal(spy.mock.callCount(),0);
});

const reply = (usage,other={})=>Response.json({model,usage,choices:[{message:{
  role:"assistant",content:"Antwort",reasoning:"discard"},finish_reason:"length"}],...other});
test("D: reject malformed, oversized, redirected or incompatible responses, timeout once",async t=>{
  const task = create(draft);
  for (const response of [new Response("<html>"),Response.json({}),reply(null,{model:"wrong"}),
    reply(null,{choices:[]}),reply(null,{padding:"x".repeat(65536)}),
    new Response("{",{headers:{"content-type":"application/json"}})])
    await assert.rejects(groq(task,()=>response));
  assert.equal((await groq(task,()=>new Response(null,{status:302}))).status,"unconfirmed");
  const controller = new AbortController();
  t.mock.method(AbortSignal,"timeout",ms=>{assert.equal(ms,30000); return controller.signal;});
  let calls = 0;
  const waiting = groq(task,()=>{ calls++; return new Promise(()=>{}); });
  controller.abort();
  await assert.rejects(waiting,/Timeout/);
  assert.equal(calls,1);
});

test("D: 429 with separate RPD and TPM windows, cooldown across UTC midnight, no retry",async t=>{
  let now = time;
  t.mock.method(Date,"now",()=>now);
  const {ledger,prepared,approve} = fixture(t);
  const {id,run} = await prepared({...draft,scenario:"limited"});
  assert.equal((await run()).status,"limited");
  const next = await approve(id);
  now += 59999;
  await assert.rejects(ledger.handle("run",id,next),{status:429});
  assert.equal(ledger.usage(now).fixture.calls,0);
  now++;
  assert.equal((await ledger.handle("run",id,next)).status,"limited");
  await assert.rejects(approve(id));
  assert.equal(ledger.usage(now).fixtureMonth.calls,2);
  const headers = {"retry-after":"66","x-ratelimit-remaining-requests":"1","x-ratelimit-limit-requests":"20",
    "x-ratelimit-reset-requests":"1h2m","x-ratelimit-remaining-tokens":"10","x-ratelimit-reset-tokens":"2.5s"};
  const {rate} = await groq(create(draft),()=>new Response(null,{status:429,headers}));
  assert.equal(rate.retryAt,now+66000);
  assert.deepEqual(rate.rpd,{remaining:1,limit:20,resetAt:now+3720000});
  assert.equal(rate.tpm.resetAt,now+2500);
  const retry = new Date(now+120000).toUTCString();
  const response = await groq(create(draft),()=>new Response(null,{status:429,headers:{"retry-after":retry}}));
  assert.equal(response.rate.retryAt,Date.parse(retry));
});

test("E: no double counting of reasoning/cache, total calculated, bad or missing usage unknown",async()=>{
  const data = {prompt_tokens:120, completion_tokens:80, completion_tokens_details:{reasoning_tokens:20},
    prompt_tokens_details:{cached_tokens:30}};
  const run = usage=>groq(create(draft),()=>reply(usage));
  const result = await run(data);
  assert.deepEqual(result.usage,{input:120,output:80,total:200,cached:30,reasoning:20,quality:"calculated"});
  assert.equal(result.finish,"length");
  assert.doesNotMatch(JSON.stringify(result),/discard/);
  for (const invalid of [undefined,{prompt_tokens:0,completion_tokens:0},{...data,total_tokens:201},{...data,prompt_tokens:-1},
    {...data,completion_tokens_details:{reasoning_tokens:81}}]) {
    const r = await run(invalid);
    assert.equal(r.status,"review");
    assert.equal(r.usage,null);
  }
});

test("E: conservative blocking after missing usage, unknown reset, auth failure or overage",async t=>{
  for (const [code,usage,reason] of [[200,null,"Nutzungsnachweis"],[429,null,"Wartezeit"],
    [401,null,"Anbieterzugang"],[403,null,"Anbieterzugang"],
    [200,{prompt_tokens:700,completion_tokens:10},"Verbrauch"]]) {
    const {ledger,prepared} = fixture(t);
    const {run,id} = await prepared();
    const next = await prepared();
    const outcome = await groq(create(draft),()=>code===200 ? reply(usage) : new Response(null,{status:code}));
    // Inject the response at the transaction boundary instead of invoking a provider.
    ledger.storage.sync = async()=>{throw Error("test");};
    await assert.rejects(run(),/test/);
    ledger.complete(id,1,outcome);
    const report = ledger.usage(Date.now());
    assert.match(report.quota.blocked,new RegExp(reason));
    if (usage) assert.equal(report.fixture.tokens,710);
    await assert.rejects(next.run(),{status:409});
    await assert.rejects(prepared(),{status:409});
    assert.equal(ledger.usage(Date.now()).fixture.calls,1);
  }
});

test("E: safe Markdown fences, title, UTC & local zone, pending decision and separate usage",async t=>{
  const {prepared,details} = fixture(t);
  const {run,id} = await prepared({...draft,title:"../Fähre!?",input:"~~~~\n![image](https://example.invalid)"});
  await run();
  const task = await details(id);
  const text = markdown(task);
  assert.match(text,/Ungeprüft/);
  assert.match(text,/~~~~~\n~~~~\n!\[image\]/);
  assert.match(text,/Europe\/Vienna/);
  assert.match(text,/Z · /);
  assert.match(text,/reserviert · \d+ Eingabe/);
  assert.match(filename(task),/^sandbox-\d{4}-\d\d-\d\d-Fahre-[a-f0-9]{8}\.md$/);
});

test("E: usage journal keeps version and model, pagination, aggregate and failed attempts separate",async t=>{
  t.mock.method(Date,"now",()=>time);
  const {ledger,prepared,approve,details} = fixture(t);
  const first = await prepared({...mock,scenario:"failed"});
  await first.run();
  const id = first.id;
  await ledger.handle("revise",id,{...mock,digest:(await details(id)).digest});
  await ledger.handle("run",id,await approve(id));
  const usage = await ledger.handle("usage");
  assert.deepEqual(usage.attempts.map(a=>[a.version,a.model,a.status]),[
    [2,"mock-v1","review"],[1,"mock-v1","failed"]]);
  assert.equal(usage.errors,1);
  assert.equal(usage.calls,2);
  assert.equal(usage.total,null);
  assert.equal((await ledger.handle("usage",null,null,1)).attempts.length,1);
});

test("D: cooldown, parallel fixtures and known provider windows preserve blocked grants",async t=>{
  let now = time;
  t.mock.method(Date,"now",()=>now);
  const {prepared,ledger,details} = fixture(t);
  const a = await prepared(), b = await prepared();
  const results = await Promise.allSettled([a.run(),b.run()]);
  assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
  const pending = results[0].status==="fulfilled" ? b : a;
  now += 60000;
  for (const key of ["tpm","rpd"]) {
    ledger.sql("UPDATE quota_state SET rate=?",JSON.stringify({[key]:{remaining:0,resetAt:now+1000}}));
    await assert.rejects(pending.run(),{status:429});
    assert.equal((await details(pending.id)).count,0);
  }
  now += 1000;
  assert.equal((await pending.run()).status,"review");
});

test("A: API requires explicit authorization even for provider capabilities",async()=>{
  for (const path of ["providers","usage","tasks","overview","events"]) {
    const req = new Request("http://localhost/api/"+path);
    const denied = await api(req);
    assert.equal(denied.status,401);
    assert.match(denied.headers.get("content-type"),/application\/json/);
  }
  const response = await api(new Request("http://localhost/api/providers"),null,loopback);
  const providers = await response.json();
  assert.equal(providers.provider,"mock");
  assert.equal(providers.live,false);
  assert.ok(providers.catalog.every(entry=>entry.external===false));
});

test("D: input reserve plus output limits fixture starts by UTC day before call cap",async t=>{
  let now = time-3_600_000;
  t.mock.method(Date,"now",()=>now);
  const {prepared,ledger,details} = fixture(t);
  const spec = {...draft,input:"x".repeat(768),output:512};
  for (let n=0;n<13;n++) {
    await (await prepared(spec)).run();
    now += 60_000;
  }
  const last = await prepared(spec);
  await assert.rejects(last.run(),{status:429});
  assert.equal((await details(last.id)).count,0);
  assert.equal(ledger.usage(now).fixture.tokens,19968);
  assert.equal(ledger.usage(now).fixture.calls,13);
  assert.equal(ledger.usage(now).tokens,0);
});

test("W1: allow ordinary descriptions in titles and instructions, including Unicode words",()=>{
  for (const value of ["Task-Verteilung","Risk-Assessment","Disk-Speicherkonzepte",
    "Was ist ein Bearer Token","bearer sample","Üsk-Beispieltext","3sk-Textprobe"]) {
    assert.equal(schemas.create.safeParse({...mock,title:value,input:value}).success,true,value);
    assert.equal(schemas.revise.safeParse({...draft,title:value,input:value,digest:"0".repeat(64)}).success,true,value);
  }
});

test("W1: standalone key prefixes, bearer credentials and assignments stay blocked",()=>{
  for (const value of ["sk-","gsk_","ghp_","github_pat_"].flatMap(prefix=>
    [prefix+"a".repeat(8),"Beispiel ("+prefix+"b".repeat(12)+")"]).concat([
      "Authorization: Bearer "+"x".repeat(20),"BEARER "+"a.b-c_d~+0".repeat(2),
      "access_token=sample","api-key: sample","passwort=sample"])) {
    assert.equal(schemas.create.safeParse({...mock,input:value}).success,false);
    assert.equal(schemas.create.safeParse({...draft,title:value}).success,false);
  }
});

test("K1: original four-value inserts work after migration and restart",t=>{
  const {storage} = fixture(t);
  const {sql} = new Ledger(storage);
  sql("INSERT INTO approvals VALUES(?,?,?,0)","old","legacy",time);
  sql("INSERT INTO attempts VALUES(?,?,?,?)","old",1,"legacy","review");
  assert.deepEqual(Object.keys(sql("SELECT * FROM approvals")[0]),["task","digest","expires","used"]);
  assert.deepEqual(Object.keys(sql("SELECT * FROM attempts")[0]),["task","n","digest","status"]);
});

test("K1: orphaned dispatch from v1 has no usage row and cannot be retried",async t=>{
  const {ledger,storage} = fixture(t);
  const old = create({template:0,scenario:"success",budget:500});
  Object.assign(old,{count:1,status:"dispatching"});
  delete old.mode;
  ledger.save(old);
  ledger.sql("INSERT INTO attempts VALUES(?,?,?,?)",old.id,1,"legacy","dispatching");
  const restored = new Ledger(storage);
  const result = await restored.handle("details",old.id);
  assert.equal(result.status,"unconfirmed");
  assert.equal(result.attempts[0].started,null);
  await assert.rejects(restored.handle("approval",old.id,{digest:result.digest,accept:true}));
});

test("K1: rollback recovery closes the interrupted journal row without resending",async t=>{
  let now = time;
  t.mock.method(Date,"now",()=>now);
  const {ledger,prepared,storage} = fixture(t);
  const {id,run} = await prepared();
  storage.sync = async()=>{ throw Error("offline"); };
  await assert.rejects(run(),/offline/);
  // v1 knows about attempts, but has no access to the v2 journal.
  ledger.sql("UPDATE attempts SET status='unconfirmed' WHERE task=?",id);
  ledger.save({...ledger.get(id),status:"unconfirmed"});
  now += 60_000;
  const restored = new Ledger(storage);
  const task = await restored.handle("details",id);
  assert.equal(task.attempts[0].finished,now);
  assert.equal(task.attempts[0].total,null);
  assert.equal(task.status,"unconfirmed");
  await assert.rejects(restored.handle("approval",id,{digest:task.digest,accept:true}));
  assert.equal(restored.usage(time).fixture.calls,1);
});

test("K1: session bindings are consumed with the grant and survive a restart until then",async t=>{
  const {ledger,prepared,storage} = fixture(t);
  const {id,grant} = await prepared();
  assert.equal(ledger.sql("SELECT count(*) n FROM approval_session")[0].n,1);
  const restored = new Ledger(storage);
  assert.equal((await restored.handle("run",id,grant)).status,"review");
  assert.equal(restored.sql("SELECT count(*) n FROM approval_session")[0].n,0);
  await assert.rejects(restored.handle("run",id,grant));
});

test("T2: overview counts an unbound grant as expired before any lazy task read",async t=>{
  const {ledger} = fixture(t);
  const old = create({template:0,budget:500,scenario:"success"});
  Object.assign(old,{status:"approved",expires:Date.now()+60000});
  ledger.save(old);
  ledger.sql("INSERT INTO approvals VALUES(?,?,?,0)",old.id,"v1",old.expires);
  const overview = await ledger.handle("overview");
  assert.equal(overview.length,1);
  assert.equal(overview[0].status,"expired");
  assert.equal(overview[0].n,1);
});

test("T2: unpublished five-column v2 schema fails closed with 503",t=>{
  assert.throws(()=>fixture(t,db=>db.exec(
    "CREATE TABLE approvals(task TEXT,digest TEXT PRIMARY KEY,expires INTEGER,used INTEGER,session TEXT);"+
    "CREATE TABLE attempts(task TEXT,n INTEGER,digest TEXT UNIQUE,status TEXT,started INTEGER,PRIMARY KEY(task,n));"+
    "CREATE TABLE schema_version(version INTEGER PRIMARY KEY);INSERT INTO schema_version VALUES(2);"
  )),{status:503,message:/Inkompatibler Teststand/});
});

test("W2: anonymous loopback cannot unlock or impersonate an owner",async t=>{
  const {ledger} = fixture(t);
  const body = {confirmed:true,blockedAt:time,previous:0};
  const request = new Request("http://localhost/api/usage/unlock",{method:"POST",
    headers:{origin:"http://localhost","content-type":"application/json"},body:JSON.stringify(body)});
  assert.equal((await api(request,ledger,loopback)).status,401);
  assert.equal((await ledger.handle("usage")).canUnlock,false);
  await assert.rejects(ledger.handle("unlock",null,body),{status:401});
  await assert.rejects(ledger.handle("unlock",null,body,0,{...loopback,owner:true}),{status:403});
});

test("W3: confirmed empty replies retain usage, including reasoning, without review or retry",async t=>{
  let now = time;
  t.mock.method(Date,"now",()=>now);
  const {ledger,prepared,approve,details,storage} = fixture(t);
  const {run,id,grant} = await prepared();
  const raw = {prompt_tokens:120,completion_tokens:256,total_tokens:376,
    completion_tokens_details:{reasoning_tokens:256}};
  const response = (content,usage) => reply(usage,{choices:[{
    message:{role:"assistant",content},finish_reason:"length"}]});
  for (const empty of [null,"","  \n"]) {
    const result = await groq(create(draft),()=>response(empty,{prompt_tokens:12,completion_tokens:0}));
    assert.equal(result.status,"failed");
    assert.equal(result.usage.total,12);
  }
  await assert.rejects(groq(create(draft),()=>response(undefined,raw)));
  const outcome = await groq(create(draft),()=>response("",raw));
  const sync = storage.sync;
  storage.sync = async()=>{ throw Error("inject"); };
  await assert.rejects(run(),/inject/);
  storage.sync = sync;
  ledger.complete(id,1,outcome);
  const job = await details(id);
  assert.equal(job.status,"failed");
  assert.equal(job.failure,"empty_response");
  assert.equal(job.result,undefined);
  assert.equal(job.attempts[0].reasoning,256);
  assert.equal(job.attempts[0].total,376);
  assert.equal(ledger.usage(time).fixture.total,376);
  assert.equal(ledger.usage(time).fixture.errors,1);
  await assert.rejects(ledger.handle("review",id,{digest:job.digest,accept:true}));
  now += 60_000;
  await assert.rejects(run());
  const next = await approve(id);
  assert.notEqual(next.digest,grant.digest);
  assert.equal((await ledger.handle("run",id,next)).status,"review");
  assert.equal((await details(id)).failure,undefined);
});

for (const [key,duration] of [["tpm",60_000],["rpd",86_400_000]]) {
  test("W4: "+key+" zero without reset expires once from receipt, no automatic retry",async t=>{
    let now = time;
    t.mock.method(Date,"now",()=>now);
    const {ledger,prepared,approve,details,storage} = fixture(t);
    const {run,id} = await prepared();
    const header = "x-ratelimit-remaining-"+(key==="tpm" ? "tokens" : "requests");
    const headers = {"x-ratelimit-remaining-requests":"10",[header]:"0"};
    const result = await groq(create(draft),()=>new Response(null,{status:429,headers}));
    const sync = storage.sync;
    storage.sync = async()=>{ throw Error("inject"); };
    await assert.rejects(run(),/inject/);
    storage.sync = sync;
    ledger.complete(id,1,result);
    const q = ledger.usage(time).quota;
    assert.equal(q.blocked,null);
    assert.equal(q.nextStart,time+duration);
    assert.equal(q.rate[key].resetAt,time+duration);
    assert.equal(q.rate[key].estimated,true);
    now += duration-1;
    const grant = await approve(id);
    assert.equal(ledger.usage(now).quota.rate[key].resetAt,time+duration);
    await assert.rejects(ledger.handle("run",id,grant),{status:429});
    now++;
    assert.equal((await details(id)).count,1);
    assert.equal((await ledger.handle("run",id,grant)).status,"review");
  });
}

test("W4: pre-existing missing reset and explicit later reset both survive restart",async t=>{
  let now = time;
  t.mock.method(Date,"now",()=>now);
  const {ledger,prepared,storage} = fixture(t);
  ledger.sql("INSERT INTO quota_state VALUES('fixture',?,?,NULL,?)",now,now,JSON.stringify({
    tpm:{remaining:0,resetAt:null},rpd:{remaining:0,resetAt:now+90000000}}));
  now += 60001;
  const restored = new Ledger(storage);
  assert.equal(restored.usage(now).quota.rate.tpm.resetAt,time+60000);
  assert.equal(restored.usage(now).quota.rate.rpd.resetAt,time+90000000);
  await assert.rejects((await prepared()).run(),{status:429});
  now = time+90000000;
  assert.equal((await (await prepared()).run()).status,"review");
});

test("O1 and O5: normalize accents in filenames and use singular in Markdown",()=>{
  const t = { ...create({...draft,title:"Über Prüfung für Jänner"}),events:[{time,status:"review"}],
    status:"review",count:1,result:"OK"};
  assert.match(filename(t),/^sandbox-2026-02-01-Uber-Prufung-fur-Janner-[0-9a-f]{8}\.md$/);
  assert.match(markdown(t),/· 1 Versuch\n/);
  assert.match(markdown({...t,count:2}),/· 2 Versuche\n/);
});

test("O6: alphabetic bearer values remain protected even when the phrase could be prose",()=>{
  for (const value of ["Authentifizierungsverfahren","x".repeat(20)])
    assert.equal(schemas.create.safeParse({...draft,input:"Bearer "+value}).success,false);
});
