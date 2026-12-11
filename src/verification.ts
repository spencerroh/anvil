import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { promisify } from 'node:util'

const exec = promisify(execFile)

export interface VerificationHook {
  name: string
  executable: string
  args: string[]
  timeoutSeconds: number
}

export interface VerificationResult {
  name: string
  status: 'passed' | 'failed' | 'timed_out'
}

export function parseHooks(value: unknown): VerificationHook[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 20) throw new Error('Invalid verification hooks')
  const names = new Set<string>()
  return value.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)
      || Object.keys(item).sort().join(',') !== 'args,executable,name,timeoutSeconds'
      || typeof item.name !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9 _-]{0,63}$/.test(item.name)
      || names.has(item.name) || typeof item.executable !== 'string'
      || !/^\/(?:[a-zA-Z0-9_.-]+\/)*[a-zA-Z0-9_.-]+$/.test(item.executable)
      || item.executable.split('/').some((part: string) => part === '..')
      || !Array.isArray(item.args) || item.args.length > 100
      || !item.args.every((arg: unknown) => typeof arg === 'string' && arg.length <= 4096 && !arg.includes('\0'))
      || !Number.isInteger(item.timeoutSeconds) || item.timeoutSeconds < 1 || item.timeoutSeconds > 900)
      throw new Error('Invalid verification hook')
    names.add(item.name)
    return { name: item.name, executable: item.executable, args: item.args, timeoutSeconds: item.timeoutSeconds }
  })
}

export async function verifyInDocker(image: string, workspace: string, hooks: VerificationHook[]): Promise<VerificationResult[]> {
  if (!/^sha256:[a-f0-9]{64}$/.test(image) || /[,"\r\n]/.test(workspace))
    throw new Error('Invalid verification environment')
  const environment = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
    HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE,
    DOCKER_HOST: process.platform === 'win32' ? 'npipe:////./pipe/dockerDesktopLinuxEngine' : 'unix:///var/run/docker.sock' }
  const results: VerificationResult[] = []
  for (const hook of hooks) {
    const name = 'anvil-verify-' + randomUUID()
    let created = false
    try {
      await exec('docker', ['create', '--pull=never', '--name', name, '--network=none',
        '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges', '--user=1000:1000',
        '--pids-limit=128', '--memory=2g', '--cpus=2', '--log-driver=none',
        '--tmpfs', '/tmp:rw,nosuid,nodev,size=128m,mode=1777', '--env', 'HOME=/tmp',
        '--workdir', '/work', '--mount', 'type=bind,source=' + workspace + ',target=/work',
        '--mount', 'type=bind,source=' + workspace + '/.git,target=/work/.git,readonly',
        '--entrypoint', '/usr/bin/timeout', image, '-k', '5', String(hook.timeoutSeconds),
        hook.executable, ...hook.args], { env: environment, timeout: 20000, windowsHide: true })
      created = true
      const code = await new Promise<number | null>((resolve, reject) => {
        const child = spawn('docker', ['start', '--attach', name], { env: environment, windowsHide: true, stdio: 'ignore' })
        const timer = setTimeout(() => child.kill(), (hook.timeoutSeconds + 30) * 1000)
        child.once('error', error => { clearTimeout(timer); reject(error) })
        child.once('close', code => { clearTimeout(timer); resolve(code) })
      })
      const status = code === 0 ? 'passed' : code === 124 || code === 137 ? 'timed_out' : 'failed'
      results.push({ name: hook.name, status })
      if (status !== 'passed') break
    } finally {
      if (created) await exec('docker', ['rm', '--force', '--volumes', name],
        { env: environment, timeout: 20000, windowsHide: true })
    }
  }
  return results
}
