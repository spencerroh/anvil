export interface Issue {
  repository: string
  number: number
  state: 'open' | 'closed'
  ready: boolean
  title: string
  body: string
  updatedAt: string
  readyActorId?: string
}

export interface GitHubAdapter {
  list(repository: string): Promise<readonly Issue[]>
}

export interface AgentAdapter {
  run(issue: Issue, workspace: string, signal: AbortSignal): Promise<{ success: boolean }>
}

export const emptyGitHub: GitHubAdapter = { async list() { return [] } }
