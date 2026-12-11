import type { TreeChange } from './snapshot.ts'

export interface DraftPullRequest {
  number: number
  url: string
}

export interface Publisher {
  prepare(repository: string, branch: string, baseBranch: string, base: string, tree: string,
    issue: number, changes: TreeChange[]): Promise<string>
  createBranch(repository: string, branch: string, sha: string): Promise<void>
  actor(): Promise<number>
  findDraft(repository: string, branch: string): Promise<DraftPullRequest | undefined>
  createDraft(repository: string, branch: string, base: string, issueNumber: number, sha: string): Promise<DraftPullRequest>
  ensureStatusComment(repository: string, branch: string, issueNumber: number, pr: DraftPullRequest, actorId: number): Promise<void>
}

export function githubPublisher(token: string, request: typeof fetch = fetch): Publisher {
  if (!token) throw new Error('Publishing credential is required')

  async function api(path: string, method = 'GET', body?: object) {
    const response = await request('https://api.github.com/' + (path === '/user' ? 'user' : 'repos/' + path), {
      method, redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: {
        authorization: 'Bearer ' + token,
        accept: 'application/vnd.github+json',
        'content-type': 'application/json'
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    })
    if (!response.ok) throw new Error('GitHub publishing request failed')
    return response.json()
  }

  function validate(repository: string, branch: string) {
    if (!/^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9._-]*$/.test(repository)
      || !/^anvil-[1-9][0-9]*-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(branch))
      throw new Error('Invalid repository or task branch')
  }

  function parse(repository: string, value: any): DraftPullRequest {
    const url = value?.html_url
    if (!Number.isSafeInteger(value?.number) || value.number < 1 || value.draft !== true
      || typeof url !== 'string' || url !== `https://github.com/${repository}/pull/${value.number}`)
      throw new Error('Unexpected pull request response')
    return { number: value.number, url }
  }

  return {
    async actor() {
      const user = await api('/user')
      if (!Number.isSafeInteger(user.id) || user.id < 1) throw new Error('Invalid publishing identity')
      return user.id
    },
    async prepare(repository, branch, baseBranch, base, tree, issue, changes) {
      validate(repository, branch)
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/.test(baseBranch)
        || baseBranch.split('/').some(part => !part || part.startsWith('.') || part.includes('..'))
        || !/^[0-9a-f]{40}$/.test(base) || !/^[0-9a-f]{40}$/.test(tree))
        throw new Error('Invalid base or tree')
      const ref = await api(repository + '/git/ref/heads/' + baseBranch)
      if (ref.ref !== 'refs/heads/' + baseBranch || ref.object?.type !== 'commit' || ref.object.sha !== base)
        throw new Error('Remote base changed')
      const parent = await api(repository + '/git/commits/' + base)
      if (parent.sha !== base || !/^[0-9a-f]{40}$/.test(parent.tree?.sha)) throw new Error('Invalid base commit')
      for (const change of changes) {
        if (change.sha !== null) {
          const blob = await api(repository + '/git/blobs', 'POST', { content: change.content, encoding: 'base64' })
          if (blob.sha !== change.sha) throw new Error('Blob mismatch')
        }
      }
      const built = await api(repository + '/git/trees', 'POST', { base_tree: parent.tree.sha,
        tree: changes.map(({ path, mode, sha }) => ({ path, mode, type: 'blob', sha })) })
      if (built.sha !== tree) throw new Error('Published tree differs from verified tree')
      const commit = await api(repository + '/git/commits', 'POST', {
        message: 'Verified changes for issue #' + issue, tree, parents: [base] })
      if (!/^[0-9a-f]{40}$/.test(commit.sha) || commit.tree?.sha !== tree
        || commit.parents?.length !== 1 || commit.parents[0].sha !== base) throw new Error('Unexpected commit')
      return commit.sha
    },
    async createBranch(repository, branch, sha) {
      validate(repository, branch)
      const ref = 'refs/heads/' + branch
      const created = await api(repository + '/git/refs', 'POST', { ref, sha })
      if (created.ref !== ref || created.object?.sha !== sha) throw new Error('Unexpected branch')
    },
    async findDraft(repository, branch) {
      validate(repository, branch)
      const owner = repository.split('/')[0]
      const result = await api(repository + '/pulls?state=open&head=' + encodeURIComponent(owner + ':' + branch)
        + '&per_page=100')
      if (!Array.isArray(result) || result.length > 1) throw new Error('Ambiguous pull request state')
      if (result.length === 0) return undefined
      if (result[0].head?.ref !== branch || result[0].head?.repo?.full_name?.toLowerCase() !== repository)
        throw new Error('Unexpected pull request head')
      return parse(repository, result[0])
    },
    async createDraft(repository, branch, base, issueNumber, sha) {
      validate(repository, branch)
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/.test(base) || base.includes('..')
        || !Number.isSafeInteger(issueNumber) || issueNumber < 1)
        throw new Error('Invalid pull request target')
      const result = await api(repository + '/pulls', 'POST', {
        title: `Anvil changes for issue #${issueNumber}`,
        body: `Proposed changes for issue #${issueNumber}. All configured verification hooks passed. Human review is required.`,
        head: branch, base, draft: true
      })
      if (result.state !== 'open' || result.base?.ref !== base || result.base?.repo?.full_name?.toLowerCase() !== repository
        || result.head?.sha !== sha || result.head?.ref !== branch || result.head?.repo?.full_name?.toLowerCase() !== repository)
        throw new Error('Unexpected pull request head')
      return parse(repository, result)
    },
    async ensureStatusComment(repository, branch, issueNumber, pr, actorId) {
      validate(repository, branch)
      if (!Number.isSafeInteger(issueNumber) || issueNumber < 1 || !Number.isSafeInteger(actorId) || actorId < 1
        || !Number.isSafeInteger(pr.number) || pr.number < 1
        || pr.url !== `https://github.com/${repository}/pull/${pr.number}`)
        throw new Error('Invalid status comment target')
      const marker = `<!-- anvil:${branch} -->`
      const body = marker + '\nAll configured verification hooks passed. Draft PR: ' + pr.url
      for (let page = 1; page <= 100; page++) {
        const comments = await api(repository + '/issues/' + issueNumber + '/comments?per_page=100&page=' + page)
        if (!Array.isArray(comments)) throw new Error('Invalid comments response')
        if (comments.some(comment => comment.user?.id === actorId && comment.body === body)) return
        if (comments.length < 100) {
          const posted = await api(repository + '/issues/' + issueNumber + '/comments', 'POST', { body })
          if (posted.user?.id !== actorId || posted.body !== body) throw new Error('Unexpected status comment')
          return
        }
      }
      throw new Error('Comment scan limit exceeded')
    }
  }
}
