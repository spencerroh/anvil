# Anvil

**Turn issues into code.**

A local-first, issue-driven development runner for coding agents. Anvil picks up explicitly approved GitHub issues, runs an agent in an isolated project workspace, executes configured verification, and returns a pull request and review evidence.

Status: design and bootstrap only. No executable implementation yet.

## Proposed first release
- Controller and Worker roles separated from the start; one local worker for initial validation, then multiple workers on separate PCs before unattended operation.
- One active job per worker by default; centralized queue, atomic claims, and worker-initiated polling over a private authenticated HTTP API for multi-PC use.
- GitHub issue polling and explicit authorization.
- Codex CLI adapter; future agents can implement the same interface.
- Isolated worktrees, bounded execution, test reports, draft PRs.
- Manual review and merge.

## Documentation
- [Requirements](docs/REQUIREMENTS.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Security model](docs/SECURITY.md)
- [Installation plan](docs/SETUP.md)
- [Roadmap](docs/ROADMAP.md)
- [Agent instructions](AGENTS.md)

No production credentials, private project names, or machine-specific paths belong in this repository. A software license has not yet been selected.
