import { z } from "zod";
import { templates, scenarios } from "./fixtures.js";
export const schemas = {
  create: z.strictObject({
    template: z.int().min(0).max(templates.length - 1),
    scenario: z.enum(Object.keys(scenarios)),
    budget: z.int().min(256).max(2e3)
  }),
  approval: z.strictObject({ digest: z.hash("sha256"), accept: z.boolean() }),
  run: z.strictObject({ digest: z.hash("sha256") }),
  review: z.strictObject({ accept: z.boolean() })
};
