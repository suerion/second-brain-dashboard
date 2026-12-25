# Second Brain Dashboard

A source-available dashboard for personal knowledge management and human-controlled AI orchestration.

## Status

Project initialization. No application, live authentication, model integration or deployment is included yet.

## Planned direction

- A small cloud-hosted dashboard with a central task and result overview.
- GitHub sign-in initially, with securely linked additional identities such as Google planned.
- Provider-independent model adapters, with an initially simulated model and later optional Groq integration.
- Explicit human approval before model requests and separate approval for proposed changes or writes.
- Clear task states, audit events, usage limits and reviewable Markdown exports.
- Separation between public application code and private knowledge, credentials and repository access.

The initial prototype will use synthetic or public data only. The planned runtime is Cloudflare Workers with SQLite-backed Durable Objects, subject to quota and security checks. Existing free-tier limits must be respected. No paid services, private repository access or automated deployment are enabled by this repository initialization.

## Future: optional Discord connector and multi-user access

A future milestone may add Discord sign-in and secure account linking, plus an optional bot for submitting ideas and tasks, querying explicitly permitted AI and knowledge features, checking results, and reviewing or approving eligible actions. Only approved servers, channels, accounts and roles may participate. Dashboard-side project permissions, per-user limits and auditable approval policies apply regardless of the connector used. Removing a role or account link must revoke the corresponding access.

Discord is not part of the initial prototype. A bot installation, new identity provider, live model calls and approval integration require separate approval and security validation.

## Development

See [AGENTS.md](AGENTS.md) for development and security constraints and [CHANGELOG.md](CHANGELOG.md) for the recorded project history.

## License and attribution

Project-owned material is provided under the [PolyForm Noncommercial License 1.0.0](LICENSE). See [NOTICE](NOTICE) for required attribution and the original project URL. The license defines permitted purposes and exceptions. Third-party material retains its applicable licenses.

Original project: [suerion/second-brain-dashboard](https://github.com/suerion/second-brain-dashboard).
