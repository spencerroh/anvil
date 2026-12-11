import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { discover } from './preview.ts'
import type { Config } from './config.ts'
import type { GitHubAdapter } from './adapters.ts'

export class Queue {
  private db: DatabaseSync
  constructor(path: string) {
    this.db = new DatabaseSync(path)
    this.db.exec(`
      PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS scan(id INTEGER PRIMARY KEY CHECK(id=1), token TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS jobs(repository TEXT NOT NULL, number INTEGER NOT NULL, revision TEXT NOT NULL,
        state TEXT NOT NULL, lease TEXT, expires INTEGER, PRIMARY KEY(repository,number,revision));
      CREATE UNIQUE INDEX IF NOT EXISTS single_worker ON jobs(state) WHERE state='running';
      CREATE UNIQUE INDEX IF NOT EXISTS single_active_worker ON jobs((1))
        WHERE state IN ('running','verifying_active','publishing_active');
      CREATE TABLE IF NOT EXISTS workspaces(repository TEXT, number INTEGER, revision TEXT,
        branch TEXT NOT NULL, base TEXT NOT NULL, PRIMARY KEY(repository,number,revision));
      CREATE TABLE IF NOT EXISTS publications(repository TEXT NOT NULL, number INTEGER NOT NULL,
        revision TEXT NOT NULL, commit_sha TEXT NOT NULL, pr_number INTEGER, pr_url TEXT,
        PRIMARY KEY(repository,number,revision));
      CREATE TABLE IF NOT EXISTS verification_trees(repository TEXT NOT NULL, number INTEGER NOT NULL,
        revision TEXT NOT NULL, digest TEXT NOT NULL, PRIMARY KEY(repository,number,revision));
    `)
  }
  recordWorkspace(lease: string, branch: string, base: string) {
    const result = this.db.prepare(`INSERT INTO workspaces SELECT repository,number,revision,?,?
      FROM jobs WHERE state='running' AND lease=? AND expires>?`).run(branch, base, lease, Date.now())
    if (!result.changes) throw new Error('Claim expired')
  }
  private atomic<T>(operation: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = operation()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }
  async poll(source: Config | (() => Promise<Config>), github: GitHubAdapter) {
    const token = randomUUID()
    this.atomic(() => {
      this.db.prepare('INSERT OR REPLACE INTO scan VALUES(1,?)').run(token)
      this.db.exec("UPDATE jobs SET state='inactive' WHERE state IN ('queued','awaiting approval')")
      this.recover()
    })
    const config = typeof source === 'function' ? await source() : source
    const candidates = await discover(config, github)
    this.atomic(() => {
      if (this.db.prepare('SELECT token FROM scan').get()?.token !== token) throw new Error('Scan superseded')
      const save = this.db.prepare(`INSERT INTO jobs(repository,number,revision,state) VALUES(?,?,?,?)
        ON CONFLICT(repository,number,revision) DO UPDATE SET state=excluded.state
        WHERE jobs.state IN ('inactive','queued','awaiting approval')`)
      const seen = new Set<string>()
      for (const job of candidates) {
        const key = job.repository + '#' + job.number
        if (seen.has(key)) throw new Error('Ambiguous issue snapshot')
        seen.add(key)
        save.run(job.repository, job.number, job.revision, job.approved ? 'queued' : 'awaiting approval')
      }
    })
    return candidates
  }
  private recover() {
    this.db.prepare("UPDATE jobs SET state='blocked',lease=NULL,expires=NULL WHERE state IN ('running','verifying_active','publishing_active') AND expires<=?").run(Date.now())
  }
  claim(target?: { repository: string, number: number, revision: string }) {
    return this.atomic(() => {
      this.recover()
      return this.db.prepare(`UPDATE jobs SET state='running',lease=?,expires=? WHERE rowid=(
        SELECT rowid FROM jobs WHERE state='queued' AND NOT EXISTS(SELECT 1 FROM jobs WHERE state IN ('running','blocked','verifying_active','publishing_active'))
        AND (? IS NULL OR (repository=? AND number=? AND revision=?))
        ORDER BY rowid LIMIT 1) RETURNING repository,number,revision,lease`).get(randomUUID(),
          Date.now() + (target ? 15 * 60000 : 60000), target?.repository ?? null, target?.repository ?? null,
          target?.number ?? null, target?.revision ?? null)
    })
  }
  claimVerification(target: { repository: string, number: number, revision: string }) {
    return this.atomic(() => {
      this.recover()
      const lease = randomUUID()
      const row = this.db.prepare(`UPDATE jobs SET state='verifying_active', lease=?, expires=?
        WHERE repository=? AND number=? AND revision=? AND (state='verifying' OR
          (state='verified' AND NOT EXISTS (SELECT 1 FROM verification_trees s WHERE
            s.repository=jobs.repository AND s.number=jobs.number AND s.revision=jobs.revision)))
        AND NOT EXISTS (SELECT 1 FROM jobs WHERE state IN ('running','blocked','verifying_active','publishing_active'))
        RETURNING repository,number,revision,lease`)
        .get(lease, Date.now() + 6 * 60 * 60 * 1000, target.repository, target.number, target.revision)
      if (!row) return undefined
      const workspace = this.db.prepare('SELECT branch,base FROM workspaces WHERE repository=? AND number=? AND revision=?')
        .get(target.repository, target.number, target.revision)
      if (!workspace) throw new Error('Missing workspace record')
      return { ...row, ...workspace }
    })
  }
  finishVerification(lease: string, state: 'verified' | 'failed' | 'blocked', digest?: string) {
    this.atomic(() => {
      if (state === 'verified') {
        if (!digest || !/^[a-f0-9]{64}$/.test(digest)) throw new Error('Verification snapshot required')
        const saved = this.db.prepare(`INSERT OR REPLACE INTO verification_trees
          SELECT repository,number,revision,? FROM jobs WHERE state='verifying_active' AND lease=? AND expires>?`)
          .run(digest, lease, Date.now())
        if (!saved.changes) throw new Error('Verification claim expired')
      }
      if (!this.db.prepare("UPDATE jobs SET state=?,lease=NULL,expires=NULL WHERE state='verifying_active' AND lease=? AND expires>?")
        .run(state, lease, Date.now()).changes) throw new Error('Verification claim expired')
    })
  }
  claimPublication(target: { repository: string, number: number, revision: string }) {
    return this.atomic(() => {
      this.recover()
      const lease = randomUUID()
      const row = this.db.prepare(`UPDATE jobs SET state='publishing_active', lease=?, expires=?
        WHERE repository=? AND number=? AND revision=? AND state='verified'
        AND NOT EXISTS (SELECT 1 FROM jobs WHERE state IN ('running','blocked','verifying_active','publishing_active'))
        RETURNING repository,number,revision,lease`)
        .get(lease, Date.now() + 15 * 60000, target.repository, target.number, target.revision)
      if (!row) return undefined
      const workspace = this.db.prepare('SELECT branch,base FROM workspaces WHERE repository=? AND number=? AND revision=?')
        .get(target.repository, target.number, target.revision)
      if (!workspace) throw new Error('Missing workspace record')
      const snapshot = this.db.prepare('SELECT digest FROM verification_trees WHERE repository=? AND number=? AND revision=?')
        .get(target.repository, target.number, target.revision)
      if (!snapshot) throw new Error('Job requires a new verification snapshot')
      return { ...row, ...workspace, ...snapshot }
    })
  }
  recordPublication(lease: string, commit: string) {
    if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error('Invalid commit')
    const result = this.db.prepare(`INSERT INTO publications(repository,number,revision,commit_sha)
      SELECT repository,number,revision,? FROM jobs WHERE state='publishing_active' AND lease=? AND expires>?`)
      .run(commit, lease, Date.now())
    if (!result.changes) throw new Error('Publication claim expired')
  }
  finishPublication(lease: string, result: { number: number, url: string } | undefined) {
    this.atomic(() => {
      const job = this.db.prepare("SELECT repository,number,revision FROM jobs WHERE state='publishing_active' AND lease=? AND expires>?")
        .get(lease, Date.now())
      if (!job) throw new Error('Publication claim expired')
      if (result) {
        const saved = this.db.prepare('UPDATE publications SET pr_number=?,pr_url=? WHERE repository=? AND number=? AND revision=?')
          .run(result.number, result.url, job.repository, job.number, job.revision)
        if (!saved.changes) throw new Error('Missing publication record')
      }
      this.db.prepare("UPDATE jobs SET state=?,lease=NULL,expires=NULL WHERE lease=?")
        .run(result ? 'review' : 'blocked', lease)
    })
  }
  finish(lease: string, state: 'verifying' | 'failed' | 'cancelled' | 'blocked') {
    if (!this.db.prepare("UPDATE jobs SET state=?,lease=NULL,expires=NULL WHERE state='running' AND lease=? AND expires>?")
      .run(state, lease, Date.now()).changes) throw new Error('Claim expired. Inspect worker state.')
  }
  cancel(lease: string) {
    return this.db.prepare("UPDATE jobs SET state='cancelled',lease=NULL,expires=NULL WHERE state='running' AND lease=? AND expires>?")
      .run(lease, Date.now()).changes === 1
  }
  close() { this.db.close() }
}
