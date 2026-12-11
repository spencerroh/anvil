import test from 'node:test'
import assert from 'node:assert/strict'
import { githubPublisher } from '../src/publisher.ts'

const repository = 'example/project'
const branch = 'anvil-2-546e7f79-c9b5-4041-b909-696266b936cd'
const pull = { number: 3, draft: true, html_url: 'https://github.com/example/project/pull/3',
  state: 'open', base: { ref: 'main', repo: { full_name: repository } },
  head: { sha: 'a'.repeat(40), ref: branch, repo: { full_name: repository } } }

test('publisher finds and creates draft pull requests using a fixed body', async () => {
  const calls: { url: string, init?: RequestInit }[] = []
  const request: typeof fetch = async (url, init) => {
    calls.push({ url: String(url), init })
    return Response.json(init?.method === 'POST' ? pull : [pull])
  }
  const publisher = githubPublisher('fixture-token', request)
  assert.equal((await publisher.findDraft(repository, branch))?.number, 3)
  assert.equal((await publisher.createDraft(repository, branch, 'main', 2, 'a'.repeat(40))).number, 3)
  const body = JSON.parse(String(calls[1].init?.body))
  assert.equal(body.draft, true)
  assert.equal(body.head, branch)
  assert.equal(body.base, 'main')
  assert.ok(!body.body.includes('fixture-token'))
  await assert.rejects(publisher.createDraft(repository, 'main', 'main', 2, 'a'.repeat(40)))
})

test('publisher rejects ambiguous, non-draft and unexpected results', async () => {
  let result: unknown = [pull, pull]
  const publisher = githubPublisher('fixture-token', async () => Response.json(result))
  await assert.rejects(publisher.findDraft(repository, branch), /Ambiguous/)
  result = [{ ...pull, draft: false }]
  await assert.rejects(publisher.findDraft(repository, branch), /Unexpected/)
  result = [{ ...pull, head: { ref: 'main', repo: { full_name: repository } } }]
  await assert.rejects(publisher.findDraft(repository, branch), /head/)
})
