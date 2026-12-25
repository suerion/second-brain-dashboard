# Changelog

All completed, approved project changes are recorded here. Planned work is not listed as implemented.

## Unreleased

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
