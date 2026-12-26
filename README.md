# Second Brain Dashboard

A source-available dashboard for personal knowledge management and human-controlled AI orchestration.

## Status

v0.2.0 is a **local simulation** with a German interface. Mock templates remain the default. Free-form jobs can also use the mock or a simulated Groq Chat Completions endpoint for `openai/gpt-oss-120b`. Neither adapter can send a model request. The additional spending budget is €0. No AI credentials, cloud accounts or external services are needed to run it.

The isolated loopback Worker has one shared demo identity. Anyone who can reach that process can act as that identity. Keep it on loopback. Use only synthetic or public test text. Do not enter credentials, personal information, internal notes or conversation histories. The pattern filter can miss sensitive data. Input, results and history persist in local SQLite. No automatic deletion is enabled.

## Run locally

Use Linux with Node.js 24 and npm. A fresh dependency installation needs registry access. Skip that step when the locked dependencies are already available.

```sh
npm ci --no-audit --no-fund
npm test
npm run dev
```

Open http://127.0.0.1:8787 when Wrangler is ready. Stop with Ctrl+C. Wrangler uses local SQLite under `.wrangler/dashboard`. Tests use separate generated `.wrangler/test-*` directories and loopback ports. Local databases persist until removed and are ignored by Git. Test directories can accumulate. Do not deploy the local configuration.

With Python 3, Playwright and /usr/bin/chromium already installed in the isolated environment, run the browser checks as well.

```sh
TEST_LOGIN_BROWSER=1 npm test
python3 test/dashboard_browser.py
```

The first command includes intercepted OAuth and a local Wrangler restart test. The second launches a separate temporary loopback Worker, restricts Chromium to that origin, exercises desktop and mobile layouts and writes synthetic screenshots to ignored `exports/`. Neither test requires access to a hosted Worker or any identity provider.

### Required before every deployment

Run the complete checks below in an isolated checkout with the original v0.1.0 Git object `c79b9a3a91e554c06919c53524929da3a86cfc3c` available. A failed or skipped check blocks release. Also test the migration on a copy before hosted use. Deployment requires separate approval.

```sh
TEST_LOGIN_BROWSER=1 TEST_ROLLBACK=1 npm test
python3 test/dashboard_browser.py
./node_modules/.bin/wrangler deploy --dry-run --config wrangler.jsonc
./node_modules/.bin/wrangler deploy --dry-run --config wrangler.local.jsonc
```

Without `TEST_ROLLBACK=1`, the runner explicitly marks the rollback test as skipped. With the flag it reads pinned files using `git show` into a temporary directory under `.wrangler/` and runs v1 → v2 → v1 → v2 against one isolated SQLite store. It checks creation, approval and execution after rollback, invalidation of legacy grants, and preservation of the newer journal on return. It never switches branches or fetches missing history.

## Try a job

1. Choose **Neuer Auftrag**. Keep the mock template or explicitly choose **Mock · Freitext** or **Groq · lokaler Test**. Free text accepts a local title of 1–80 Unicode code points and 1–2,000 UTF-8 bytes of instructions. Select a data class, output cap and test scenario.
2. Select **Auftrag erstellen**. Inspect the text, provider, model, attempt and reservation. A revision invalidates the previous grant and preserves the attempt count.
3. Choose **Freigeben** or **Ablehnen**. To run an approved job, select **Mock starten** or **Groq-Test einmal starten** separately. If a browser loses a response, reopen the job and inspect its state.
4. Review the result with **Annehmen** or **Verwerfen**. The Markdown download labels unreviewed output, quotes untrusted content, lists usage per attempt and shows UTC and Europe/Vienna times. Acceptance only records a decision. There is no external write.
5. Check **Ereignisse** and **Nutzung & Kosten**. Try a simulated rejection, rate limit or uncertain dispatch. Refresh manually for changes made in another tab.

## Architecture and safeguards

- Static Assets serves `public/` behind the Worker. `src/index.js` selects the local project and demo user. The separate preview uses the existing owner-bound `PreviewStore`. The two entries have different storage and authentication boundaries.
- `src/api.js` validates origin, media type, the 4,096-byte body limit including JSON escaping, UTF-8 and strict Zod contracts. The Worker supplies the actor. Lists return up to 25 entries. Free-text titles and prompts are omitted from event records.
- API failures return JSON from the Worker. The client checks status, media type and response shape. A missing overview panel shows unknown values. Missing usage or provider data blocks dependent actions. No automated POST retries. If an HTML 404 recurs at `/api/overview`, capture UTC, method, path without query, status, media type and version. Compare the active build SHA and routing separately. Keep bodies, cookies and header dumps out of diagnostics. The original hosted cause remains unknown.
- A single-use SHA-256 grant covers the exact task, actor, project, revision, scenario, classification, payload, model, rules, limits and next attempt. It expires after 15 minutes. Preview grants are bound to the session. Logout, rotation and edits invalidate them. Review has its own result-bound digest. Loopback approval is only a simulation of a personal decision.
- `src/store.js` rechecks the snapshot and actor in a synchronous SQLite transaction, consumes the grant and records dispatch, reservation and event together. Storage sync precedes the asynchronous adapter. Recovery marks interrupted attempts unconfirmed at restart or on access after 60 seconds. Ambiguous dispatch blocks further execution of that job. Failed and rate-limited attempts require a fresh approval. No fallback or automatic retry.
- The key filter checks token prefixes at word boundaries and bearer values with at least 20 token-like characters. Ordinary terms such as “Task-Verteilung” and “Bearer Token” are accepted. Long words can trigger false positives. Requiring a digit would let alphabetic credentials through, so the conservative threshold stays. This heuristic cannot guarantee detection of sensitive text.
- Schema v2 keeps the original four columns of both `approvals` and `attempts`. Separate tables hold open session bindings (`approval_session`), dispatch timestamps and measurements (`attempt_usage`), and quota state. Old grants without a session binding expire. Legacy mock reservations stay in their original table. Historical measurements remain unknown.
- During a rollback, run only original v0.1.0 templates. The v0.1.0 UI and ledger cannot interpret v0.2.0 free-text or Groq jobs. Preserve the database and journal and recheck all pending jobs when returning to v0.2.0. Test a migration on a copy before considering hosted use.
- The unpublished first v0.2.0 test build used incompatible five-column tables. Its disposable local databases are rejected. Keep those directories intact and use a fresh local persistence directory for corrected tests. Existing v0.1.0 stores follow the additive migration.
- `src/adapters/groq.js` models one non-streaming response with no tools. Only the instruction enters the message. A local function constructs fixture replies. Validation covers response size (64 KiB), timeout (30 s), model, finish reason, content, rate windows and usage. Reasoning text and raw responses are discarded. The registry exposes two local adapters. Live transport and model credentials are absent.

## Usage and cost boundaries

Opening a job refreshes usage even from the task or event list. If the read fails, approval and execution remain unavailable. A verified completion with empty, blank or null text counts as a failed attempt. Valid measurements, including reasoning tokens, stay in the journal. Missing content fields and malformed replies remain ambiguous. A further attempt requires a fresh approval and a separate start.

When a rate window lacks a reset time, the simulation uses 60 seconds for tokens per minute or 24 hours for requests per day, measured from the recorded update. The UI labels these estimates. Reads and restarts do not extend them. After expiry, the remaining allowance is unknown. A 429 without a usable wait or exhausted window requires inspection. No timer starts a job.

### Personal unlock

In an authenticated owner preview, open **Nutzung & Kosten → Sperre prüfen** and check the reason before choosing **Geprüft und entsperren**. The shared loopback identity has no unlock permission. The server requires a valid owner session, matching origin, CSRF token and explicit confirmation of the current hold. It rejects stale confirmations and in-flight attempts. In one SQLite transaction it records the actor, project, time, reason, hold timestamp and revoked grant count in `quota_audit`, clears the hold and invalidates pending Groq test grants. The usage page shows the latest entry. Budgets, attempts, reservations, cooldowns, uncertain dispatches and mock grants stay unchanged.

### Limits and reporting

Each simulation pool has a separate limit of 20 starts and 20,000 reserved tokens per UTC day. Each job allows two attempts. Mock templates retain their 256–2,000 token budgets. Free-text reservations use UTF-8 input bytes plus a 256-token format allowance plus 256 or 512 output tokens. This estimate is for simulation only. Groq tests permit one in-flight request and one start per 60 seconds, including across day boundaries.

`GET /api/usage` shows daily and monthly counters, a paginated attempt journal, and simulated request/day and token/minute windows. The test response provides synthetic input and output values. A missing total can be calculated from both components. Cached and reasoning counts are subsets. The UI distinguishes reservations, simulated usage, partial totals and unknown values. A missing usage record after success, an overrun, invalid provider access or an indeterminate 429 pause blocks further Groq tests pending inspection. Reservations remain charged on errors. Warnings begin at 70% and 90%, with server enforcement at the limit.

No billing or infrastructure counters are fetched. Real API organization usage, account subscriptions, credits, Workers, Durable Objects, SQL, builds and Workers AI stay unknown. Before any separately approved live integration, verify free-tier eligibility, data handling, quota headroom, token bounds, retention and a fail-closed authorization window. Local reservations cannot certify a provider bill.

Any future live transport must be injected only into `PreviewStore`, with a test proving isolation from loopback. Bind an explicit `temperature` to the approved payload and digest. Before every dispatch require valid UTC issue and expiry times spanning at most 24 hours. An overlong window must stay invalid as time passes. Test with a controlled clock and across redeployment. These conditions remain future work.

Zod is MIT licensed. Wrangler is a development dependency under MIT OR Apache-2.0. The lockfile also includes platform-specific development dependencies such as libvips with LGPL terms. Keep applicable third-party notices when redistributing components. No third-party binaries are checked in.

## GitHub OAuth preview candidate

At the preview compatibility date (2026-04-01), both GitHub requests require `fetch_redirect_error` for `redirect: "error"`. Keep redirects blocked. Without the flag, workerd throws before the token request can leave the Worker and the callback can return HTTP 503. The default test suite runs the real OAuth exchange code in workerd with a local substitute for GitHub. Run this check alongside the Chromium form test before deployment.

Only the successful login form uses `Referrer-Policy: same-origin`. Chromium can send `Origin: null` when submitting a form under `no-referrer`, which fails the strict origin check. Keep `no-referrer` on redirects, errors and callback responses.

The mandatory browser check submits the actual form through the in-memory Worker fixture, intercepts the GitHub redirect locally and exercises the owner unlock. It verifies the simulated callback's redirect status and destination, then loads the destination through a separate interception. Synthetic POST tests alone can miss browser-generated header changes.

The preview configuration uses `keep_vars` to preserve dashboard-managed text variables on Wrangler deploys. Review existing binding names and types before deployment. Worker secrets persist independently.

Use `npm run dev` for loopback development with `wrangler.local.jsonc`. Never deploy that local configuration. The default `wrangler.jsonc` selects `second-brain-dashboard-preview` and runs `src/preview.js`. This preview requires HTTPS at second-brain-dashboard-preview.ACCOUNT.workers.dev. The repository configuration disables both workers.dev and version URLs. Remote settings must be checked independently. Do not expose the loopback entry.

A static icon is public at GET /favicon.ico. The preview login page (GET /login), form submission (POST /auth/github/start) and exact GET /auth/github/callback are public. A dedicated GitHub OAuth App must have this exact callback on the fixed origin. Configure PREVIEW_SUBDOMAIN with the account label and GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET and GITHUB_OWNER_ID solely as preview Worker Secrets after separate approval. Use the independently verified numeric owner ID. The OAuth client ID is visible in the authorization URL by design. Never log queries, codes, cookies or tokens.

No scopes are requested. The token response must explicitly report an empty scope. Only GitHub's authenticated user endpoint is queried, then the token is discarded. Login uses one-time browser-bound state and PKCE S256. Forms and flows expire after five minutes. The shared demo limits creation to 30 steps per minute and 60 outstanding records. This can temporarily block owner login during abuse.

PreviewStore uses separate SQLite storage. Sessions use opaque Secure HttpOnly cookies, 30 minutes idle and eight hours absolute. POST requires a matching origin and a session-bound CSRF header for authenticated actions. Use Abmelden or Alle Sitzungen beenden to revoke access. GitHub revocation alone does not immediately end local sessions. A provider-specific subject hash binds the fixed demo user. No account linking is enabled.

Run npm test with synthetic identities only. Before any online use separately approve account setup, check Free limits and CPU, verify owner login, session revocation and denial on alternate URLs, assets, APIs and export. Keep the route disabled if verification or zero additional cost is uncertain.

## Planned direction

- A small cloud-hosted dashboard with a central task and result overview.
- GitHub sign-in initially, with securely linked additional identities such as Google planned.
- Additional providers behind the existing adapter boundary, subject to independent review of live transport and quotas.
- Explicit human approval before model requests and separate approval for proposed changes or writes.
- Clear task states, audit events, usage limits and reviewable Markdown exports.
- Separation between public application code and private knowledge, credentials and repository access.

Any future hosted runtime requires separate approval, quota measurements and security checks. Existing free-tier limits must be respected. Paid services, private repository access and automatic deployment remain outside this scope.

## Future: optional Discord connector and multi-user access

A future milestone may add Discord sign-in and secure account linking, plus an optional bot for submitting ideas and tasks, querying explicitly permitted AI and knowledge features, checking results, and reviewing or approving eligible actions. Only approved servers, channels, accounts and roles may participate. Dashboard-side project permissions, per-user limits and auditable approval policies apply regardless of the connector used. Removing a role or account link must revoke the corresponding access.

Discord is not part of the initial prototype. A bot installation, new identity provider, live model calls and approval integration require separate approval and security validation.

## Development

See [AGENTS.md](AGENTS.md) for development and security constraints and [CHANGELOG.md](CHANGELOG.md) for the recorded project history.

## License and attribution

Project-owned material is provided under the [PolyForm Noncommercial License 1.0.0](LICENSE). See [NOTICE](NOTICE) for required attribution and the original project URL. The license defines permitted purposes and exceptions. Third-party material retains its applicable licenses.

Original project: [suerion/second-brain-dashboard](https://github.com/suerion/second-brain-dashboard).
