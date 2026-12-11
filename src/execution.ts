import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { randomUUID } from 'node:crypto'
import { realpath, mkdir } from 'node:fs/promises'
import { isAbsolute, join, relative, sep } from 'node:path'
import type { AgentAdapter, GitHubAdapter } from './adapters.ts'
import type { Config } from './config.ts'
import { revision } from './preview.ts'
import type { Queue } from './queue.ts'

const exec = promisify(execFile)
export async function git(repo: string, args: string[]) {
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
    GIT_TERMINAL_PROMPT: '0' }
  const result = await exec('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false',
    '-C', repo, ...args], { timeout: 30000, maxBuffer: 65536, env, windowsHide: true })
  return result.stdout.trim()
}

export interface Target { repository: string, number: number, revision: string }
export interface Workspace { checkout: string, root: string, base: string }

export async function runApproved(config: Config, queue: Queue, github: GitHubAdapter, agent: AgentAdapter,
  target: Target, settings: Workspace, signal: AbortSignal) {
  if (!config.repositories.includes(target.repository)) throw new Error('Repository is not configured')
  const matches = (await github.list(target.repository)).filter(i => i.repository === target.repository && i.number === target.number)
  const issue = matches[0]
  if (matches.length !== 1 || issue.state !== 'open' || !issue.ready || revision(issue) !== target.revision)
    throw new Error('Issue no longer matches approval')
  if (!(issue.readyActorId && config.actorIds.includes(issue.readyActorId)) && !config.approvals.some(a =>
    a.repository === target.repository && a.number === target.number && a.revision === target.revision
    && config.actorIds.includes(a.actorId))) throw new Error('Approval required')
  const { checkout, root, base } = settings
  if (!isAbsolute(checkout) || !isAbsolute(root) || !/^[0-9a-f]{40}$/.test(base)) throw new Error('Invalid workspace configuration')
  const repo = await realpath(checkout)
  const parent = await realpath(root)
  const offset = relative(repo, parent)
  if (!(offset === '..' || offset.startsWith('..' + sep) || isAbsolute(offset))) throw new Error('Use a separate worktree directory')
  if (await git(repo, ['rev-parse', 'HEAD']) !== base || await git(repo, ['status', '--porcelain', '--untracked-files=all']))
    throw new Error('Checkout differs from approved base')
  signal.throwIfAborted()
  const claim = queue.claim(target)
  if (!claim) throw new Error('Job unavailable')
  const lease = String(claim.lease)
  const branch = 'anvil-' + issue.number + '-' + randomUUID()
  const path = join(parent, branch)
  let state: 'failed' | 'verifying' | 'blocked' | 'cancelled' = 'failed'
  try {
    queue.recordWorkspace(lease, branch, base)
    await mkdir(path, { mode: 0o700 })
    await git(repo, ['worktree', 'add', '-b', branch, path, base])
    if (await git(path, ['rev-parse', 'HEAD']) !== base || await git(path, ['status', '--porcelain']))
      throw new Error('Unexpected workspace')
    signal.throwIfAborted()
    state = 'blocked'
    const result = await agent.run(issue, path, signal)
    state = signal.aborted ? 'cancelled' : result.success ? 'verifying' : 'failed'
  } finally { queue.finish(lease, state) }
  return { ...target, branch, base, state }
}
