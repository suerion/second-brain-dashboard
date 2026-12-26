import { z } from "zod";
import { bytes } from "../contracts.js";

export const model = "openai/gpt-oss-120b";
export const origin = "https://api.groq.com/openai/v1/chat/completions";
export const formatReserve = 256;
export const payload = task => ({
  model, messages: [{ role: "user", content: task.input }],
  stream: false, n: 1, tool_choice: "none", include_reasoning: false,
  reasoning_effort: "low", max_completion_tokens: task.output
});

// This is the entire transport. It never uses fetch, a URL from a job, or credentials.
export function simulateEndpoint(body, scenario) {
  if (scenario === "limited") return new Response(null, {status:429, headers:{"retry-after":"60"}});
  if (scenario === "failed") return new Response(null, {status:400});
  if (scenario === "unconfirmed") throw Error("Simulated interruption");
  const content = "Lokale Testantwort · Auftrag empfangen. Keine Modellinferenz.";
  const input = Math.ceil(bytes(body.messages[0].content) / 3) + 10;
  const output = Math.ceil(bytes(content) / 3);
  return Response.json({
    model, choices:[{ message:{role:"assistant", content}, finish_reason:"stop" }],
    usage:{prompt_tokens:input, completion_tokens:output, total_tokens:input+output}
  });
}

const completion = z.object({
  model: z.literal(model),
  choices: z.array(z.object({
    message: z.object({role:z.literal("assistant"), content:z.string().trim().nullable(),
      tool_calls:z.null().optional(), function_call:z.null().optional()}),
    finish_reason:z.enum(["stop", "length"])
  })).length(1)
});
const tokens = z.int().nonnegative().max(1_000_000);
const usage = z.object({
  prompt_tokens:tokens, completion_tokens:tokens, total_tokens:tokens.optional(),
  prompt_tokens_details:z.object({cached_tokens:tokens.optional()}).nullish(),
  completion_tokens_details:z.object({reasoning_tokens:tokens.optional()}).nullish()
});
function normalize(raw, empty) {
  const parsed = usage.safeParse(raw);
  if (!parsed.success) return null;
  const u = parsed.data;
  const input = u.prompt_tokens, output = u.completion_tokens;
  const cached = u.prompt_tokens_details?.cached_tokens ?? null;
  const reasoning = u.completion_tokens_details?.reasoning_tokens ?? null;
  if (!input || (!output && !empty) || cached > input || reasoning > output ||
      (u.total_tokens !== undefined && u.total_tokens !== input + output)) return null;
  return {input, output, total:input+output, cached, reasoning,
    quality:u.total_tokens === undefined ? "calculated" : "reported"};
}

async function readJson(response) {
  if (response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")
    throw Error("Media type");
  const reader = response.body.getReader(), decoder = new TextDecoder("utf-8",{fatal:true});
  let size = 0, text = "";
  while (true) {
    const {value, done} = await reader.read();
    if (done) return JSON.parse(text + decoder.decode());
    size += value.byteLength;
    if (size > 65536) {
      void reader.cancel();
      throw Error("Size limit");
    }
    text += decoder.decode(value,{stream:true});
  }
}

function duration(value) {
  if (!value || value.length > 40 || !/^(?:\d+(?:\.\d+)?(?:ms|s|m|h|d))+$/.test(value)) return null;
  const scale = {ms:1,s:1000,m:60000,h:3600000,d:86400000};
  let sum = 0;
  for (const [,n,unit] of value.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h|d)/g)) sum += Number(n)*scale[unit];
  return sum > 0 && sum <= 7*86400000 ? Math.ceil(sum) : null;
}
function rates(headers, now) {
  const result = {};
  const number = v => /^\d{1,9}$/.test(v) ? Number(v) : null;
  for (const [field, key] of [["requests","rpd"],["tokens","tpm"]]) {
    const get = part => headers.get("x-ratelimit-"+part+"-"+field);
    const reset = duration(get("reset"));
    result[key] = {limit:number(get("limit")), remaining:number(get("remaining")),
      resetAt:reset ? now + reset : null};
  }
  const retry = headers.get("retry-after");
  const seconds = number(retry);
  const date = retry?.endsWith(" GMT") ? Date.parse(retry) : NaN;
  result.retryAt = seconds ? now + seconds*1000 : date > now ? date : null;
  return result;
}

export async function groq(task, endpoint = simulateEndpoint) {
  const signal = AbortSignal.timeout(30000);
  let onAbort;
  const timeout = new Promise((_, reject) => {
    onAbort = () => reject(Error("Timeout"));
    signal.addEventListener("abort", onAbort, {once:true});
  });
  async function exchange() {
    const response = await endpoint(payload(task), task.scenario, {url:origin, method:"POST", signal, redirect:"error"});
    const rate = rates(response.headers, Date.now());
    if (response.status === 429) return {status:"limited", rate};
    if ([400,401,403,404,422].includes(response.status))
      return {status:"failed", rate, blocked:[401,403].includes(response.status)};
    if (response.status !== 200 || response.redirected) return {status:"unconfirmed",rate};
    const raw = await readJson(response);
    const [choice] = completion.parse(raw).choices;
    const result = choice.message.content;
    const metadata = {finish:choice.finish_reason,usage:normalize(raw.usage,!result),rate};
    // A validated completion can consume its entire allowance before emitting visible text.
    if (!result) return {...metadata,status:"failed",failure:"empty_response"};
    return {...metadata,status:"review",result};
  }
  try { return await Promise.race([exchange(), timeout]); }
  finally { signal.removeEventListener("abort",onAbort); }
}
