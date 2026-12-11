import { createHash } from 'node:crypto'
import type { GitHubAdapter, Issue } from './adapters.ts'
import type { Config } from './config.ts'

export function revision(issue: Issue): string {
  return createHash('sha256').update(JSON.stringify([
    issue.repository, issue.number, issue.updatedAt, issue.title, issue.body
  ])).digest('hex')
}

export async function discover(config: Config, github: GitHubAdapter) {
  const candidates = []
  for (const repository of config.repositories) {
    for (const issue of await github.list(repository)) {
      if (issue.repository !== repository || issue.state !== 'open' || issue.ready !== true) continue
      const hash = revision(issue)
      const approved = (typeof issue.readyActorId === 'string' && config.actorIds.includes(issue.readyActorId))
        || config.approvals.some(a => a.repository === repository && a.number === issue.number
        && config.actorIds.includes(a.actorId) && a.revision === hash)
      candidates.push({ repository, number: issue.number, revision: hash, approved })
    }
  }
  return candidates
}

export async function preview(config: Config, github: GitHubAdapter) {
  return (await discover(config, github)).filter(job => job.approved)
    .map(({ repository, number, revision }) => ({ repository, number, revision }))
}
