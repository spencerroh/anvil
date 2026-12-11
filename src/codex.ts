import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { promisify } from 'node:util'
import type { AgentAdapter } from './adapters.ts'
import { fileURLToPath } from 'node:url'

const exec = promisify(execFile)
const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: process.env.HOME,
  USERPROFILE: process.env.USERPROFILE, DOCKER_HOST: process.platform === 'win32'
    ? 'npipe:////./pipe/dockerDesktopLinuxEngine' : 'unix:///var/run/docker.sock' }
async function docker(args: string[]) {
  return (await exec('docker', args, { env, timeout: 20000, maxBuffer: 65536, windowsHide: true })).stdout.trim()
}

export function openAIInvocation(image: string, model?: string) {
  if (model !== undefined && !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(model))
    throw new Error('Invalid OpenAI model ID')
  return ['--entrypoint', '/usr/bin/env', image, '-u', 'OPENAI_API_KEY', '-u', 'CODEX_API_KEY',
    '/usr/bin/timeout', '-k', '5', '300', 'codex', '-a', 'never',
    'exec', '--strict-config', '-c', 'model_provider="openai"', '-c', 'forced_login_method="chatgpt"',
    '-c', 'cli_auth_credentials_store="file"', '-c', 'default_permissions="anvil"',
    '-c', 'permissions.anvil.extends=":workspace"',
    '-c', 'permissions.anvil.filesystem={"/var/lib/anvil-codex/auth.json"="deny"}',
    '-c', 'shell_environment_policy.inherit="none"',
    ...(model ? ['--model', model] : []), '--skip-git-repo-check',
    '--ignore-user-config', '--ignore-rules', '--ephemeral', '-']
}

export function codexAgent(image: string, network: string, model?: string): AgentAdapter {
  if (!/^sha256:[a-f0-9]{64}$/.test(image) || !/^[a-z0-9][a-z0-9_-]{0,62}$/.test(network))
    throw new Error('Invalid local image or network')
  const invocation = openAIInvocation(image, model)
  return { async run(issue, workspace, signal) {
    if (/[,"\r\n]/.test(workspace)) throw new Error('Unsupported mount path')
    const metadata = JSON.parse(await docker(['network', 'inspect', network]))[0]
    if (metadata.Internal !== false || metadata.Driver !== 'bridge' || !/^[a-f0-9]{64}$/.test(metadata.Id))
      throw new Error('An outbound Docker bridge is required')
    signal.throwIfAborted()
    const name = 'anvil-' + randomUUID()
    await docker(['create', '--pull=never', '--name', name, '--interactive', '--network', metadata.Id,
      '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges', '--user=1000:1000',
      '--security-opt', 'seccomp=' + fileURLToPath(new URL('../config/docker-seccomp.json', import.meta.url)),
      '--pids-limit=128', '--memory=2g', '--cpus=2', '--log-driver=none',
      '--tmpfs', '/tmp:rw,nosuid,nodev,size=128m,mode=1777', '--env', 'HOME=/tmp',
      '--env', 'CODEX_HOME=/var/lib/anvil-codex',
      '--mount', 'type=volume,source=anvil-chatgpt,target=/var/lib/anvil-codex', '--workdir', '/work',
      '--mount', 'type=bind,source=' + workspace + ',target=/work',
      '--mount', 'type=bind,source=' + workspace + '/.git,target=/work/.git,readonly',
      ...invocation])
    try {
      if (signal.aborted) return { success: false }
      const stop = AbortSignal.any([signal, AbortSignal.timeout(310000)])
      const success = await new Promise<boolean>((resolve, reject) => {
        const child = spawn('docker', ['start', '--attach', '--interactive', name], {
          env, windowsHide: true, signal: stop, stdio: ['pipe', 'ignore', 'ignore']
        })
        child.once('error', error => stop.aborted ? resolve(false) : reject(error))
        child.once('close', code => resolve(code === 0 && !stop.aborted))
        child.stdin.on('error', () => {})
        child.stdin.end(JSON.stringify({ title: issue.title, task: issue.body }))
      })
      return { success }
    } finally {
      await docker(['rm', '--force', '--volumes', name])
    }
  } }
}
