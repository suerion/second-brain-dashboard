import test from "node:test";
import assert from "node:assert/strict";
import { identity, day, reserve } from "../src/policy.js";
const task = { ...identity, count: 0, status: "approved", budget: 500 };
const grant = { used: 0, digest: "a", expires: 100 };
const usage = { calls: 19, tokens: 19500 };
test("T07 exact limits", () => reserve(task, grant, "a", usage, 99));
for (const [name, t, g, u] of [
  ["T06 missing", {}, null],
  ["T08 expired", {}, { expires: 99 }],
  ["T11 used", {}, { used: 1 }],
  ["T12 rejected", { status: "rejected" }],
  ["T19 daily", {}, {}, { calls: 20 }],
  ["T20 attempts", { count: 2 }],
  ["T21 tokens", {}, {}, { tokens: 19501 }],
  ["T05 foreign", { user: "x" }]
]) test(name, () => assert.throws(() => reserve({ ...task, ...t }, g === null ? null : { ...grant, ...g }, "a", { ...usage, ...u }, 99)));
test("T22 UTC rollover", () => assert.notEqual(day(86399999), day(864e5)));
