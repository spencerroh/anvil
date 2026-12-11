# Architecture (proposed)
Controller: GitHub adapter -> polling/authorization -> durable queue -> scheduler.
Worker: claim -> workspace manager -> agent adapter -> verification -> result reporting -> scoped publisher.
- GitHub adapter reads issues, authorized approval metadata and repository state; publishes comments and draft PRs. Use a scoped authenticated client.
- Policy checks repository, actor, issue state, exact approved content hash, quotas and local enablement. Validate identity via provider data, never comment text.
- Queue persists repo+issue+revision key, lease and state; atomic claim, lease recovery, explicit reconciliation before retry. Initial validation uses one worker and one active task; multi-PC validation adds multiple workers with one active task each by default.
- Workspace creates a dedicated Git worktree at a recorded trusted base SHA, fixed generated branch name, validated path; refuse unexpected dirty or changed state.
- Agent adapter receives structured request and workspace, returns execution report. Codex CLI first; verify installed CLI options and authentication locally. Use supported sandbox and no interactive permission bypass.
- Verification executes only preconfigured executable+argument arrays with timeout, bounded output, known cwd and restricted environment. Do not execute agent-generated hooks automatically. Review dependencies and scripts before running untrusted changes; isolate builds.
- Publisher pushes only task branch and opens draft PR; no writes to default branch, no merge; comments contain sanitized report and links.
- SQLite job state and structured redacted logs outside source repo. Persist stages for recovery and idempotent publishing.
## Controller and Worker
- Controller is the sole owner of job state, authorization, scheduling and durable SQLite storage. Run one Controller; do not share a SQLite file across network drives or independently poll GitHub from each Worker.
- Worker is an outbound client: register with a stable identity and authenticated credential, advertise OS/tool versions/capabilities (e.g. Unity), heartbeat, poll for an eligible job, acknowledge claim, report stages and submit bounded results. No Worker-side listening port or arbitrary command endpoint.
- Initial local mode may use an in-process adapter; preserve the same role contracts. Multi-PC mode uses a versioned HTTP REST API over TLS on a private LAN/VPN. Controller endpoint and credentials are locally configured; no public exposure or automatic discovery.
- Controller transactionally claims a repo+issue+approved-revision job and issues a unique attempt/lease token. Match required capabilities and repository allowlists; enforce explicit predecessor completion, per-worker capacity and repository concurrency policy. Independent jobs may run in parallel with separate worktrees and task branches; dependencies require confirmed human merge unless explicitly configured otherwise.
- Heartbeats renew a bounded lease. Lost connectivity stops new work and causes the worker to halt active execution after its bounded lease deadline; expired attempts enter reconciliation, not automatic reassignment. Reject stale tokens for state updates and publishing. Confirm prior execution has stopped and reconcile branch/PR state before retry; never assume an offline worker is dead.
- Worker returns sanitized results; Controller authorizes publication only for the current attempt and approved revision. Use scoped publishing credentials isolated from the agent and idempotent branch/PR reconciliation. Never auto-merge.
- Run Controller and one Worker on the first laptop initially; a second laptop runs only Worker and connects to the Controller. Controller downtime pauses new claims. Additional workers use the same protocol.
## Job states
discovered -> awaiting approval -> queued -> running -> verifying -> review
Terminal/exception: blocked, failed, cancelled. Done only after confirmed human merge. Labels are UI projections, not authority.
## Configuration
Local untracked repository mappings, explicit trusted hooks, actor IDs, limits, workspace root, artifact policy; secrets through secure local auth. No real config in source.
