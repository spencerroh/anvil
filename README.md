# Anvil

**Turn issues into code.**

A local-first, issue-driven development runner for coding agents. Anvil picks up explicitly approved GitHub issues, runs an agent in an isolated project workspace, executes configured verification, and returns a pull request and review evidence.

The local CLI defaults to dry-run. Operators can poll configured repositories into a SQLite queue and manually run one approved revision in a dedicated worktree. Operators can then verify the changes with trusted hooks and publish the verified tree for review in a GitHub draft PR. See the [setup guide](docs/SETUP.md) for container requirements and validation status.

## Proposed first release
- One local worker, one active job, multiple configured repositories.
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
