# Security model
A coding runner is a high-trust local application. Public source must not mean public access to the worker.
- Explicit local opt-in per target repository; do not consume issues or PRs from the public tool repository by default.
- Require trusted approver identity and exact content revision. A ready label alone is insufficient; issue edits invalidate approval. For MVP, local approval is acceptable; remote approval must be verified via authenticated provider metadata or a signed mechanism before unattended mode is enabled.
- Treat issue descriptions, comments, repository content, agent output and tool output as untrusted. No shell interpolation, arbitrary commands from remote text, dynamic executable selection, or instructions that override policy.
- Use a dedicated low-privilege OS account or isolated environment. Restrict filesystem/network access; do not expose personal files, SSH agent, token caches, or unrelated repos. Sandbox and worktrees are distinct boundaries; worktrees alone are not security isolation.
- Least-privilege repository-scoped GitHub credentials. Keep agent auth separate, do not pass publishing credentials to agent or test subprocesses. Redact logs; avoid full environment dumps.
- No public artifact uploads for private work. Verify access controls and retention before video support. No secrets in reports.
- Bound runtime, jobs, output, disk and cost where available; kill process tree on cancel/timeout. Human review of diffs, tests, dependency changes and workflows before merge.
- Fail closed on identity, authorization, revision mismatch, unexpected repo visibility, or ambiguous recovery. No auto-merge, force push, or destructive cleanup.
- Never run untrusted PR-triggered workflows on personal self-hosted runners.

## Multi-worker boundary
- Private Controller endpoint only, authenticated TLS connections, unique revocable per-worker credentials, explicit worker enrollment and per-repository/capability authorization. Workers initiate all connections; no inbound Worker listener or public webhook.
- Authenticate worker identity independently from GitHub approver identity. A worker registration, heartbeat or claim never constitutes development approval. Validate all request fields; remote messages must not select arbitrary executables, shell commands, filesystem paths or credentials.
- Bind every claim, heartbeat, result and publication authorization to a job revision and attempt/lease token. Reject stale attempts; on loss of connectivity stop execution within the lease deadline, fail closed on publishing, and reconcile before retry. Do not expose Controller database or agent/publishing secrets to other workers.
- Concurrency tests must cover simultaneous claims, duplicate reports, lease expiry, network partition, Controller restart and approval revision changes; verify no duplicate PR or unauthorized publication.
