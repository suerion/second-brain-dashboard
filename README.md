# Second Brain Dashboard

A source-available dashboard for personal knowledge management and human-controlled AI orchestration.

## Status

Version 0.1.0 is a local, German-language simulation. The dashboard accepts only predefined synthetic jobs. Anyone with local access can act as the same demo user. Keep it on loopback in an isolated environment. Never expose it publicly or enter credentials or private data.

## Run locally

Use Linux with Node.js 24 and npm. The package install needs registry access. No Cloudflare login, remote bindings or model account are needed.

```sh
npm ci --no-audit --no-fund
npm test
npm run dev
```

Open http://127.0.0.1:8787 when Wrangler is ready. Stop with Ctrl+C. Wrangler uses local SQLite under `.wrangler/dashboard`. Tests use separate generated `.wrangler/test-*` directories and loopback ports. Local databases persist until removed and are ignored by Git. Test directories can accumulate. Do not run deployment commands.

## Try a job

1. Choose **Neuer Auftrag**, a synthetic template, an outcome and a token budget.
2. Select **Auftrag erstellen**. Inspect the input, model, scenario and budget. Choose **Freigeben** or **Ablehnen**.
3. Choose **Mock starten** once. With **Erfolg**, inspect the output and select **Annehmen** or **Verwerfen**. **Markdown ↓** downloads the current result and its history, including a pending review if applicable.
4. Check **Ereignisse** and **Nutzung**. Try a simulated provider failure, rate limit or uncertain dispatch. Refresh to see changes made in another tab.

## Local architecture and limits

- Workers Static Assets serves `public/`. The Worker in `src/index.js` routes same-origin JSON requests to one SQLite Durable Object per fixed project and demo user. The loopback entry has no authentication. The fixed IDs provide no production isolation.
- `src/api.js` and Zod contracts validate actions independently of the UI. POST bodies are limited to 4,096 bytes. Lists return up to 25 entries per page.
- `src/policy.js` and `src/store.js` enforce approval and usage. SQLite holds users, tasks, approvals, attempts, daily usage and events. One approval lasts 15 minutes. Expiry is recorded on access. The SHA-256 digest covers user, project, job, version, input, template, scenario, provider, model, budget and attempt number.
- One synchronous transaction consumes approval, reserves the full budget and records dispatch. Storage sync precedes the local adapter. A simulation reserves 256 to 2,000 tokens per attempt (UI choices 500, 1,000 or 2,000). Limits are two attempts per job, 20 attempts and 20,000 reserved tokens per UTC day. Reservations include errors. These counters do not measure real usage or billing.
- `src/agent.js` uses only the local adapter in `src/adapters/` and synthetic fixtures. A failure or simulated 429 requires fresh manual approval for another attempt. The scenario stays fixed. An uncertain dispatch stays blocked. Initialization marks interrupted dispatches unconfirmed. No automatic retries or privileged tools exist.
- Review changes only the simulated decision. Export produces a Markdown download. No external writes, connectors or live model providers are configured.

Zod is MIT licensed. Wrangler is a development dependency under MIT OR Apache-2.0. The lockfile also includes platform-specific development dependencies such as libvips with LGPL terms. Keep applicable third-party notices when redistributing components. No third-party binaries are checked in.

## GitHub OAuth preview candidate

At the preview compatibility date (2026-04-01), both GitHub requests require `fetch_redirect_error` for `redirect: "error"`. Keep redirects blocked. Without the flag, workerd throws before the token request can leave the Worker and the callback can return HTTP 503. The default test suite runs the real OAuth exchange code in workerd with a local substitute for GitHub. Run this check alongside the Chromium form test before deployment.

Only the successful login form uses `Referrer-Policy: same-origin`. Chromium can send `Origin: null` when submitting a form under `no-referrer`, which fails the strict origin check. Keep `no-referrer` on redirects, errors and callback responses.

Before preview releases, run `TEST_LOGIN_BROWSER=1 npm test` in the isolated Linux environment with Python 3, Playwright and /usr/bin/chromium. This adds a browser test to the standard suite. It submits the actual form through the in-memory Worker fixture and intercepts the GitHub redirect locally. Synthetic POST tests alone can miss browser-generated header changes.

The preview configuration uses `keep_vars` to preserve dashboard-managed text variables on Wrangler deploys. Review existing binding names and types before deployment. Worker secrets persist independently.

Use `npm run dev` for loopback development with `wrangler.local.jsonc`. Never deploy that local configuration. The default `wrangler.jsonc` selects `second-brain-dashboard-preview` and runs `src/preview.js`. This preview requires HTTPS at second-brain-dashboard-preview.ACCOUNT.workers.dev. Both public routing and version URLs remain disabled. No deployment, automatic builds or Zero Trust setup. Do not expose the loopback entry.

Only the preview login page (GET /login), form submission (POST /auth/github/start) and exact GET /auth/github/callback are public. A dedicated GitHub OAuth App must have this exact callback on the fixed origin. Configure PREVIEW_SUBDOMAIN with the account label and GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET and GITHUB_OWNER_ID solely as preview Worker Secrets after separate approval. Use the independently verified numeric owner ID. The OAuth client ID is visible in the authorization URL by design. Never log queries, codes, cookies or tokens.

No scopes are requested. The token response must explicitly report an empty scope. Only GitHub's authenticated user endpoint is queried, then the token is discarded. Login uses one-time browser-bound state and PKCE S256. Forms and flows expire after five minutes. The shared demo limits creation to 30 steps per minute and 60 outstanding records. This can temporarily block owner login during abuse.

PreviewStore uses separate SQLite storage. Sessions use opaque Secure HttpOnly cookies, 30 minutes idle and eight hours absolute. POST requires a matching origin and a session-bound CSRF header for authenticated actions. Use Abmelden or Alle Sitzungen beenden to revoke access. GitHub revocation alone does not immediately end local sessions. A provider-specific subject hash binds the fixed demo user. No account linking is enabled.

Run npm test with synthetic identities only. Before any online use separately approve account setup, check Free limits and CPU, verify owner login, session revocation and denial on alternate URLs, assets, APIs and export. Keep the route disabled if verification or zero additional cost is uncertain.

## Planned direction

- A small cloud-hosted dashboard with a central task and result overview.
- GitHub sign-in initially, with securely linked additional identities such as Google planned.
- Provider-independent model adapters, with an initially simulated model and later optional Groq integration.
- Explicit human approval before model requests and separate approval for proposed changes or writes.
- Clear task states, audit events, usage limits and reviewable Markdown exports.
- Separation between public application code and private knowledge, credentials and repository access.

Any future hosted runtime requires separate approval, quota measurements and security checks. Existing free-tier limits must be respected. No paid services, private repository access or automated deployment are enabled by this repository initialization.

## Future: optional Discord connector and multi-user access

A future milestone may add Discord sign-in and secure account linking, plus an optional bot for submitting ideas and tasks, querying explicitly permitted AI and knowledge features, checking results, and reviewing or approving eligible actions. Only approved servers, channels, accounts and roles may participate. Dashboard-side project permissions, per-user limits and auditable approval policies apply regardless of the connector used. Removing a role or account link must revoke the corresponding access.

Discord is not part of the initial prototype. A bot installation, new identity provider, live model calls and approval integration require separate approval and security validation.

## Development

See [AGENTS.md](AGENTS.md) for development and security constraints and [CHANGELOG.md](CHANGELOG.md) for the recorded project history.

## License and attribution

Project-owned material is provided under the [PolyForm Noncommercial License 1.0.0](LICENSE). See [NOTICE](NOTICE) for required attribution and the original project URL. The license defines permitted purposes and exceptions. Third-party material retains its applicable licenses.

Original project: [suerion/second-brain-dashboard](https://github.com/suerion/second-brain-dashboard).
