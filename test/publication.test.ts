import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { Queue } from '../src/queue.ts'
import { git, runApproved } from '../src/execution.ts'
import { revision } from '../src/preview.ts'
import { captureTree } from '../src/snapshot.ts'
import { githubPublisher } from '../src/publisher.ts'
import { publish } from '../src/publication.ts'
import type { Issue } from '../src/adapters.ts'

const exec = promisify(execFile)
for (const scenario of ['success', 'workspace edited', 'lost comment response']) {
  test('disposable repository publication: ' + scenario, async t => {
    const dir = await mkdtemp(join(tmpdir(), 'anvil-m3-'))
    const checkout = join(dir, 'repo'), root = join(dir, 'trees')
    await mkdir(checkout)
    await mkdir(root)
    await git(checkout, ['init', '-b', 'main'])
    await writeFile(join(checkout, 'before'), 'original')
    await git(checkout, ['add', 'before'])
    await git(checkout, ['-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', 'commit', '-m', 'base'])
    const base = await git(checkout, ['rev-parse', 'HEAD'])
    const baseTree = await git(checkout, ['rev-parse', 'HEAD^{tree}'])
    const repository = 'example/disposable'
    const issue: Issue = { repository, number: 2, state: 'open', ready: true, title: 'fixture', body: 'private issue text',
      updatedAt: '2026-01-01', readyActorId: '12' }
    const target = { repository, number: 2, revision: revision(issue) }
    const config = { repositories: [repository], actorIds: ['12'], approvals: [] }
    const queue = new Queue(join(dir, 'anvil.sqlite'))
    t.after(async () => { queue.close(); await rm(dir, { recursive: true, force: true }) })
    const reader = { async list() { return [issue] } }
    await queue.poll(config, reader)
    const { branch } = await runApproved(config, queue, reader, { async run(_, workspace) {
      await rm(join(workspace, 'before'))
      await writeFile(join(workspace, 'after'), Buffer.from([0, 255, 66]))
      return { success: true }
    } }, target, { checkout, root, base }, new AbortController().signal)
    const workspace = join(root, branch)
    const { tree, digest } = await captureTree(workspace)
    if (process.env.ANVIL_TEST_IMAGE) {
      const file = join(dir, 'config.json'), hooks = join(dir, 'hooks.json')
      await writeFile(file, JSON.stringify(config))
      await writeFile(hooks, JSON.stringify([{ name: 'fixture', executable: '/usr/bin/test', args: ['-s', 'after'], timeoutSeconds: 15 }]))
      const result = await exec(process.execPath, ['src/cli.ts', 'verify', '--config', file, repository, '2', target.revision],
        { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, USERPROFILE: process.env.USERPROFILE,
          ANVIL_CHECKOUT: checkout, ANVIL_CHECKOUT_REPOSITORY: repository, ANVIL_WORKTREES: root,
          ANVIL_VERIFICATION_CONFIG: hooks, ANVIL_VERIFICATION_IMAGE: process.env.ANVIL_TEST_IMAGE } })
      assert.equal(JSON.parse(result.stdout).state, 'verified')
    } else {
      const claim = queue.claimVerification(target)!
      queue.finishVerification(String(claim.lease), 'verified', digest)
    }

    const calls: string[] = []
    const sha = 'a'.repeat(40)
    const url = 'https://github.com/' + repository + '/pull/3'
    const writer = githubPublisher('fixture', async (input, init) => {
      const path = new URL(String(input)).pathname.replace('/repos/' + repository, '')
      calls.push(path)
      const body = init?.body && JSON.parse(String(init.body))
      switch (path) {
        case '/user': return Response.json({ id: 12 })
        case '/git/ref/heads/main': return Response.json({ ref: 'refs/heads/main', object: { type: 'commit', sha: base } })
        case '/git/commits/' + base: return Response.json({ sha: base, tree: { sha: baseTree } })
        case '/git/blobs': {
          const bytes = Buffer.from(body.content, 'base64')
          assert.deepEqual(bytes, Buffer.from([0, 255, 66]))
          return Response.json({ sha: createHash('sha1').update('blob 3\0').update(bytes).digest('hex') })
        }
        case '/git/trees':
          assert.equal(body.base_tree, baseTree)
          assert.deepEqual(body.tree.map((f: any) => [f.path, !!f.sha]), [['after', true], ['before', false]])
          return Response.json({ sha: tree })
        case '/git/commits':
          assert.deepEqual(body.parents, [base])
          assert.equal(body.tree, tree)
          return Response.json({ sha, tree: { sha: tree }, parents: [{ sha: base }] })
        case '/git/refs':
          assert.deepEqual(body, { ref: 'refs/heads/' + branch, sha })
          return Response.json({ ref: body.ref, object: { sha } })
        case '/pulls':
          assert.equal(body.draft, true)
          assert.equal(body.base, 'main')
          assert.equal(body.head, branch)
          assert.ok(!body.body.includes(issue.body))
          return Response.json({ number: 3, html_url: url, draft: true, state: 'open',
            base: { ref: 'main', repo: { full_name: repository } }, head: { sha, ref: branch, repo: { full_name: repository } } })
        case '/issues/2/comments':
          if (!body) return Response.json([{ user: { id: 99 }, body: '<!-- anvil:' + branch + ' -->' }])
          assert.ok(body.body.includes(url))
          assert.ok(!body.body.includes(issue.body))
          if (scenario === 'lost comment response') throw new Error('lost response')
          return Response.json({ user: { id: 12 }, body: body.body })
        default: throw new Error('Unexpected request')
      }
    })
    const send = () => publish(config, queue, reader, writer, target, root, checkout, 'main')
    issue.ready = false
    await assert.rejects(send(), /approval/)
    issue.ready = true
    issue.body += ' edit'
    await assert.rejects(send(), /approval/)
    issue.body = 'private issue text'
    assert.deepEqual(calls, [])
    if (scenario === 'workspace edited') {
      await writeFile(join(workspace, 'after'), 'unverified')
      await assert.rejects(send(), /content changed/)
      assert.deepEqual(calls, ['/user'])
    } else if (scenario === 'lost comment response') {
      await assert.rejects(send(), /lost response/)
    } else {
      assert.deepEqual(await send(), { state: 'review', number: 3, url })
    }
    const writes = calls.filter(call => call !== '/user')
    await assert.rejects(send(), /unavailable/)
    assert.deepEqual(calls.filter(call => call !== '/user'), writes)
  })
}
