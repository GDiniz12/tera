import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import type { Project, Task, Run, RunEvent, Settings, Snapshot } from '../shared/types'

export class Store {
  private db: DatabaseSync
  constructor(filename: string) {
    this.db = new DatabaseSync(filename)
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;')
    const version = (this.db.prepare('PRAGMA user_version').get() as { user_version: number })
      .user_version
    if (version > 1) throw new Error('Banco criado por uma versão mais recente do Tera.')
    if (version === 0)
      this.db.exec(`BEGIN;
      CREATE TABLE projects (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE tasks (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE runs (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE events (id TEXT PRIMARY KEY, run_id TEXT NOT NULL, data TEXT NOT NULL);
      CREATE INDEX events_run ON events(run_id);
      CREATE TABLE preferences (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      PRAGMA user_version=1; COMMIT;`)
    for (const run of this.all<Run>('runs')) {
      if (['starting', 'running', 'waiting'].includes(run.status))
        this.put('runs', { ...run, status: 'interrupted' })
    }
  }
  all<T>(table: 'projects' | 'tasks' | 'runs'): T[] {
    return (
      this.db.prepare(`SELECT data FROM ${table} ORDER BY rowid DESC`).all() as { data: string }[]
    ).map((row) => JSON.parse(row.data))
  }
  get<T>(table: 'projects' | 'tasks' | 'runs', id: string): T {
    const row = this.db.prepare(`SELECT data FROM ${table} WHERE id=?`).get(id) as
      { data: string } | undefined
    if (!row) throw new Error('Registro não encontrado.')
    return JSON.parse(row.data)
  }
  put<T extends { id: string }>(table: 'projects' | 'tasks' | 'runs', value: T): T {
    this.db
      .prepare(
        `INSERT INTO ${table} (id,data) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data`,
      )
      .run(value.id, JSON.stringify(value))
    return value
  }
  deleteTask(id: string) {
    this.db.prepare('DELETE FROM tasks WHERE id=?').run(id)
  }
  settings(): Settings {
    const row = this.db.prepare("SELECT data FROM preferences WHERE id='settings'").get() as
      { data: string } | undefined
    if (!row) return { codexPath: '', antigravityPath: '' }
    const parsed = JSON.parse(row.data) as Partial<Settings>
    return {
      codexPath: typeof parsed.codexPath === 'string' ? parsed.codexPath : '',
      antigravityPath: typeof parsed.antigravityPath === 'string' ? parsed.antigravityPath : '',
    }
  }
  saveSettings(value: Settings) {
    this.db
      .prepare("INSERT OR REPLACE INTO preferences (id,data) VALUES ('settings',?)")
      .run(JSON.stringify(value))
  }
  event(runId: string, kind: RunEvent['kind'], text: string): RunEvent {
    const event = { id: randomUUID(), runId, kind, text, createdAt: new Date().toISOString() }
    this.db
      .prepare('INSERT INTO events (id,run_id,data) VALUES (?,?,?)')
      .run(event.id, runId, JSON.stringify(event))
    return event
  }
  events(runId: string): RunEvent[] {
    return (
      this.db.prepare('SELECT data FROM events WHERE run_id=? ORDER BY rowid').all(runId) as {
        data: string
      }[]
    ).map((row) => JSON.parse(row.data))
  }
  stream(runId: string, key: string, text: string) {
    const id = `${runId}:${key}`
    const event: RunEvent = {
      id,
      runId,
      kind: 'assistant',
      text,
      createdAt: new Date().toISOString(),
    }
    this.db
      .prepare(
        'INSERT INTO events (id,run_id,data) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data',
      )
      .run(id, runId, JSON.stringify(event))
  }
  snapshot(): Snapshot {
    return {
      projects: this.all<Project>('projects'),
      tasks: this.all<Task>('tasks'),
      runs: this.all<Run>('runs'),
      settings: this.settings(),
    }
  }
  close() {
    this.db.close()
  }
}
