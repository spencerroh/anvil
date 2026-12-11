import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { git, runApproved } from '../src/execution.ts'
import { Queue } from '../src/queue.ts'
import { revision } from '../src/preview.ts'
import type { Issue } from '../src/adapters.ts'

test('manual execution binds a live approved revision to a fresh worktree', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'anvil-fixture-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const checkout = join(dir, 'checkout')
  const root = join(dir, 'trees')
  await mkdir(checkout)
  await mkdir(root)
  await git(checkout, ['init'])
  await writeFile(join(checkout, 'hello.txt'), 'original')
  await git(checkout, ['add', 'hello.txt'])
  await git(checkout, ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-m', 'fixture'])
  const base = await git(checkout, ['rev-parse', 'HEAD'])
  const settings = { checkout, root, base }
  const issue: Issue = { repository: 'fixture/demo', number: 1, title: 'hello', body: 'write greeting',
    state: 'open', ready: true, updatedAt: 'now' }
  const target = { repository: issue.repository, number: issue.number, revision: revision(issue) }
  const config = { repositories: [issue.repository], actorIds: ['1'], approvals: [{ ...target, actorId: '1' }] }
  const queue = new Queue(':memory:')
  t.after(() => queue.close())
  const github = { async list() { return [issue] } }
  const agent = { async run(input: Issue, workspace: string) {
    assert.deepEqual(input, issue)
    await writeFile(join(workspace, 'hello.txt'), 'hello')
    return { success: true }
  } }
  const signal = new AbortController().signal
  await queue.poll(config, github)
  await assert.rejects(runApproved(config, queue, { async list() { return [{ ...issue, body: 'edited' }] } },
    agent, target, settings, signal), /approval/)
  const report = await runApproved(config, queue, github, agent, target, settings, signal)
  assert.equal(report.state, 'verifying')
  assert.equal(await readFile(join(root, report.branch, 'hello.txt'), 'utf8'), 'hello')
  assert.equal(await readFile(join(checkout, 'hello.txt'), 'utf8'), 'original')
  await assert.rejects(runApproved(config, queue, github, agent, target, settings, signal), /unavailable/)
  for (const scenario of ['cancel', 'failed', 'cleanup-error']) {
    const next = { ...issue, number: issue.number + config.approvals.length }
    const job = { repository: next.repository, number: next.number, revision: revision(next) }
    config.approvals.push({ ...job, actorId: '1' })
    const source = { async list() { return [next] } }
    await queue.poll(config, source)
    const controller = new AbortController()
    const execution = runApproved(config, queue, source, { async run() {
      if (scenario === 'cancel') controller.abort()
      if (scenario === 'cleanup-error') throw new Error('cleanup uncertain')
      return { success: false }
    } }, job, settings, controller.signal)
    if (scenario === 'cleanup-error') await assert.rejects(execution, /cleanup uncertain/)
    else assert.equal((await execution).state, scenario === 'cancel' ? 'cancelled' : 'failed')
    await queue.poll(config, source)
    assert.equal(queue.claim(job), undefined)
  }
})
