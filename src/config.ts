export interface Approval {
  repository: string
  number: number
  actorId: string
  revision: string
}

export interface Config {
  repositories: string[]
  actorIds: string[]
  approvals: Approval[]
}

function record(value: unknown, keys: string[]): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && keys.every(key => Object.hasOwn(value, key))
    && Object.keys(value).length === keys.length
}

function strings(value: unknown, pattern: RegExp): value is string[] {
  return Array.isArray(value) && value.every(v => typeof v === 'string' && pattern.test(v))
    && new Set(value).size === value.length
}

export function parseConfig(value: unknown): Config {
  const invalid = () => new Error('Invalid local configuration')
  if (!record(value, ['repositories', 'actorIds', 'approvals'])
    || !strings(value.repositories, /^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9._-]*$/)
    || !strings(value.actorIds, /^[1-9][0-9]*$/)
    || !Array.isArray(value.approvals)) throw invalid()

  const approvals: Approval[] = []
  for (const item of value.approvals) {
    if (!record(item, ['repository', 'number', 'actorId', 'revision'])
      || typeof item.repository !== 'string' || !value.repositories.includes(item.repository)
      || typeof item.actorId !== 'string' || !value.actorIds.includes(item.actorId)
      || typeof item.number !== 'number' || !Number.isSafeInteger(item.number) || item.number < 1
      || typeof item.revision !== 'string' || !/^[0-9a-f]{64}$/.test(item.revision)) throw invalid()
    approvals.push({ repository: item.repository, number: item.number, actorId: item.actorId, revision: item.revision })
  }
  return { repositories: value.repositories, actorIds: value.actorIds, approvals }
}
