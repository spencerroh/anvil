# Requirements
## Goal
Allow an operator to submit development tasks via GitHub from another device while a configured home/development PC performs coding and verification.
## MVP
- Local-first Controller polls GitHub; Worker requests jobs from Controller. Initial single-PC mode uses the same role boundaries without requiring a network listener. No public inbound server.
- Explicit repository and approved actor allowlists; open issues only, ready state, immutable approved issue revision.
- Durable job identity, one active job per worker by default, no duplicate execution after restart.
- Before unattended operation, support at least two independently configured workers on separate PCs, each initiating registration, heartbeat, job claim and status reporting over a private authenticated REST API.
- Controller owns the durable queue and atomic claims; match jobs to worker capabilities, enforce explicit dependencies, and isolate workspaces and branches. Concurrent jobs on the same repository are allowed only when independently eligible.
- Lease expiry marks work uncertain; reconcile or confirm termination before reassignment. Reject stale worker attempts and make publishing idempotent. No approval bypass for parallel jobs.
- Per-job branch and clean worktree; Codex adapter; bounded execution and cancellation.
- Project-defined test/build hooks from trusted local configuration, not issue text.
- Draft PR, sanitized test summary, status comment; human review/merge.
- Dry-run, manual start/stop, redacted logs, failure reporting.
## Later
Issue comment revisions and agent session resume with new approval; more agent adapters; dependency scheduling; optional GitHub Actions integration; rendered video and private artifact upload; optional messenger notifications.
## Non-goals
Remote arbitrary shell, auto-merge, autonomous operation on unknown repositories, public exposure of private outputs, building a new coding model.
