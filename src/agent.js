import { templates } from "./fixtures.js";
import { provider, dispatch } from "./adapters/registry.js";
import { identity } from "./policy.js";
export function create({ template, scenario, budget }) {
  const [title, input] = templates[template];
  return { ...identity, ...provider, id: crypto.randomUUID(), version: 1, title, input, template, scenario, budget, status: "pending", count: 0 };
}
export async function digest(t) {
  const fields = ["id", "user", "project", "version", "title", "input", "template", "scenario", "provider", "model", "budget"];
  const bytes = new TextEncoder().encode(JSON.stringify([...fields.map((k) => t[k]), t.count + 1]));
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) => b.toString(16).padStart(2, "0")).join("");
}
export function execute(task) {
  try {
    return dispatch(task);
  } catch {
    return { status: "unconfirmed" };
  }
}
