import { realpath } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { git } from './execution.ts'
import type { Target } from './execution.ts'
import type { Config } from './config.ts'
import type { GitHubAdapter } from './adapters.ts'
import type { Queue } from './queue.ts'
import type { Publisher } from './publisher.ts'
import { discover } from './preview.ts'
import { captureTree, treeChanges } from './snapshot.ts'

export async function jobWorkspace(root: string, checkout: string, branch: string, base: string) {
  if (!isAbsolute(root) || !isAbsolute(checkout) || !/^anvil-[1-9][0-9]*-[a-f0-9-]{36}$/.test(branch))
    throw new Error('Invalid workspace configuration')
  const parent = await realpath(root)
  const workspace = await realpath(join(parent, branch))
  if (relative(parent, workspace) !== branch) throw new Error('Invalid workspace path')
  const metadata = await realpath(resolve(checkout, await git(checkout, ['rev-parse', '--git-common-dir'])))
  const worktreeGit = await realpath(join(metadata, 'worktrees', branch))
  // Check the pointer before running Git against agent-accessible files.
  const { readFile } = await import('node:fs/promises')
  const pointer = (await readFile(join(workspace, '.git'), 'utf8')).trim()
  if (!pointer.startsWith('gitdir: ') || await realpath(resolve(workspace, pointer.slice(8))) !== worktreeGit
    || await git(workspace, ['rev-parse', 'HEAD']) !== base
    || await git(workspace, ['branch', '--show-current']) !== branch) throw new Error('Workspace changed')
  return workspace
}

export async function publish(config: Config, queue: Queue, reader: GitHubAdapter, writer: Publisher,
  target: Target, root: string, checkout: string, baseBranch: string) {
  if (!config.repositories.includes(target.repository)) throw new Error('Repository is not configured')
  async function approve() {
    const matches = (await discover({ ...config, repositories: [target.repository] }, reader))
      .filter(job => job.number === target.number)
    if (matches.length !== 1 || !matches[0].approved || matches[0].revision !== target.revision)
      throw new Error('Publication requires current revision approval')
  }
  await approve()
  const actor = await writer.actor()
  const job = queue.claimPublication(target)
  if (!job) throw new Error('Verified job unavailable')
  const branch = String(job.branch)
  const lease = String(job.lease)
  const { repository, number } = target
  try {
    const workspace = await jobWorkspace(root, checkout, branch, String(job.base))
    const { base, tree, digest } = await captureTree(workspace)
    if (digest !== job.digest || base !== job.base) throw new Error('Verified content changed')
    const changes = await treeChanges(workspace, base, tree)
    await approve()
    const sha = await writer.prepare(repository, branch, baseBranch, base, tree, number, changes)
    queue.recordPublication(lease, sha)
    await approve()
    await writer.createBranch(repository, branch, sha)
    const pr = await writer.createDraft(repository, branch, baseBranch, number, sha)
    await writer.ensureStatusComment(repository, branch, number, pr, actor)
    queue.finishPublication(lease, pr)
    return { state: 'review', ...pr }
  } catch (error) {
    queue.finishPublication(lease, undefined)
    throw error
  }
}
