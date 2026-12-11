import type { GitHubAdapter, Issue } from './adapters.ts'

export function githubReader(token: string, visibility: string, request = fetch): GitHubAdapter {
  if (!token || !['public', 'private', 'internal'].includes(visibility)) {
    throw new Error('Set ANVIL_GITHUB_TOKEN and ANVIL_EXPECTED_VISIBILITY')
  }
  async function get(path: string) {
    const response = await request('https://api.github.com/repos/' + path, {
      headers: { authorization: 'Bearer ' + token, accept: 'application/vnd.github+json' },
      redirect: 'error', signal: AbortSignal.timeout(15000)
    })
    if (!response.ok) throw new Error('GitHub read failed')
    return response.json()
  }
  async function lastEdit(repository: string, number: number) {
    const [owner, name] = repository.split('/')
    const response = await request('https://api.github.com/graphql', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { authorization: 'Bearer ' + token, accept: 'application/vnd.github+json',
        'content-type': 'application/json' },
      body: JSON.stringify({ query: 'query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){issue(number:$number){title body updatedAt lastEditedAt}}}',
        variables: { owner, name, number } })
    })
    if (!response.ok) throw new Error('GitHub read failed')
    const data = await response.json()
    if (data.errors || !data.data?.repository?.issue) throw new Error('Cannot verify issue edit history')
    return data.data.repository.issue
  }
  async function approval(repository: string, row: any) {
    const events = []
    for (let page = 1; page <= 100; page++) {
      const batch = await get(repository + '/issues/' + row.number + '/events?per_page=100&page=' + page)
      if (!Array.isArray(batch)) throw new Error('Invalid issue events')
      events.push(...batch)
      if (batch.length < 100) break
      if (page === 100) throw new Error('Issue event scan limit exceeded')
    }
    const changes = events.filter(event => ['labeled', 'unlabeled'].includes(event.event) && event.label?.name === 'ready')
    const label = changes.at(-1)
    if (!label || label.event !== 'labeled' || label.actor?.type !== 'User'
      || !Number.isSafeInteger(label.actor.id) || label.actor.id < 1
      || !Number.isFinite(Date.parse(label.created_at)) || row.updated_at !== label.created_at) return undefined
    const edited = await lastEdit(repository, row.number)
    if (edited.title !== row.title || edited.body !== (row.body ?? '') || edited.updatedAt !== row.updated_at
      || (edited.lastEditedAt !== null && (typeof edited.lastEditedAt !== 'string'
        || !Number.isFinite(Date.parse(edited.lastEditedAt)) || edited.lastEditedAt >= label.created_at))
      || events.some(event => event.event === 'renamed' && (!event.created_at || event.created_at >= label.created_at)))
      return undefined
    return String(label.actor.id)
  }
  return { async list(repository) {
    const repo = await get(repository)
    if (repo.full_name?.toLowerCase() !== repository || repo.visibility !== visibility) {
      throw new Error('Unexpected repository identity or visibility')
    }
    const issues: Issue[] = []
    for (let page = 1; page <= 100; page++) {
      const rows = await get(repository + '/issues?state=open&labels=ready&per_page=100&page=' + page)
      if (!Array.isArray(rows)) throw new Error('Invalid issue list')
      for (const row of rows) {
        if ('pull_request' in row) continue
        if (row.repository_url?.toLowerCase() !== 'https://api.github.com/repos/' + repository
          || !Number.isSafeInteger(row.number) || row.number < 1 || typeof row.title !== 'string'
          || typeof row.updated_at !== 'string' || !Number.isFinite(Date.parse(row.updated_at))
          || !(row.body === null || typeof row.body === 'string') || !Array.isArray(row.labels)) {
          throw new Error('Invalid issue metadata')
        }
        if (row.state === 'open' && row.labels.some((label: { name?: string }) => label?.name === 'ready')) {
          const readyActorId = await approval(repository, row)
          issues.push({ repository, number: row.number, title: row.title, body: row.body ?? '',
            updatedAt: row.updated_at, state: 'open', ready: true, ...(readyActorId ? { readyActorId } : {}) })
        }
      }
      if (rows.length < 100) return issues
    }
    throw new Error('Issue scan limit exceeded')
  } }
}
