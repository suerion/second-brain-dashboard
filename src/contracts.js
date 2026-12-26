import { z } from "zod";
import { templates, scenarios } from "./fixtures.js";

export const bytes = text => new TextEncoder().encode(text).length;
// Avoid matching the end of words such as "Task-Verteilung" or "Risk-Assessment".
const key = /(?<![\p{L}\p{N}])(?:gsk_|gh[pousr]_|github_pat_|sk-)[\w-]{8,}/iu;
const bearer = /(?<![\p{L}\p{N}])bearer\s+[a-z0-9._~+\/-]{20,}/iu;
const assignment = /(?:-----BEGIN [\w ]*PRIVATE KEY|(?:api[_ -]?key|password|passwort|secret|access[_ -]?token)\s*[:=])/iu;
const text = z.string().trim().min(1).refine(s => s.isWellFormed() &&
  !/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(s) &&
  !key.test(s) && !bearer.test(s) && !assignment.test(s));
const scenario = z.enum(Object.keys(scenarios));
const template = z.strictObject({
  template: z.int().min(0).max(templates.length - 1), scenario,
  budget: z.int().min(256).max(2000)
});
const fields = {
  title: text.refine(s => !s.includes("\n") && [...s].length <= 80),
  input: text.refine(s => bytes(s) <= 2000),
  classification: z.enum(["synthetic", "public"]),
  output: z.union([z.literal(256), z.literal(512)]), scenario
};
const draft = z.strictObject({ ...fields, provider: z.enum(["mock", "groq"]) });
const digest = z.hash("sha256");
export const schemas = {
  unlock: z.strictObject({
    confirmed: z.literal(true), blockedAt: z.int().nonnegative(), previous: z.int().nonnegative()
  }),
  create: z.union([template, draft]),
  revise: draft.extend({ digest }),
  approval: z.strictObject({ digest, accept: z.boolean() }),
  run: z.strictObject({ digest }),
  review: z.strictObject({ digest, accept: z.boolean() })
};
