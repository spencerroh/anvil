import test from 'node:test'
import assert from 'node:assert/strict'
import { parseHooks } from '../src/verification.ts'
import { Queue } from '../src/queue.ts'
import { revision } from '../src/preview.ts'
import type { Issue } from '../src/adapters.ts'

test('verification configuration rejects shell interpolation and unbounded hooks', () => {
  const valid = { name: 'smoke', executable: '/usr/bin/git', args: ['diff', '--check'], timeoutSeconds: 60 }
  assert.deepEqual(parseHooks([valid]), [valid])
  for (const bad of [{ ...valid, executable: '../git' }, { ...valid, args: ['a\0b'] },
    { ...valid, timeoutSeconds: 0 }, { ...valid, timeoutSeconds: 901 }, { ...valid, extra: true }]) {
    assert.throws(() => parseHooks([bad]))
  }
  assert.throws(() => parseHooks([valid, valid]))
})

test('verification claims exclude other workers and expired work blocks', async t => {
  const issue: Issue = { repository: 'example/demo', number: 1, title: 'test', body: '',
    state: 'open', ready: true, updatedAt: '2026-01-01' }
  const target = { repository: issue.repository, number: 1, revision: revision(issue) }
  const config = { repositories: [issue.repository], actorIds: ['1'], approvals: [{ ...target, actorId: '1' }] }
  const queue = new Queue(':memory:')
  t.after(() => queue.close())
  await queue.poll(config, { async list() { return [issue] } })
  const agent = queue.claim(target)!
  queue.recordWorkspace(String(agent.lease), 'anvil-1-fixture', 'a'.repeat(40))
  queue.finish(String(agent.lease), 'verifying')
  const verification = queue.claimVerification(target)!
  assert.equal(queue.claimVerification(target), undefined)
  assert.equal(queue.claim(), undefined)
  queue.finishVerification(String(verification.lease), 'verified', 'a'.repeat(64))
  assert.equal(queue.claimVerification(target), undefined)
  const publication = queue.claimPublication(target)!
  assert.equal(queue.claimPublication(target), undefined)
  assert.throws(() => queue.recordPublication(String(publication.lease), 'invalid'))
  queue.recordPublication(String(publication.lease), 'b'.repeat(40))
  queue.finishPublication(String(publication.lease), { number: 4, url: 'https://github.com/example/demo/pull/4' })
  assert.equal(queue.claimPublication(target), undefined)
})
