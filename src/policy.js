export const identity = { user: "demo-01", project: "sandbox" };
export const limits = { calls: 20, tokens: 20_000, attempts: 2, ttl: 15 * 60 * 1000 };
export class Problem extends Error {
  constructor(message, status = 409) {
    super(message);
    this.status = status;
  }
}
export function check(ok, message = "Aktion nicht zulässig", status) {
  if (!ok) throw new Problem(message, status);
}
export function authorize(t, action) {
  check(t.user === identity.user && t.project === identity.project, "Zugriff verweigert", 403);
  const allowed = { revise: ["pending", "approved", "expired", "failed", "limited"], approval: ["pending", "failed", "limited", "expired"], run: ["approved"], review: ["review"] };
  check(allowed[action]?.includes(t.status));
  if (action !== "review") check(t.count < limits.attempts, "Versuchslimit erreicht");
}
export function reserve(t, grant, digest, usage, now) {
  authorize(t, "run");
  check(grant && !grant.used && grant.digest === digest && grant.expires > now, "Freigabe ungültig");
  check(usage.calls < limits.calls && usage.tokens + t.budget <= limits.tokens, "Tageslimit erreicht", 429);
}
export const day = (now) => new Date(now).toISOString().slice(0, 10);

// No production capability is available, even when the process has environment variables.
export const loopback = Object.freeze({...identity, session:"loopback", valid:()=>true});
export function verify(actor, task) {
  check(actor?.user === identity.user && actor.project === identity.project &&
    actor.session && typeof actor.valid === "function" && actor.valid(), "Sitzung ungültig", 401);
  if (task) check(task.user === actor.user && task.project === actor.project,
    "Zugriff verweigert",403);
}
