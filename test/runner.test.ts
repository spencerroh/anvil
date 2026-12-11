import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { parseConfig } from '../src/config.ts'
import { preview, revision } from '../src/preview.ts'
import type { Issue } from '../src/adapters.ts'

const issue: Issue = { repository: 'example/demo', number: 7, title: 'Fixture', body: 'sample',
  state: 'open', ready: true, updatedAt: '2026-01-01T00:00:00Z' }
const approval = { repository: issue.repository, number: 7, actorId: '123', revision: revision(issue) }
const config = parseConfig({ repositories: [issue.repository], actorIds: ['123'], approvals: [approval] })

test('mock provider returns only the open, ready, locally approved revision', async () => {
  const eligible = await preview(config, { async list(repo) {
    assert.equal(repo, issue.repository)
    return [issue, { ...issue, body: 'edited' }, { ...issue, updatedAt: 'later' },
      { ...issue, repository: 'example/other' }, { ...issue, number: 8 },
      { ...issue, state: 'closed' }, { ...issue, ready: false }]
  } })
  assert.deepEqual(eligible, [{ repository: issue.repository, number: 7, revision: approval.revision }])
})

test('missing approval denies a ready issue', async () => {
  assert.deepEqual(await preview({ ...config, approvals: [] }, { async list() { return [issue] } }), [])
})

test('invalid approval and unknown settings fail closed', () => {
  for (const bad of [{ ...config, actorIds: [] }, { ...config, repositories: [] },
    { ...config, approvals: [{ ...approval, revision: '*' }] }, { ...config, execute: true }, null]) {
    assert.throws(() => parseConfig(bad))
  }
})

test('CLI defaults to dry-run and recovers after a config error', () => {
  const cli = (...args: string[]) => spawnSync(process.execPath, ['src/cli.ts', ...args], { encoding: 'utf8' })
  assert.equal(cli('doctor', '--config', 'package.json').status, 1)
  assert.equal(cli('execute').status, 1)
  assert.equal(cli('doctor').status, 0)
  assert.deepEqual(JSON.parse(cli().stdout), { mode: 'dry-run', provider: 'mock', eligible: [] })
})
