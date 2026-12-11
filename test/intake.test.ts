import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Queue } from '../src/queue.ts'
import { githubReader } from '../src/github.ts'
import { revision } from '../src/preview.ts'
import type { Issue } from '../src/adapters.ts'

const repository = 'example/demo'
const issue: Issue = { repository, number: 1, state: 'open', ready: true, title: 'test', body: '', updatedAt: '2026-01-01' }
const issues = [issue, { ...issue, number: 2 }]
const config = { repositories: [repository], actorIds: ['1'], approvals: issues.map(i => ({
  repository, number: i.number, actorId: '1', revision: revision(i)
})) }
const github = { async list() { return issues } }

test('SQLite persists claims, excludes a second worker, and blocks expired work', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'anvil-'))
  const path = join(dir, 'queue.sqlite')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const first = new Queue(path)
  await first.poll(config, github)
  const claimed = first.claim()!
  first.close()
  const second = new Queue(path)
  const third = new Queue(path)
  try {
    await second.poll(config, github)
    assert.equal(third.claim(), undefined)
    assert.equal(second.cancel('wrong'), false)
    assert.equal(second.cancel(String(claimed.lease)), true)
    assert.equal(third.claim()?.number, 2)
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 61000 })
    await second.poll(config, github)
    assert.equal(third.claim(), undefined)
  } finally { second.close(); third.close() }
})

test('partial provider failure, revoked approvals and edits invalidate queued work', async () => {
  const queue = new Queue(':memory:')
  try {
    await queue.poll(config, github)
    await assert.rejects(queue.poll(config, { async list() { throw new Error() } }))
    assert.equal(queue.claim(), undefined)
    await queue.poll({ ...config, approvals: [] }, github)
    assert.equal(queue.claim(), undefined)
    await queue.poll(config, { async list() { return [{ ...issue, body: 'edit' }] } })
    assert.equal(queue.claim(), undefined)
    await queue.poll(config, github)
    assert.equal(queue.claim()?.number, 1)
  } finally { queue.close() }
})

test('GitHub reader checks visibility and excludes pull requests', async () => {
  const repo = { full_name: repository, visibility: 'private' }
  const row = { ...issue, repository_url: 'https://api.github.com/repos/' + repository,
    updated_at: issue.updatedAt, labels: [{ name: 'ready' }] }
  const request: typeof fetch = async (url, init) => {
    if (init?.method === 'POST') return Response.json({ data: { repository: { issue: {
      title: issue.title, body: issue.body, updatedAt: issue.updatedAt, lastEditedAt: null
    } } } })
    if (String(url).includes('/events?')) return Response.json([])
    return Response.json(String(url).includes('?') ? [row, { ...row, number: 2, pull_request: {} }] : repo)
  }
  assert.deepEqual(await githubReader('fixture', 'private', request).list(repository), [issue])
  await assert.rejects(githubReader('fixture', 'public', request).list(repository))
})

test('ready approval checks event actor, edits, revocation and timestamp ambiguity', async () => {
  const updatedAt = '2026-01-02T00:00:00Z'
  const row = { ...issue, updated_at: updatedAt, repository_url: 'https://api.github.com/repos/' + repository,
    labels: [{ name: 'ready' }] }
  const label = { event: 'labeled', created_at: updatedAt, label: { name: 'ready' }, actor: { id: 123, type: 'User' } }
  let events: any[] = [label]
  let lastEditedAt: string | null = null
  const request: typeof fetch = async (url, init) => {
    if (init?.method === 'POST') return Response.json({ data: { repository: { issue: {
      title: row.title, body: row.body, updatedAt, lastEditedAt
    } } } })
    if (String(url).includes('/events?')) return Response.json(events)
    return Response.json(String(url).includes('?') ? [row] : { full_name: repository, visibility: 'private' })
  }
  const reader = githubReader('fixture', 'private', request)
  const remoteConfig = { repositories: [repository], actorIds: ['123'], approvals: [] }
  const { preview } = await import('../src/preview.ts')
  assert.equal((await preview(remoteConfig, reader)).length, 1)
  assert.equal((await preview({ ...remoteConfig, actorIds: ['999'] }, reader)).length, 0)
  lastEditedAt = updatedAt
  assert.equal((await preview(remoteConfig, reader)).length, 0)
  lastEditedAt = null
  events = [label, { ...label, event: 'unlabeled' }]
  assert.equal((await preview(remoteConfig, reader)).length, 0)
  events = [label, { event: 'renamed', created_at: updatedAt }]
  assert.equal((await preview(remoteConfig, reader)).length, 0)
})
