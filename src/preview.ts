import { createHash } from 'node:crypto'
import type { GitHubAdapter, Issue } from './adapters.ts'
import type { Config } from './config.ts'

export function revision(issue: Issue): string {
  return createHash('sha256').update(JSON.stringify([
    issue.repository, issue.number, issue.updatedAt, issue.title, issue.body
  ])).digest('hex')
}

export async function preview(config: Config, github: GitHubAdapter) {
  const eligible = []
  for (const repository of config.repositories) {
    for (const issue of await github.list(repository)) {
      if (issue.repository !== repository || issue.state !== 'open' || issue.ready !== true) continue
      const hash = revision(issue)
      if (config.approvals.some(a => a.repository === repository && a.number === issue.number
        && config.actorIds.includes(a.actorId) && a.revision === hash)) {
        eligible.push({ repository, number: issue.number, revision: hash })
      }
    }
  }
  return eligible
}
