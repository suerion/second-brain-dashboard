import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import preview, { PreviewStore } from "../src/preview.js";
import { callback } from "../src/oauth.js";

const origin = "https://second-brain-dashboard-preview.demo.workers.dev";
const formType = "application/x-www-form-urlencoded";
const cookie = (r,name) => r.headers.getSetCookie().find(s => s.startsWith("__Host-"+name+"="))?.split(";")[0];

function setup(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const storage = {
    sql: {exec(q,...args) {
      if (q.includes("CREATE TABLE")) { db.exec(q); return {toArray:()=>[]}; }
      return {toArray:()=>db.prepare(q).all(...args)};
    }},
    transactionSync(fn) {
      db.exec("BEGIN");
      try {const v=fn(); db.exec("COMMIT"); return v;}
      catch(e) {db.exec("ROLLBACK"); throw e;}
    },
    async sync() {}
  };
  const git = { id:123, scope:"", calls:0, assets:0 };
  t.mock.method(globalThis,"fetch",async (url, opts) => {
    assert.equal(opts.redirect,"error");
    if (url === "https://github.com/login/oauth/access_token") {
      git.calls++;
      git.body=opts.body;
      if (git.wait) await git.wait;
      if (git.fail) throw Error("synthetic outage");
      return Response.json({scope:git.scope, token_type:"bearer",access_token:"synthetic"});
    }
    assert.equal(url,"https://api.github.com/user");
    assert.equal(opts.headers.Authorization,"Bearer synthetic");
    return Response.json({id:git.id,login:"same-name"});
  });
  let store;
  const env = {
    PREVIEW_SUBDOMAIN:"demo", GITHUB_CLIENT_ID:"fixture", GITHUB_CLIENT_SECRET:"fixture",
    GITHUB_OWNER_ID:"123",
    STORE:{idFromName:s=>s,get:()=>store},
    ASSETS:{fetch(req) {
      git.assets++;
      assert.equal(req.headers.has("cookie"),false);
      return new Response("asset");
    }}
  };
  const restart = () => {store=new PreviewStore({storage},env);};
  restart();
  function send(path, cookies="", body, csrf, source=origin) {
    const headers={cookie:cookies};
    if (csrf) headers["x-csrf-token"]=csrf;
    if (body !== undefined) {
      headers.origin=source;
      headers["content-type"]=typeof body==="string"?formType:"application/json";
    }
    return preview.fetch(new Request(origin+path,{
      headers, method:body===undefined?"GET":"POST",
      body:typeof body==="string"?body:JSON.stringify(body)
    }),env);
  }
  async function form() {
    const r=await send("/login");
    assert.equal(r.status,200);
    return [cookie(r,"Flow"),"proof="+(await r.text()).match(/value="([^"]+)"/)[1]];
  }
  async function start() {
    const r=await send("/auth/github/start",...await form());
    assert.equal(r.status,303);
    const url=new URL(r.headers.get("location"));
    const state=url.searchParams.get("state");
    return {path:callback+"?code=example&state="+state,flow:cookie(r,"Flow"),url};
  }
  async function login(old="") {
    const {path,flow}=await start();
    const r=await send(path,flow+(old?"; "+old:""));
    assert.equal(r.status,303);
    assert.equal(r.headers.get("location"),"/");
    assert.match(r.headers.getSetCookie().find(s=>s.startsWith("__Host-Session")),/Path=\/; Secure; HttpOnly; SameSite=Lax/);
    const sid=cookie(r,"Session");
    const {csrf}=await (await send("/api/session",sid)).json();
    assert.ok(csrf);
    return {sid,csrf};
  }
  return {send,form,start,login,env,git,restart,db};
}

test("preview has private-by-default routing and dedicated SQLite",()=>{
  const c=JSON.parse(readFileSync("wrangler.jsonc"));
  assert.equal(c.name, "second-brain-dashboard-preview");
  assert.equal(c.main, "src/preview.js");
  assert.equal(c.workers_dev,false);
  assert.equal(c.preview_urls,false);
  assert.equal(c.assets.run_worker_first,true);
  assert.equal(c.durable_objects.bindings[0].class_name,"PreviewStore");
  assert.deepEqual(c.migrations[0].new_sqlite_classes,["PreviewStore"]);
  for(const k of ["route","routes","previews"]) assert.equal(c[k],undefined);
});
test("no public assets, history, export or API",async t=>{
  const {send,git}=setup(t);
  assert.equal((await send("/")).headers.get("location"),"/login");
  for (const p of ["/styles.css","/app.js","/api/events","/api/tasks","/api/tasks/id/export","/other"]) {
    const r=await send(p);
    assert.equal(r.status,401);
    if (p.startsWith("/api/")) assert.deepEqual(await r.json(),{error:"Anmeldung erforderlich"});
    else assert.equal(await r.text(),"");
    assert.equal(r.headers.get("cache-control"),"no-store");
  }
  assert.equal(git.assets,0);
});
test("wrong host, HTTP or missing configuration fails closed",async t=>{
  const {env,send}=setup(t);
  for(const base of ["http://localhost",origin.replace("https","http"),origin+".invalid"])
    assert.equal((await preview.fetch(new Request(base+"/login"),env)).status,403);
  for(const id of ["", "0123","123x","9007199254740992"]) {
    env.GITHUB_OWNER_ID=id;
    assert.equal((await send("/login")).status,403);
  }
});
test("one-use start form bound to browser and same origin",async t=>{
  const {send,form}=setup(t);
  const [flow,body]=await form();
  const path="/auth/github/start";
  for(const args of [["",body],[flow,body+"&x"],[flow,body,null,"https://foreign.invalid"]])
    assert.equal((await send(path,...args)).status,403);
  assert.equal((await send(path,flow,body)).status,303);
  assert.equal((await send(path,flow,body)).status,403);
});
test("PKCE S256, fixed callback and empty scopes",async t=>{
  const {send,start,git}=setup(t);
  const {path,flow,url}=await start();
  assert.equal(url.origin,"https://github.com");
  assert.equal(url.searchParams.get("scope"),"");
  assert.equal(url.searchParams.get("code_challenge_method"),"S256");
  assert.equal((await send(path,flow)).status,303);
  assert.equal(git.body.get("redirect_uri"),origin+callback);
  const challenge=createHash("sha256").update(git.body.get("code_verifier")).digest("base64url");
  assert.equal(url.searchParams.get("code_challenge"),challenge);
});
test("callback rejects invalid state, duplicate fields and wrong browser before exchange",async t=>{
  const {start,send,git}=setup(t);
  const {path,flow}=await start();
  for(const p of [path+"&state=x",path+"&code=other",path+"&error=denied",path.slice(0,-2)])
    assert.equal((await send(p,flow)).status,403);
  assert.equal((await send(path,(await start()).flow)).status,403);
  assert.equal(git.calls,0);
});
test("concurrent callback exchanges code only once",async t=>{
  const {start,send,git}=setup(t);
  const {path,flow}=await start();
  const results=await Promise.all([send(path,flow),send(path,flow)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[303,403]);
  assert.equal(git.calls,1);
});
test("owner must match numeric GitHub id, never username",async t=>{
  const {start,send,git}=setup(t);
  for(const id of [124,"123",null,1.23]) {
    git.id=id;
    const {path,flow}=await start();
    assert.equal((await send(path,flow)).status,403);
  }
});
test("missing and unexpected OAuth scopes denied",async t=>{
  const {start,send,git}=setup(t);
  for(const scope of [undefined,"repo","user:email"]) {
    git.scope=scope;
    const {path,flow}=await start();
    assert.equal((await send(path,flow)).status,403);
  }
});
test("GitHub failure consumes flow without retries",async t=>{
  const {start,send,git}=setup(t);
  git.fail=true;
  const {path,flow}=await start();
  assert.equal((await send(path,flow)).status,503);
  assert.equal((await send(path,flow)).status,403);
  assert.equal(git.calls,1);
});
test("session, CSRF, same-origin API and protected export",async t=>{
  const {login,send,db,git}=setup(t);
  const {sid,csrf}=await login();
  assert.equal((await send("/app.js",sid)).status,200);
  assert.equal(git.assets,1);
  assert.ok(!JSON.stringify(db.prepare("SELECT * FROM login_session").all()).includes(sid.split("=")[1]));
  const input={template:0,budget:500,scenario:"success"};
  for(const args of [[],["wrong"],[csrf,"https://other.invalid"]])
    assert.equal((await send("/api/tasks",sid,input,...args)).status,403);
  const task=await (await send("/api/tasks",sid,input,csrf)).json();
  const p="/api/tasks/"+task.id;
  const {digest}=await (await send(p,sid)).json();
  assert.equal((await send(p+"/approval",sid,{digest,accept:true},csrf)).status,200);
  assert.equal((await send(p+"/run",sid,{digest},csrf)).status,200);
  assert.equal((await send(p+"/export",sid)).status,200);
  assert.equal((await send(p+"/export")).status,401);
});
test("session rotation, logout and persistent revocation",async t=>{
  const {login,send,restart}=setup(t);
  const old=await login();
  const {sid,csrf}=await login(old.sid);
  assert.notEqual(sid,old.sid);
  restart();
  assert.equal((await send("/",old.sid)).status,303);
  assert.equal((await send("/",sid)).status,200);
  assert.equal((await send("/api/logout",sid,{},old.csrf)).status,403);
  assert.equal((await send("/api/logout",sid,{},csrf)).status,200);
  restart();
  assert.equal((await send("/api/session",sid)).status,401);
});
test("logout-all invalidates other sessions and in-flight sign-in",async t=>{
  const {login,start,send,git}=setup(t);
  const a=await login(), b=await login();
  const {path,flow}=await start();
  let release;
  git.wait=new Promise(resolve=>{release=resolve;});
  const pending=send(path,flow);
  while(git.calls<3) await new Promise(resolve=>setTimeout(resolve,1));
  assert.equal((await send("/api/logout-all",a.sid,{},a.csrf)).status,200);
  release();
  assert.equal((await pending).status,403);
  assert.equal((await send("/api/session",b.sid)).status,401);
});
test("flow expiry, session idle and absolute deadlines",async t=>{
  let now=Date.now();
  t.mock.method(Date,"now",()=>now);
  const {login,start,send}=setup(t);
  const {path,flow}=await start();
  now+=300000;
  assert.equal((await send(path,flow)).status,403);
  const a=await login();
  now+=1800000;
  assert.equal((await send("/api/session",a.sid)).status,401);
  const b=await login();
  for(let i=1;i<=23;i++) {
    now+=1200000;
    assert.equal((await send("/api/session",b.sid)).status,200);
  }
  now+=1200000;
  assert.equal((await send("/api/session",b.sid)).status,401);
});
test("login flow creation bounded",async t=>{
  const {send}=setup(t);
  const now=Date.now();
  t.mock.method(Date,"now",()=>now);
  for(let i=0;i<30;i++)assert.equal((await send("/login")).status,200);
  assert.equal((await send("/login")).status,429);
});

test("npm dev explicitly selects the loopback worker", () => {
  const local = JSON.parse(readFileSync("wrangler.local.jsonc"));
  const { scripts } = JSON.parse(readFileSync("package.json"));
  assert.match(scripts.dev, /--config wrangler\.local\.jsonc --local /);
  assert.equal(local.main, "src/index.js");
  assert.equal(local.durable_objects.bindings[0].class_name, "Store");
  assert.equal(local.workers_dev, false);
  assert.equal(local.preview_urls, false);
});

test("only login HTML permits a same-origin referrer and null origins stay blocked", async t => {
  const {send} = setup(t);
  const page = await send("/login");
  assert.equal(page.headers.get("referrer-policy"), "same-origin");
  const args = ["/auth/github/start", cookie(page,"Flow"),
    "proof=" + (await page.text()).match(/value="([^"]+)"/)[1]];
  for (const source of ["null", "https://other.invalid", origin]) {
    const response = await send(...args, undefined, source);
    assert.equal(response.status, source === origin ? 303 : 403);
    assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  }
});

if (process.env.TEST_LOGIN_BROWSER === "1") {
  test("Chromium submits the real login form and reaches simulated GitHub", async t => {
    const {spawn} = await import("node:child_process");
    const {createInterface} = await import("node:readline");
    const {once} = await import("node:events");
    const {env} = setup(t);
    const child = spawn("python3", ["test/login_browser.py", origin], {
      stdio: ["pipe", "pipe", "inherit"]
    });
    const exited = once(child, "exit");
    t.after(() => child.kill());
    for await (const line of createInterface({input: child.stdout})) {
      const {url, ...init} = JSON.parse(line);
      assert.equal(new URL(url).origin, origin);
      const response = await preview.fetch(new Request(url, init), env);
      child.stdin.write(JSON.stringify({
        status: response.status, headers: Object.fromEntries(response.headers),
        body: await response.text()
      }) + "\n");
    }
    assert.equal((await exited)[0], 0);
  });
}

test("owner session binds grants, logout invalidates them and protected exports stay private", async t => {
  const {login,send,git,db} = setup(t);
  const a = await login(), b = await login();
  const post = (who,path,body) => send(path,who.sid,body,who.csrf);
  const draft = {provider:"groq", title:"Test", input:"Sortiere drei Farben", output:256,
    classification:"synthetic", scenario:"success"};
  const path = "/api/tasks/"+(await (await post(a,"/api/tasks",draft)).json()).id;
  const details = async who => (await send(path,who.sid)).json();
  const {digest} = await details(a);
  assert.equal((await send(path+"/approval",a.sid,{accept:true,digest})).status,403);
  assert.equal((await post(a,path+"/approval",{accept:true,digest})).status,200);
  assert.equal((await post(b,path+"/run",{digest})).status,403);
  assert.equal((await post(a,"/api/logout",{})).status,200);
  assert.equal((await post(a,path+"/run",{digest})).status,401);
  const next = await details(b);
  assert.equal(next.status,"expired");
  assert.notEqual(next.digest,digest);
  assert.equal((await post(b,path+"/approval",{accept:true,digest:next.digest})).status,200);
  assert.equal((await post(b,path+"/run",{digest:next.digest})).status,200);
  assert.equal((await send(path+"/export",a.sid)).status,401);
  assert.equal((await send(path+"/export",b.sid)).status,200);
  assert.equal(db.prepare("SELECT count(*) n FROM attempts").get().n,1);
  assert.equal(git.calls,2);
});

test("rotation and global logout invalidate pending authorizations, JSON on API errors", async t => {
  const {login,send} = setup(t);
  let a = await login();
  const path = "/api/tasks/"+(await (await send("/api/tasks",a.sid,
    {template:0,budget:500,scenario:"success"},a.csrf)).json()).id;
  const get = async () => (await send(path,a.sid)).json();
  for (const all of [false,true]) {
    const {digest} = await get();
    assert.equal((await send(path+"/approval",a.sid,{digest,accept:true},a.csrf)).status,200);
    if (all) await send("/api/logout-all",a.sid,{},a.csrf);
    a = await login(all ? "" : a.sid);
    assert.equal((await get()).status,"expired");
  }
  for (const [url,code] of [["/api/overview",200],["/api/unknown",404]]) {
    const r = await send(url,a.sid);
    assert.equal(r.status,code);
    assert.equal(r.headers.get("x-dashboard-version"),"0.2.0");
    assert.match(r.headers.get("content-type"),/application\/json/);
  }
  assert.equal((await send("/favicon.ico")).status,200);
});
