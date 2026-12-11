# Run the M0 CLI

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

Use lowercase owner/repository names and numeric GitHub actor IDs encoded as strings. Each local approval contains a configured `repository`, positive issue `number`, configured approver `actorId` and a lowercase SHA-256 `revision`. The preview hashes the UTF-8 JSON array of repository, number, update timestamp, title and body. Keep this file under the operator's control. Invalid configuration exits with status 1.

The CLI's mock provider returns zero issues. The test fixture supplies open, edited, closed and unapproved issues to exercise eligibility. Live intake and durable queueing start in M1.
