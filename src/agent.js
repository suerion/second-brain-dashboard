import { templates } from "./fixtures.js";
import { catalog, dispatch } from "./adapters/registry.js";
import { formatReserve, payload } from "./adapters/groq.js";
import { identity, limits } from "./policy.js";
import { bytes } from "./contracts.js";

export function create(body, actor = identity) {
  const source = catalog.find(p => p.provider === (body.provider ?? "mock"));
  const [title, input] = body.template == null ? [body.title,body.input] : templates[body.template];
  return {
    user:actor.user, project:actor.project, id:crypto.randomUUID(), version:1,
    title, input, template:body.template, scenario:body.scenario, output:body.output,
    classification:body.classification ?? "synthetic",
    provider:source.provider, model:source.model, mode:source.mode,
    budget:body.budget ?? bytes(input) + formatReserve + body.output,
    status:"pending", count:0
  };
}

export async function digest(t) {
  const fields = ["id","user","project","version","title","input","template","scenario",
    "provider","model","mode","classification","budget","output","result","finish"];
  const purpose = t.result ? "review" : "execute";
  const values = ["v2.0/rules1", limits, purpose, ...fields.map(k => t[k]), t.count + (t.result ? 0 : 1),
    t.mode === "fixture" ? payload(t) : null];
  const bytes = new TextEncoder().encode(JSON.stringify(values));
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    b => b.toString(16).padStart(2, "0")).join("");
}
export async function execute(task) {
  try {
    return await dispatch(task);
  } catch {
    return {status:"unconfirmed"};
  }
}
