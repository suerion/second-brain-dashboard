import { simulate } from "./mock.js";
export const provider = { provider: "mock", model: "mock-v1" };
export function dispatch(task) {
  if (task.provider !== provider.provider || task.model !== provider.model) throw Error("Adapter");
  return simulate(task);
}
