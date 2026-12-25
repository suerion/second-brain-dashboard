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

## Development

See [AGENTS.md](AGENTS.md) for development and security constraints and [CHANGELOG.md](CHANGELOG.md) for the recorded project history.

## License and attribution

Project-owned material is provided under the [PolyForm Noncommercial License 1.0.0](LICENSE). See [NOTICE](NOTICE) for required attribution and the original project URL. The license defines permitted purposes and exceptions. Third-party material retains its applicable licenses.

Original project: [suerion/second-brain-dashboard](https://github.com/suerion/second-brain-dashboard).
