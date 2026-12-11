# Roadmap
## M0: safe foundation (next)
TypeScript project, pinned toolchain, CLI doctor and dry-run, configuration validation, adapter interfaces (including separate Controller/Worker contracts), tests using mocks. Document actual startup commands.
## M1: issue intake and durable queue
Repository allowlist, identity/revision approval, polling, SQLite job lifecycle, duplicate suppression, recovery and one-worker concurrency; define atomic claim and attempt/lease contract. No coding execution yet.
## M2: workspace and Codex execution
Per-issue worktree/branch, safe argument-array spawning, isolated agent environment, timeout/cancel, redacted reports. Explicit manual approval; test with harmless fixture first.
## M3: verification and GitHub publishing
Trusted build/test hooks, draft PR, sanitized status comment, no merge. End-to-end test on disposable repository; verify access control.
## M3b: multi-PC Controller/Worker
Private authenticated REST transport, worker enrollment and capability registration, pull-based claims, heartbeats, centralized atomic queue, explicit dependency and capacity checks, stale attempt rejection and safe lease reconciliation. Validate with two separate workers claiming concurrently, separate branches/worktrees, Controller restart and Worker disconnect; confirm duplicate claims/publication are prevented. Run locally on one PC first, then verify two PCs on a private network. No automatic merge or public listener.
## M4: unattended local operation
Validated remote approval, service supervision, restart and failure reconciliation, budgets, revision-aware follow-up. Do not enable before security tests pass.
## M5: artifacts and extensions
Private videos/logs, project-specific scenario runner, additional agent adapters, optional Actions or messaging integration.
