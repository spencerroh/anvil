import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createHash } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const exec = promisify(execFile)
const limit = 20 * 1024 * 1024

async function objectGit(workspace: string, args: string[], index?: string) {
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
    GIT_TERMINAL_PROMPT: '0', ...(index ? { GIT_INDEX_FILE: index } : {}) }
  return (await exec('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false',
    '-C', workspace, ...args], { env, timeout: 30000, maxBuffer: limit, encoding: 'buffer', windowsHide: true })).stdout
}

// The disposable index never changes the job branch or the operator's staging area.
export async function captureTree(workspace: string) {
  const dir = await mkdtemp(join(tmpdir(), 'anvil-index-'))
  try {
    const index = join(dir, 'index')
    const base = (await objectGit(workspace, ['rev-parse', 'HEAD'])).toString().trim()
    await objectGit(workspace, ['read-tree', base], index)
    await objectGit(workspace, ['add', '-A', '--', '.'], index)
    const tree = (await objectGit(workspace, ['write-tree'], index)).toString().trim()
    const digest = createHash('sha256').update('anvil-tree-v1\0' + base + '\0' + tree).digest('hex')
    return { base, tree, digest }
  } finally { await rm(dir, { recursive: true, force: true }) }
}

export async function workspaceSnapshot(workspace: string) {
  return (await captureTree(workspace)).digest
}

export interface TreeChange { path: string, mode: string, sha: string | null, content?: string }

export async function treeChanges(workspace: string, base: string, tree: string) {
  const raw = await objectGit(workspace, ['diff-tree', '-r', '--no-commit-id', '--raw', '-z',
    '--no-abbrev', '--no-renames', base, tree])
  const fields = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw).split('\0')
  fields.pop()
  if (!fields.length || fields.length > 2000 || fields.length % 2) throw new Error('Empty or oversized change set')
  const changes: TreeChange[] = []
  let bytes = 0
  for (let i = 0; i < fields.length; i += 2) {
    const match = /^:(\d{6}) (\d{6}) [a-f0-9]{40} ([a-f0-9]{40}) ([AMD])$/.exec(fields[i])
    if (!match) throw new Error('Unsupported Git change')
    const [, oldMode, newMode, sha, status] = match
    const mode = status === 'D' ? oldMode : newMode
    if (!['100644', '100755', '120000'].includes(mode)) throw new Error('Unsupported Git mode')
    const change: TreeChange = { path: fields[i + 1], mode, sha: status === 'D' ? null : sha }
    if (change.sha) {
      const blob = await objectGit(workspace, ['cat-file', 'blob', change.sha])
      bytes += blob.length
      if (bytes > limit) throw new Error('Publication size limit exceeded')
      change.content = blob.toString('base64')
    }
    changes.push(change)
  }
  return changes
}
