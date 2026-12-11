# Architecture (proposed)
GitHub adapter -> polling/authorization -> durable queue -> workspace manager -> agent adapter -> verification -> publisher.
- GitHub adapter reads issues, authorized approval metadata and repository state; publishes comments and draft PRs. Use a scoped authenticated client.
- Policy checks repository, actor, issue state, exact approved content hash, quotas and local enablement. Validate identity via provider data, never comment text.
- Queue persists repo+issue+revision key, lease and state; atomic claim, lease recovery, explicit reconciliation before retry. MVP single worker and one active task.
- Workspace creates a dedicated Git worktree at a recorded trusted base SHA, fixed generated branch name, validated path; refuse unexpected dirty or changed state.
- Agent adapter receives structured request and workspace, returns execution report. Codex CLI first; verify installed CLI options and authentication locally. Use supported sandbox and no interactive permission bypass.
- Verification executes only preconfigured executable+argument arrays with timeout, bounded output, known cwd and restricted environment. Do not execute agent-generated hooks automatically. Review dependencies and scripts before running untrusted changes; isolate builds.
- Publisher pushes only task branch and opens draft PR; no writes to default branch, no merge; comments contain sanitized report and links.
- SQLite job state and structured redacted logs outside source repo. Persist stages for recovery and idempotent publishing.
## Job states
discovered -> awaiting approval -> queued -> running -> verifying -> review
Terminal/exception: blocked, failed, cancelled. Done only after confirmed human merge. Labels are UI projections, not authority.
## Configuration
Local untracked repository mappings, explicit trusted hooks, actor IDs, limits, workspace root, artifact policy; secrets through secure local auth. No real config in source.
