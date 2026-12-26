# Changelog

All completed, approved project changes are recorded here. Planned work is not listed as implemented.

## Unreleased

### 2026-12-26 | v0.2.0 second review corrections

- Added an owner-only, session- and CSRF-checked unlock for simulated Groq holds in src/{api,contracts,preview,store,usage}.js. Confirmation, audit and invalidation of pending grants are atomic. Usage charges and time limits survive an unlock.
- Updated src/adapters/groq.js and src/usage.js to charge confirmed empty completions as failures with their valid usage and bound missing reset times from the recorded update. No automatic retries.
- Updated public/{app,usage}.js and src/export.js for personal confirmation, refreshed job budgets, singular attempt counts and normalized accents in filenames. Kept the conservative bearer filter despite possible false positives.
- Expanded test/{oauth,store,v2}.test.js and test/{dashboard,login}_browser.py. Documented mandatory rollback checks in README.md. All 89 tests passed with Chromium and local SQLite rollback enabled. A separate run without the rollback flag reported the expected skip. Desktop and mobile checks and both Wrangler dry runs passed.
- Simulation only. The hosted overview error remains unresolved. Live transport isolation, explicit sampling settings and a bounded authorization window still require separate implementation and review. No deployment.

### 2026-12-26 | v0.2.0 first review corrections

- Fixed ordinary words matching key fragments in src/contracts.js. Titles and instructions now accept “Task-Verteilung”, “Risk-Assessment”, “Disk-Speicherkonzepte” and “Was ist ein Bearer Token”. Tests retain rejection of synthetic key patterns and long bearer credentials.
- Kept the v0.1.0 four-column inserts compatible in src/store.js and src/usage.js. Moved pending session bindings into approval_session and read dispatch times from attempt_usage. Expire unbound approvals and reconcile attempts marked unconfirmed by v0.1.0 without resending. The original unpublished v0.2.0 test layout needs a fresh test directory.
- Added regression coverage in test/v2.test.js and test/store.test.js. Documented rollback scope in README.md. Reproduced both column-count failures and the false-positive filter before correction. All 77 tests passed with Chromium and the pinned v0.1.0 Worker enabled, including a local v1 → v2 → v1 → v2 SQLite round trip. The separate dashboard browser run and both Wrangler dry runs passed.
- Scope remains simulation only. Before live use, review provider lock recovery, empty completions with usage, missing reset times, transport isolation and time-limited authorization. The hosted overview error remains unverified. No deployment.

### 2026-12-26 | v0.2.0 local simulation and review candidate

- Updated README.md and package metadata. No dependency or license changes. The default mock still supports all templates and scenarios. Added free-form mock jobs and a local Groq Chat Completions fixture for openai/gpt-oss-120b. Live model dispatch is unavailable.
- Updated public/{index.html,app.js,styles.css} and added public/{client,usage}.js. Isolated failed panels, handled malformed API responses and allowed manual read-only recovery after the reported HTML 404. Added a version header, local login styles and icon in src/{preview,router}.js.
- Updated src/{api,contracts,policy,sessions,agent,store}.js and src/adapters/registry.js. Bound grants to a session, revision and payload, reviewed results by digest, and preserved the two-step start with atomic reservation. Added src/adapters/groq.js and src/usage.js for simulated replies, additive SQLite migration, separate counters and quota checks. Revised src/export.js for safe Markdown, source, times and decision status.
- Updated test/{agent,oauth,store}.test.js and test/login_browser.py. Added test/v2.test.js and test/dashboard_browser.py. All 70 Node tests passed with the Chromium login check enabled. Separate desktop and mobile checks and both local Wrangler dry runs passed. Real local SQLite retained the mock and Groq fixture results after restart. Each eight-way start produced one accepted dispatch.
- The cause of the original hosted overview 404 remains unverified. No deployment, real inference, billing check, remote migration or live OAuth test was performed for this version. Retention and any live integration require separate approval.

### 2026-12-26 | OAuth callback runtime compatibility

- Enabled `fetch_redirect_error` in wrangler.jsonc after a reported HTTP 503 following GitHub authorization. Documented this recurring compatibility issue in README.md.
- Added test/oauth-runtime.test.js. Before the fix, native workerd fetch threw an invalid redirect error in verifyOwner. With the flag, the simulated exchange accepted the owner and rejected another ID. Node fetch mocks alone missed this failure.
- All 49 tests passed with Chromium enabled. Wrangler dry-run passed. Live callback verification remains pending.

### 2026-12-26 | Recurring browser form failure during OAuth sign-in

- A previously encountered browser form issue recurred at POST /auth/github/start. Chromium reproduced HTTP 403 before the fix. The original tests supplied Origin themselves.
- Updated src/preview.js to use same-origin only on successful login pages. Kept strict Origin and CSRF checks. Added coverage in test/oauth.test.js and test/login_browser.py and documented the release check in README.md.
- Both new checks failed before the fix. All 48 tests passed afterward, including Chromium with a simulated GitHub destination and rejection of null and foreign origins. Wrangler dry-run passed. Hosted sign-in still needs verification.

### 2026-12-26 | Preserve preview variables

- Enabled `keep_vars` in wrangler.jsonc to preserve dashboard-managed text variables during deployment. Updated README.md and CHANGELOG.md.
- All 46 tests passed. Verified both URL flags remain disabled and `keep_vars` is enabled. Wrangler 4.177.0 dry-run bundled the preview with STORE (PreviewStore) and ASSETS.
- No deployment. Hosted variable retention and OAuth sign-in remain unverified.

### 2026-12-25 | Wrangler configuration for v0.1.0

- Codex moved wrangler.preview.jsonc to wrangler.jsonc so the default name matches the OAuth Worker. Moved loopback settings to wrangler.local.jsonc and updated package.json, test/store.test.js, test/oauth.test.js and README.md. Both configurations keep public and version URLs disabled.
- All 46 tests passed. Local Wrangler with the default configuration denied /, /app.js and /api/tasks with HTTP 403 without configuration secrets. The first port was occupied, so the check ran on a free loopback port. Cloudflare Builds detection and hosted login remain unverified. No deployment.

### 2026-12-25 | Owner-only GitHub OAuth preview candidate

- Codex replaced the unpublished Access experiment with a separate GitHub OAuth entry to avoid Zero Trust enrollment. No extra dependencies. The preview has no enabled public routes.
- Added src/{oauth,preview,router,sessions}.js, wrangler.preview.jsonc and test/oauth.test.js. Updated src/index.js, public/{index.html,app.js}, test/api.test.js, README.md and CHANGELOG.md.
- 45 of 45 Node tests passed. Includes local Wrangler mock persistence and concurrency. The preview tests used synthetic GitHub responses and Node SQLite for PKCE, state, duplicate callbacks, owner ID, scope rejection, expiry, CSRF, protected export and session revocation including a pending callback.
- Open checks include the live OAuth exchange, actual browser cookies, preview runtime integration, abuse controls and Free CPU limits. No live credentials, app registration, deployment or provider integrations enabled.

### 2026-12-25 | 0.1.0 local mock prototype (AI-0004)

- Responsible AI: Codex. The owner approved local implementation and validation from `64af8af` with 22 new files and two documentation updates. The goal was to exercise human-controlled orchestration with synthetic fixtures before considering integrations.
- Added responsive German UI, local API, SQLite storage, single-use approvals, mock outcomes, review, history, Markdown download and simulated quotas. No publication or deployment.
- Added `package.json`, `package-lock.json`, `wrangler.jsonc`, `public/{index.html,styles.css,app.js}`, `src/{index,api,contracts,policy,store,agent,export,fixtures}.js`, `src/adapters/{registry,mock}.js` and `test/{contracts,policy,agent,store,api,export}.test.js`. Updated `README.md` and `CHANGELOG.md`. License, attribution and development instructions retained.

#### Validation in isolated Linux environment

- Node 24.22.3, Zod 4.6.7 and Wrangler 4.177.0. Initial 28 tests passed. Final `npm test` passed 29 of 29 with no skips, cancellations or failures. Several checks share a test. Browser checks ran separately.
- T01–T13 and T19–T22 covered strict synthetic inputs, size limits, identity and project overrides, missing, expired, changed, rejected and reused approvals, invalid transitions, exact quota boundaries and UTC date change. Expiry and date boundaries used controlled values.
- T14–T18 and T23–T25 used real local Wrangler SQLite. Eight concurrent approvals yielded one success and seven HTTP 409 responses. Eight concurrent starts yielded the same split. One attempt and 500 reserved tokens persisted with the reviewed result and ordered history across restart. Replaying the start failed. Failure and simulated rate limit required fresh approval. Unconfirmed dispatch rejected another approval.
- Two additional approved jobs survived a second restart and competed for the final 1,000 tokens. One succeeded, one received HTTP 429 with approval intact and zero attempts. Final usage was 15 attempts and 20,000 tokens.
- T26 forced a SQLite trigger failure after reservation using Node SQLite. Approval, job and budget rolled back. A separate simulated interruption before adapter execution recovered as unconfirmed with one reservation. These fault injections used Node, not an actual workerd process crash.
- T27–T29 checked invalid routes, methods, origins and body sizes, plus zero fetch calls in the mock adapter.
- T30–T36 ran in headless Chromium at 1366×800 and 360×800. The first navigation check timed out because decorative symbols changed accessible names. Explicit labels fixed it. Both widths then passed creation, approval, execution, result acceptance or rejection respectively, history navigation, usage increment, Markdown download, keyboard opening and Escape, and horizontal overflow checks. A synthetic HTML response intercepted by the browser appeared as text. No external browser requests or page errors were observed in the final checks. Browser checks were ad hoc and are not part of npm test.
- T37 checked the license and required notice. No actual provider calls or paid resources were used.

#### Limits and open items

Local simulation only. No live authentication, multi-user isolation, account linking, Discord, private sources or write integration. No physical phone, full accessibility audit, production CPU, free-tier quota or real network delivery testing. No automatic retention cleanup. Reassess security, licensing and free-tier limits before any future separately approved distribution or hosted use.


### 2026-12-25 | Future Discord connector requirements

- Project: Second Brain Dashboard. Responsible AI: ChatGPT.
- Approval: project owner confirmed the future-only Discord extension.
- Documented optional Discord account linking, bot interactions, ideas and task submissions, permitted AI queries, status, role-based and project-scoped permissions, and eligible approvals.
- Added security boundaries for verified interactions, current roles, identity linking, revocation, per-user usage limits and independent sensitive-action approvals.
- Reason: preserve an extensible connector and authorization design without expanding the initial mock prototype.
- Affected files: `README.md` ([a53661e](https://github.com/suerion/second-brain-dashboard/commit/a53661ef2d04b4378e226602f017c88e799e65c7)), `AGENTS.md` ([0f143db](https://github.com/suerion/second-brain-dashboard/commit/0f143db0920e5651bad19cdc47268cc392953baa)), `CHANGELOG.md`.
- Validation: both documentation files were read back from main and matched their intended content. No runtime tests apply.
- Open: implement only after separate approval and security review. No bot, new provider, credentials, permissions, API calls or deployment were added.

### 2026-12-25 | Repository initialization

- Project: Second Brain Dashboard.
- Responsible AI: ChatGPT.
- Approval: repository foundation and the six initial files explicitly approved by the project owner.
- Added the standard PolyForm Noncommercial License 1.0.0 and required copyright and original-project notice.
- Added public project overview, development and security instructions, and exclusions for local credentials and generated files.
- Added this changelog to establish traceable change tracking.
- Reason: establish the public source-code repository and its licensing, security and development boundaries before implementation.
- Validation: the five preceding files were read back from `main` and their contents matched the approved initialization package. No application exists yet, so no runtime tests were run.

#### File references

- `LICENSE`: [9dddc80](https://github.com/suerion/second-brain-dashboard/commit/9dddc80e25ce352a7431470f15142d6b2b99319d)
- `NOTICE`: [e1f12e1](https://github.com/suerion/second-brain-dashboard/commit/e1f12e16b079f172c9c000371ba5f45e0a4859ef)
- `README.md`: [6e5cf6e](https://github.com/suerion/second-brain-dashboard/commit/6e5cf6e20e1f75adc4192eeba75de68be3b0f457)
- `AGENTS.md`: [eeb9f6a](https://github.com/suerion/second-brain-dashboard/commit/eeb9f6a0db6d6f7709793f63fd5adcb18c60baba)
- `.gitignore`: [f9330ea](https://github.com/suerion/second-brain-dashboard/commit/f9330eaf4e668f71258c556c014acfcd52ec79a0)
- `CHANGELOG.md`: initial project record.

#### Open items

- Implement and test a mock-only prototype with synthetic data after separate approval.
- Confirm concrete authentication, account linking, durable approval state and runtime configuration before enabling any live integrations.
- No live model calls, credentials, private repository connections or deployment were added.
