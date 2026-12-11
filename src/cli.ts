import { readFile } from 'node:fs/promises'
import { parseConfig } from './config.ts'
import { emptyGitHub } from './adapters.ts'
import { preview } from './preview.ts'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { githubReader } from './github.ts'
import { isAbsolute, relative, sep } from 'node:path'
import { realpath } from 'node:fs/promises'

async function configAt(path: string) {
  try {
    return parseConfig(JSON.parse(await readFile(path, 'utf8')))
  } catch {
    throw new Error('Cannot read or validate local configuration')
  }
}

async function main(args: string[]) {
  const [command = 'dry-run', flag, path] = args
  const intake = command === 'poll' || command === 'poll-once'
  if (command === 'publish') {
    const [,, configPath, repository, number, revision] = args
    if (process.versions.node !== '24.14.0' || args.length !== 6 || flag !== '--config'
      || !/^[1-9][0-9]*$/.test(number) || !/^[a-f0-9]{64}$/.test(revision))
      throw new Error('Use publish --config PATH OWNER/REPO NUMBER REVISION')
    const config = await configAt(configPath)
    const baseBranch = process.env.ANVIL_BASE_BRANCH
    if (!config.repositories.includes(repository) || process.env.ANVIL_CHECKOUT_REPOSITORY !== repository || !baseBranch)
      throw new Error('Missing configured repository or target branch')
    const { Queue } = await import('./queue.ts')
    const { githubPublisher } = await import('./publisher.ts')
    const { publish } = await import('./publication.ts')
    const reader = githubReader(process.env.ANVIL_GITHUB_TOKEN ?? '', process.env.ANVIL_EXPECTED_VISIBILITY ?? '')
    const writer = githubPublisher(process.env.ANVIL_PUBLISH_TOKEN ?? '')
    const queue = new Queue(join(dirname(configPath), 'anvil.sqlite'))
    try {
      console.log(JSON.stringify(await publish(config, queue, reader, writer, { repository, number: Number(number), revision },
        process.env.ANVIL_WORKTREES ?? '', process.env.ANVIL_CHECKOUT ?? '', baseBranch)))
    } catch { throw new Error('Publication stopped. Inspect approval, queue, worktree and remote branch before retrying.') }
    finally { queue.close() }
    return
  }
  if (command === 'verify') {
    const [,, configPath, repository, number, revision] = args
    if (process.versions.node !== '24.14.0' || args.length !== 6 || flag !== '--config'
      || !/^[1-9][0-9]*$/.test(number) || !/^[a-f0-9]{64}$/.test(revision))
      throw new Error('Use verify --config PATH OWNER/REPO NUMBER REVISION')
    const config = await configAt(configPath)
    if (!config.repositories.includes(repository) || process.env.ANVIL_CHECKOUT_REPOSITORY !== repository)
      throw new Error('Repository is not configured')
    const rootPath = process.env.ANVIL_WORKTREES ?? ''
    const checkoutPath = process.env.ANVIL_CHECKOUT ?? ''
    const hooksPath = process.env.ANVIL_VERIFICATION_CONFIG ?? ''
    if (!isAbsolute(rootPath) || !isAbsolute(hooksPath) || !isAbsolute(checkoutPath))
      throw new Error('Verification settings must use absolute paths')
    const root = await realpath(rootPath)
    const checkout = await realpath(checkoutPath)
    const hookFile = await realpath(hooksPath)
    for (const directory of [root, checkout]) {
      const relativeHook = relative(directory, hookFile)
      if (relativeHook === '' || (!relativeHook.startsWith('..' + sep) && !isAbsolute(relativeHook)))
        throw new Error('Verification settings must be outside repository directories')
    }
    const { parseHooks, verifyInDocker } = await import('./verification.ts')
    const hooks = parseHooks(JSON.parse(await readFile(hookFile, 'utf8')))
    const { Queue } = await import('./queue.ts')
    const { jobWorkspace } = await import('./publication.ts')
    const { workspaceSnapshot } = await import('./snapshot.ts')
    const queue = new Queue(join(dirname(configPath), 'anvil.sqlite'))
    try {
      const job = queue.claimVerification({ repository, number: Number(number), revision })
      if (!job) throw new Error('Job unavailable for verification')
      let state: 'verified' | 'failed' | 'blocked' = 'blocked'
      let digest: string | undefined
      try {
        const branch = String(job.branch)
        const workspace = await jobWorkspace(root, checkout, branch, String(job.base))
        const before = await workspaceSnapshot(workspace)
        const results = await verifyInDocker(process.env.ANVIL_VERIFICATION_IMAGE ?? '', workspace, hooks)
        digest = await workspaceSnapshot(workspace)
        if (digest !== before) throw new Error('Workspace changed during verification')
        state = results.length === hooks.length && results.every(result => result.status === 'passed') ? 'verified' : 'failed'
        console.log(JSON.stringify({ state, results }))
        if (state !== 'verified') process.exitCode = 1
      } catch { throw new Error('Verification stopped. Inspect the local workspace and hook configuration.') }
      finally {
        queue.finishVerification(String(job.lease), state, digest)
      }
    } finally { queue.close() }
    return
  }
  if (command === 'run') {
    const [,, configPath, repository, number, revision] = args
    if (process.versions.node !== '24.14.0' || args.length !== 6 || flag !== '--config'
      || !/^[1-9][0-9]*$/.test(number) || !/^[a-f0-9]{64}$/.test(revision))
      throw new Error('Use run --config PATH OWNER/REPO NUMBER REVISION with Node 24.14.0')
    const config = await configAt(configPath)
    if (process.env.ANVIL_CHECKOUT_REPOSITORY !== repository) throw new Error('Missing local checkout mapping')
    const { Queue } = await import('./queue.ts')
    const { runApproved } = await import('./execution.ts')
    const { codexAgent } = await import('./codex.ts')
    const agent = codexAgent(process.env.ANVIL_IMAGE ?? '', process.env.ANVIL_MODEL_NETWORK ?? 'bridge',
      process.env.ANVIL_OPENAI_MODEL)
    const github = githubReader(process.env.ANVIL_GITHUB_TOKEN ?? '', process.env.ANVIL_EXPECTED_VISIBILITY ?? '')
    const queue = new Queue(join(dirname(configPath), 'anvil.sqlite'))
    const controller = new AbortController()
    const stop = () => controller.abort()
    process.on('SIGINT', stop)
    process.on('SIGTERM', stop)
    try {
      const report = await runApproved(config, queue, github, agent, { repository, number: Number(number), revision },
        { checkout: process.env.ANVIL_CHECKOUT ?? '', root: process.env.ANVIL_WORKTREES ?? '',
          base: process.env.ANVIL_BASE_SHA ?? '' }, controller.signal)
      console.log(JSON.stringify(report))
      if (report.state !== 'verifying') process.exitCode = 1
    } catch {
      throw new Error('Job stopped. Check local approval, queue, workspace and isolation settings.')
    } finally {
      process.off('SIGINT', stop)
      process.off('SIGTERM', stop)
      queue.close()
    }
    return
  }
  if ((!intake && !['doctor', 'dry-run'].includes(command)) || (intake && !path)
    || (args.length > 1 && (args.length !== 3 || flag !== '--config' || !path))) {
    throw new Error('Use doctor, dry-run, poll-once --config PATH or poll --config PATH')
  }
  if (process.versions.node !== '24.14.0') throw new Error('Anvil requires Node.js 24.14.0')
  let config = parseConfig({ repositories: [], actorIds: [], approvals: [] })
  if (intake && path) {
    const github = githubReader(process.env.ANVIL_GITHUB_TOKEN ?? '', process.env.ANVIL_EXPECTED_VISIBILITY ?? '')
    const { Queue } = await import('./queue.ts')
    const queue = new Queue(join(dirname(path), 'anvil.sqlite'))
    try {
      while (true) {
        const candidates = await queue.poll(() => configAt(path), github)
        console.log(JSON.stringify({ candidates }))
        if (command === 'poll-once') break
        await delay(60000)
      }
    } catch {
      throw new Error('Intake stopped. Check provider access, visibility, and local configuration.')
    } finally {
      queue.close()
    }
    return
  }
  if (path) config = await configAt(path)
  if (command === 'doctor') {
    console.log(JSON.stringify({ node: process.versions.node, repositories: config.repositories.length, mode: 'dry-run', provider: 'mock' }))
  } else {
    console.log(JSON.stringify({ mode: 'dry-run', provider: 'mock', eligible: await preview(config, emptyGitHub) }))
  }
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
