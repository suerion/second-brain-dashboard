import test from "node:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";

test("preview workerd accepts strict OAuth fetches and verifies the owner", t => {
  const config = JSON.parse(readFileSync("wrangler.jsonc", "utf8"));
  mkdirSync(".wrangler", { recursive: true });
  const dir = mkdtempSync(".wrangler/test-oauth-");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const probe = `
    import { verifyOwner } from "./oauth.js";
    export default { async test() {
      const env = { GITHUB_CLIENT_ID: "fixture", GITHUB_CLIENT_SECRET: "fixture" };
      for (const id of ["123", "456"]) {
        env.GITHUB_OWNER_ID = id;
        const ok = await verifyOwner(env, "https://demo.invalid", "code", "v".repeat(43));
        if (ok !== (id === "123")) throw Error("Unexpected OAuth result");
      }
    }};
  `;
  // Replace all outbound networking at the runtime boundary, keeping native fetch.
  const github = `
    export default { fetch(request) {
      if (request.url === "https://github.com/login/oauth/access_token" && request.method === "POST")
        return Response.json({scope: "", token_type: "bearer", access_token: "fixture"});
      if (request.url === "https://api.github.com/user" &&
          request.headers.get("Authorization") === "Bearer fixture")
        return Response.json({id: 123});
      throw Error("Unexpected outbound request");
    }};
  `;
  const worker = `compatibilityDate = ${JSON.stringify(config.compatibility_date)},
    compatibilityFlags = ${JSON.stringify(config.compatibility_flags ?? [])}`;
  const file = dir + "/test.capnp";
  writeFileSync(file, `
    using Workerd = import "/workerd/workerd.capnp";
    const config :Workerd.Config = (services = [
      (name = "probe", worker = (${worker}, globalOutbound = "github", modules = [
        (name = "probe.js", esModule = ${JSON.stringify(probe)}),
        (name = "oauth.js", esModule = embed "../../src/oauth.js")
      ])),
      (name = "github", worker = (${worker}, modules = [
        (name = "github.js", esModule = ${JSON.stringify(github)})
      ]))
    ]);
  `);
  execFileSync("node_modules/.bin/workerd", ["test", file], {
    timeout: 15000, stdio: ["ignore", "pipe", "inherit"]
  });
});
