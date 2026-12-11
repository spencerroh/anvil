# Roadmap
## M0: safe foundation (complete)
TypeScript project, pinned toolchain, CLI doctor and dry-run, configuration validation, adapter interfaces, tests using mocks. Document actual startup commands.
## M1: issue intake and durable queue (next)
Repository allowlist, identity/revision approval, polling, SQLite job lifecycle, duplicate suppression, recovery and one-worker concurrency. No coding execution yet.
## M2: workspace and Codex execution
Per-issue worktree/branch, safe argument-array spawning, isolated agent environment, timeout/cancel, redacted reports. Explicit manual approval; test with harmless fixture first.
## M3: verification and GitHub publishing
Trusted build/test hooks, draft PR, sanitized status comment, no merge. End-to-end test on disposable repository; verify access control.
## M4: unattended local operation
Validated remote approval, service supervision, restart and failure reconciliation, budgets, revision-aware follow-up. Do not enable before security tests pass.
## M5: artifacts and extensions
Private videos/logs, project-specific scenario runner, additional agent adapters, optional Actions or messaging integration.
