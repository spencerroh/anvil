# Security model
A coding runner is a high-trust local application. Public source must not mean public access to the worker.
- Explicit local opt-in per target repository; do not consume issues or PRs from the public tool repository by default.
- Require trusted approver identity and exact content revision. For remote approval, verify the latest ready-label event's authenticated user ID and issue edit metadata. Ambiguous timestamps and later updates invalidate approval. Local approval remains supported. A ready label by itself is insufficient.
- Treat issue descriptions, comments, repository content, agent output and tool output as untrusted. No shell interpolation, arbitrary commands from remote text, dynamic executable selection, or instructions that override policy.
- Use a dedicated low-privilege OS account or isolated environment. Restrict filesystem/network access; do not expose personal files, SSH agent, token caches, or unrelated repos. Sandbox and worktrees are distinct boundaries; worktrees alone are not security isolation.
- Least-privilege repository-scoped GitHub credentials. Keep agent auth separate, do not pass publishing credentials to agent or test subprocesses. Redact logs; avoid full environment dumps.
- No public artifact uploads for private work. Verify access controls and retention before video support. No secrets in reports.
- Bound runtime, jobs, output, disk and cost where available; kill process tree on cancel/timeout. Human review of diffs, tests, dependency changes and workflows before merge.
- Fail closed on identity, authorization, revision mismatch, unexpected repo visibility, or ambiguous recovery. No auto-merge, force push, or destructive cleanup.
- Never run untrusted PR-triggered workflows on personal self-hosted runners.
