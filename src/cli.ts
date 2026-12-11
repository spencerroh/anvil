import { readFile } from 'node:fs/promises'
import { parseConfig } from './config.ts'
import { emptyGitHub } from './adapters.ts'
import { preview } from './preview.ts'

async function main(args: string[]) {
  const [command = 'dry-run', flag, path] = args
  if (!['doctor', 'dry-run'].includes(command)
    || (args.length > 1 && (args.length !== 3 || flag !== '--config' || !path))) {
    throw new Error('Usage: npm run anvil -- [doctor|dry-run] [--config PATH]')
  }
  if (process.versions.node !== '24.14.0') throw new Error('Anvil requires Node.js 24.14.0')
  let config = parseConfig({ repositories: [], actorIds: [], approvals: [] })
  if (path) {
    try {
      config = parseConfig(JSON.parse(await readFile(path, 'utf8')))
    } catch {
      throw new Error('Cannot read or validate local configuration')
    }
  }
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
