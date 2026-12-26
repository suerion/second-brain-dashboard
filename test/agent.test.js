import test from "node:test";
import assert from "node:assert/strict";
import { create, digest, execute } from "../src/agent.js";
const t = create({ template: 0, budget: 500, scenario: "success" });
test("T09 T10 binding", async () => {
  for (const key of Object.keys(t).filter((k) => k !== "status"))
    assert.notEqual(await digest(t), await digest({ ...t, [key]: "changed" }), key);
});
test("T15 T16 T17 T29 local only", async () => {
  const original = global.fetch;
  let calls = 0;
  global.fetch = () => {
    calls++;
    throw Error();
  };
  try {
    for (const scenario of ["failed", "limited", "unconfirmed"])
      assert.equal((await execute({ ...t, scenario })).status, scenario);
    assert.equal((await execute(t)).status, "review");
    assert.equal(calls, 0);
  } finally {
    global.fetch = original;
  }
});
