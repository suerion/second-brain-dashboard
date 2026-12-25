import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { markdown } from "../src/export.js";
test("T36 export", () => {
  assert.throws(() => markdown({}));
  const output = markdown({ result: "Example", status: "accepted", count: 1, budget: 500, events: [] });
  for (const s of ["Example", "Angenommen", "500", "Simulation"]) assert.ok(output.includes(s));
});
test("T37 notices", () => {
  assert.match(readFileSync("LICENSE", "utf8"), /PolyForm Noncommercial License 1.0.0/);
  assert.match(readFileSync("NOTICE", "utf8"), /Required Notice: Copyright 2026 Suerion/);
});
