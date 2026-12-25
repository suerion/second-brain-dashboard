import test from "node:test";
import assert from "node:assert/strict";
import { schemas } from "../src/contracts.js";
const valid = { template: 0, scenario: "success", budget: 500 };
test("T01 valid", () => assert.deepEqual(schemas.create.parse(valid), valid));
for (const [name, patch] of Object.entries({
  "T02 missing": { template: void 0 },
  "T03 provider": { provider: "live" },
  "T03 scenario": { scenario: "other" },
  "T04 budget": { budget: 2001 },
  "T05 user": { user: "x" },
  "T05 project": { project: "x" }
})) test(name, () => assert.equal(schemas.create.safeParse({ ...valid, ...patch }).success, false));
