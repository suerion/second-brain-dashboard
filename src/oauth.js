export const callback = "/auth/github/callback";
const encode = bytes => btoa(String.fromCharCode(...bytes))
  .replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
export const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));
export async function hash(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return encode(new Uint8Array(digest));
}

export function previewOrigin(env) {
  const label = env.PREVIEW_SUBDOMAIN;
  if (![label, env.GITHUB_CLIENT_ID, env.GITHUB_CLIENT_SECRET, env.GITHUB_OWNER_ID]
    .every(v => typeof v === "string" && v.length && !/\s/.test(v))) return null;
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label) ||
      !/^[1-9]\d*$/.test(env.GITHUB_OWNER_ID) ||
      !Number.isSafeInteger(Number(env.GITHUB_OWNER_ID))) return null;
  return "https://second-brain-dashboard-preview." + label + ".workers.dev";
}

export async function authorizeURL(env, origin, state, verifier) {
  const url = new URL("https://github.com/login/oauth/authorize");
  url.search = new URLSearchParams({
    client_id: env.GITHUB_CLIENT_ID, redirect_uri: origin + callback,
    scope: "", state, code_challenge_method: "S256",
    code_challenge: await hash(verifier), allow_signup: "false"
  });
  return url.href;
}

export async function verifyOwner(env, origin, code, verifier) {
  const options = () => ({ redirect: "error", signal: AbortSignal.timeout(8000) });
  const result = await fetch("https://github.com/login/oauth/access_token", {
    ...options(), method: "POST", headers: { Accept: "application/json" },
    body: new URLSearchParams({
      client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET,
      code, redirect_uri: origin + callback, code_verifier: verifier
    })
  });
  if (result.status !== 200) return false;
  const token = await result.json();
  if (token.error || token.scope !== "" || token.token_type?.toLowerCase() !== "bearer" ||
      typeof token.access_token !== "string" || !/^\S+$/.test(token.access_token)) return false;
  const profile = await fetch("https://api.github.com/user", {
    ...options(), headers: {
      "User-Agent": "second-brain-dashboard-preview", Accept: "application/vnd.github+json",
      Authorization: "Bearer " + token.access_token
    }
  });
  if (profile.status !== 200 || profile.headers.get("x-oauth-scopes")?.trim()) return false;
  const { id } = await profile.json();
  return Number.isSafeInteger(id) && id > 0 && String(id) === env.GITHUB_OWNER_ID;
}
