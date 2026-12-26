import { simulate } from "./mock.js";
import { groq, model } from "./groq.js";
import { check } from "../policy.js";

export const provider = {provider:"mock", model:"mock-v1"};
export const catalog = [
  {...provider, mode:"mock", role:"execution", external:false},
  {provider:"groq", model, mode:"fixture", role:"execution", external:false}
];

export function adapter(task) {
  const entry = catalog.find(p => p.provider === task.provider && p.model === task.model &&
    p.mode === (task.mode ?? "mock"));
  check(entry && !entry.external, "Externer Versand ist gesperrt", 403);
  return entry;
}

export async function dispatch(task) {
  if (adapter(task).mode === "fixture") return groq({input:task.input,scenario:task.scenario,output:task.output});
  if (task.template == null && task.scenario === "success")
    return {status:"review", result:"Freitext lokal simuliert. Keine externe Verarbeitung."};
  return simulate(task);
}
