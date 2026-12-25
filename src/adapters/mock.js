import { templates } from "../fixtures.js";
export function simulate({ scenario, template }) {
  if (scenario !== "success") return { status: scenario };
  return { status: "review", result: templates[template][2] };
}
