# Run the local CLI

Use Node.js 24.14.0 and npm 11.9.0. Node runs the TypeScript sources directly using built-in type stripping. From the project root, run

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run anvil -- doctor
npm run anvil -- dry-run
```

These commands were verified on Windows using `npm.cmd`. Installation succeeded and all four tests passed. Doctor reported Node 24.14.0, zero configured repositories and the mock provider. Dry-run returned an empty eligible list. Omitting the command also selects dry-run.

To validate a local configuration, save this JSON outside the checkout and pass its path using `npm run anvil -- doctor --config PATH`.

```json
{
  "repositories": [],
  "actorIds": [],
  "approvals": []
}
```

Use lowercase owner/repository names and trusted approvers' numeric GitHub actor IDs encoded as strings. The preview hashes the UTF-8 JSON array of repository, number, update timestamp, title and body. Local approvals remain supported. Each contains a configured `repository`, positive issue `number`, configured `actorId` and lowercase SHA-256 `revision`. Keep this file under the operator's control. Invalid configuration exits with status 1.

## Opt in to issue intake

Place the config in a dedicated operator-controlled directory outside the checkout. Each worker uses a separate directory. Anvil creates `anvil.sqlite` beside the config. Populate `repositories` and `actorIds` first, leaving approvals empty.

Supply a repository-scoped read-only token with Issues and Metadata access through `ANVIL_GITHUB_TOKEN`. Set `ANVIL_EXPECTED_VISIBILITY` to the expected GitHub visibility for every configured repository (public, private or internal). Run a single scan with

```sh
npm run anvil -- poll-once --config PATH
```

A configured approver can review an issue on GitHub and add the `ready` label. Anvil verifies the latest label event and its actor against `actorIds`, checks the issue's edit metadata, and queues the matching revision. If the issue changes or the label is removed, remove and reapply the label after reviewing the new content. GitHub timestamps have one-second precision. Edits in the same second as approval are ambiguous and require relabeling. Any later issue update, including a comment or other metadata change, also requires relabeling. Label changes and comments do not themselves execute jobs.

For periodic scans, use `poll` in place of `poll-once`. The worker reloads configuration each cycle and waits 60 seconds between scans. Ctrl+C stops polling. On a scan error the CLI exits and pending jobs from earlier scans become inactive. Correct the problem and restart polling. The `run` command rechecks the approval and exact revision immediately before claiming a job.

Queue identity includes repository, issue number and revision. Only one job can hold a running lease per database. An expired running lease is blocked on the next scan or claim and requires operator investigation before further claims. M1 exposes polling through the CLI. Claims are exercised through the queue API in tests. Coding execution starts in M2.

M1 verification on Windows used `npm.cmd test`. All seven tests passed, including SQLite reopen, competing claims, expired leases, failed scans, revoked approvals, changed issues and mocked GitHub visibility checks. The GitHub adapter was tested with simulated responses.

## Manually run one approved job

After polling, use a trusted clean checkout and an operator-owned worktree parent outside that checkout. Configure these variables in the operator session.

| Variable | Value |
| --- | --- |
| ANVIL_CHECKOUT_REPOSITORY | The configured owner/repository mapped to this checkout |
| ANVIL_CHECKOUT | Absolute path of the trusted checkout with operator-reviewed local Git configuration |
| ANVIL_BASE_SHA | Exact 40-character commit at its HEAD |
| ANVIL_WORKTREES | Existing, dedicated worktree parent on a volume with a disk quota |
| ANVIL_IMAGE | Local Linux image ID including the sha256 prefix |
| ANVIL_OPENAI_MODEL | Optional model ID available to your ChatGPT account. Omit to use the Codex default |
| ANVIL_MODEL_NETWORK | Docker bridge with outbound HTTPS access for ChatGPT authentication and Codex. Defaults to bridge |

Use ChatGPT-managed automation for trusted private projects. Use a trusted Linux image with a Codex version supporting permission profiles, CA certificates, GNU env and timeout. Prepare /var/lib/anvil-codex in the image owned by UID 1000 with mode 0700 so a new Docker volume inherits those permissions. UID 1000 also needs write access to the job worktree. Configure outbound filtering at the network boundary.

Sign in once on the worker with the same ChatGPT account and workspace you normally use. In PowerShell, with ANVIL_IMAGE set, run

```powershell
docker run --rm -it --pull=never --user 1000:1000 --env HOME=/tmp --env CODEX_HOME=/var/lib/anvil-codex --mount type=volume,source=anvil-chatgpt,target=/var/lib/anvil-codex --entrypoint codex $env:ANVIL_IMAGE -c 'cli_auth_credentials_store="file"' login --device-auth
```

Complete device authorization in your browser. The named volume keeps the worker's own refreshable session. Protect it as a credential. The runner selects ChatGPT-only authentication and denies agent shell access to this directory. Jobs share the signed-in account's Codex allowance and applicable credit settings. [OpenAI authentication](https://developers.openai.com/codex/auth/)

```sh
npm run anvil -- run --config PATH OWNER/REPO NUMBER REVISION
```

The command rechecks local approval and current GitHub issue content, claims the exact queued job, records its branch and base, and creates a fresh worktree. The container receives issue text on stdin. It has a five-minute deadline. Ctrl+C requests cancellation and container removal. Success advances the job to verifying. A failed exit or confirmed cancellation is terminal. An uncertain agent or cleanup error blocks further claims until the operator investigates. Worktrees are retained for inspection.

M2 verification used `npm.cmd test` on Windows. On Docker Desktop 28.2.2, Codex CLI 0.177.1 authenticated with ChatGPT and the adapter created the requested file in a temporary workspace. The supplied Docker seccomp profile is based on the Moby 28.2.2 default and additionally permits namespace and mount syscalls needed by bubblewrap. Container capabilities are dropped.

On that container setup, a direct `codex sandbox` test attempted one-byte reads of the credential file via its normal path, a symbolic link, `/proc/self/root`, `/proc/1/root` and visible process-root paths. Each read was denied. This checks those specific paths with the tested Docker and Codex versions. It does not establish isolation against every possible process or filesystem attack.

## Verify and publish an approved revision

The manual `verify --config PATH OWNER/REPO NUMBER REVISION` command claims a job in the verifying state. Set `ANVIL_CHECKOUT_REPOSITORY` and `ANVIL_WORKTREES` as for execution, `ANVIL_VERIFICATION_IMAGE` to a trusted local image ID, and `ANVIL_VERIFICATION_CONFIG` to an absolute path to an operator-controlled JSON file outside the worktrees. The file contains a nonempty array of hooks, each with `name`, absolute container `executable`, string-array `args`, and `timeoutSeconds` from 1 to 900. Configure these hooks once on the worker. Each hook runs in a separate network-disabled container with no publishing credentials. Output is discarded and the CLI reports only hook names and statuses.

The worktree and its operator-reviewed Git configuration determine which files Git will publish. Anvil records the base commit and the Git tree digest across verification. Ignored files stay local. Verification fails if a hook changes the publishable tree. Jobs verified before tree snapshots were introduced can run verification again.

Set `ANVIL_BASE_BRANCH` to the intended GitHub base branch. Its tip must still equal the recorded base commit. Supply `ANVIL_PUBLISH_TOKEN` to the local publisher as a fine-grained user token for the single target repository with Contents, Pull requests and Issues read/write access. The read token and expected visibility used during intake are also required. The GitHub credentials stay outside the agent and hook containers. Configure the target repository's Actions triggers and runners for untrusted task branches before enabling publishing.

```sh
npm run anvil -- verify --config PATH OWNER/REPO NUMBER REVISION
npm run anvil -- publish --config PATH OWNER/REPO NUMBER REVISION
```

Publishing checks the current approval again, uploads changed Git objects, checks their hashes against the verified tree, and creates a new task branch at the recorded commit. The PR targets the configured base in draft state. The issue comment contains a fixed verification summary and the PR link. Success stores the PR number and URL in SQLite and advances the job to `review`. A repeated invocation cannot claim the job. A publication error after claim blocks the worker. Inspect the publication record, remote branch, PR and comment before operator reconciliation. M4 covers unattended recovery.

The disposable repository test uses a mock agent and GitHub transport. To exercise the real verification CLI, set `ANVIL_TEST_IMAGE` to the full ID of a local Linux image with GNU timeout and /usr/bin/test, then run `npm.cmd test`. The Windows run used Docker Desktop, real Git worktrees and SQLite. It covered publishing binary additions and deletions, changed or revoked approvals, post-verification edits and a lost comment response.
