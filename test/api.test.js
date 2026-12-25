import test from "node:test";
import assert from "node:assert/strict";
import { api } from "../src/api.js";
for (const [name, path, method, origin, body, code] of [
  ["T27 path", "other", "GET", "", void 0, 404],
  ["T27 method", "tasks", "DELETE", "", void 0, 405],
  ["T28 origin", "tasks", "POST", "https://invalid.example", "{}", 403],
  ["T04 size", "tasks", "POST", "http://localhost", "x".repeat(4097), 413],
  ["T03 input", "tasks", "POST", "http://localhost", '{"text":"x"}', 400]
]) test(name, async () => {
  const request = new Request("http://localhost/api/" + path, { method, headers: { origin, "Content-Type": "application/json" }, body });
  assert.equal((await api(request)).status, code);
});
test("API keeps its own origin and JSON checks behind OAuth", async () => {
  const url = "https://preview.example/api/tasks";
  for (const [headers, expected] of [[{},403],[{origin:"https://preview.example"},415]]) {
    const r = await api(new Request(url, {method:"POST", headers, body:"{}"}));
    assert.equal(r.status,expected);
  }
});
