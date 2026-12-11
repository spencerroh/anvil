# Requirements
## Goal
Allow an operator to submit development tasks via GitHub from another device while a configured home/development PC performs coding and verification.
## MVP
- Local CLI/worker using periodic GitHub polling; no inbound server.
- Explicit repository and approved actor allowlists; open issues only, ready state, immutable approved issue revision.
- Durable job identity, one active job per worker, no duplicate execution after restart.
- Per-job branch and clean worktree; Codex adapter; bounded execution and cancellation.
- Project-defined test/build hooks from trusted local configuration, not issue text.
- Draft PR, sanitized test summary, status comment; human review/merge.
- Dry-run, manual start/stop, redacted logs, failure reporting.
## Later
Issue comment revisions and agent session resume with new approval; more agent adapters; dependency scheduling; optional GitHub Actions integration; rendered video and private artifact upload; optional messenger notifications.
## Non-goals
Remote arbitrary shell, auto-merge, autonomous operation on unknown repositories, public exposure of private outputs, building a new coding model.
