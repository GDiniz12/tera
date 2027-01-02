import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { normalizeSettings, type SettingsPatch } from '../shared/settings'
import { finalizeInterruptedTurn } from '../shared/timing'
import type {
  Bot,
  BotRoutineLog,
  Project,
  Task,
  Run,
  RunAttachment,
  RunEvent,
  Settings,
  Snapshot,
} from '../shared/types'

type TableName = 'projects' | 'tasks' | 'runs' | 'bots'

export class Store {
  private db: DatabaseSync
  constructor(filename: string) {
    this.db = new DatabaseSync(filename)
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;')
    const version = (this.db.prepare('PRAGMA user_version').get() as { user_version: number })
      .user_version
    if (version > 2) throw new Error('Banco criado por uma versão mais recente do Tera.')
    if (version === 0) {
      this.db.exec(`BEGIN;
      CREATE TABLE projects (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE tasks (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE runs (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE events (id TEXT PRIMARY KEY, run_id TEXT NOT NULL, data TEXT NOT NULL);
      CREATE INDEX events_run ON events(run_id);
      CREATE TABLE preferences (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE bots (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE bot_logs (id TEXT PRIMARY KEY, bot_id TEXT NOT NULL, data TEXT NOT NULL);
      CREATE INDEX bot_logs_bot ON bot_logs(bot_id);
      PRAGMA user_version=2; COMMIT;`)
    } else if (version === 1) {
      this.db.exec(`BEGIN;
      CREATE TABLE IF NOT EXISTS bots (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS bot_logs (id TEXT PRIMARY KEY, bot_id TEXT NOT NULL, data TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS bot_logs_bot ON bot_logs(bot_id);
      PRAGMA user_version=2; COMMIT;`)
    }
    for (const run of this.all<Run>('runs')) {
      const hasQueue = Boolean(run.queuedPrompts?.length)
      if (['starting', 'running', 'waiting'].includes(run.status)) {
        const now = new Date().toISOString()
        const finalized = finalizeInterruptedTurn(run, this.events(run.id), now)
        this.put('runs', hasQueue ? { ...finalized, queuePaused: true } : finalized)
      } else if (hasQueue && !run.queuePaused) {
        this.put('runs', { ...run, queuePaused: true })
      }
    }
    for (const bot of this.all<Bot>('bots')) {
      if (bot.routines.some((routine) => routine.lastStatus === 'running')) {
        this.put('bots', {
          ...bot,
          routines: bot.routines.map((routine) =>
            routine.lastStatus === 'running'
              ? { ...routine, lastStatus: 'failed', lastError: 'Execução interrompida ao encerrar o Tera.' }
              : routine,
          ),
        })
      }
    }
  }
  all<T>(table: TableName): T[] {
    return (
      this.db.prepare(`SELECT data FROM ${table} ORDER BY rowid DESC`).all() as { data: string }[]
    ).map((row) => JSON.parse(row.data))
  }
  get<T>(table: TableName, id: string): T {
    const row = this.db.prepare(`SELECT data FROM ${table} WHERE id=?`).get(id) as
      { data: string } | undefined
    if (!row) throw new Error('Registro não encontrado.')
    return JSON.parse(row.data)
  }
  tryGet<T>(table: TableName, id: string): T | undefined {
    const row = this.db.prepare(`SELECT data FROM ${table} WHERE id=?`).get(id) as
      { data: string } | undefined
    return row ? (JSON.parse(row.data) as T) : undefined
  }
  put<T extends { id: string }>(table: TableName, value: T): T {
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
  deleteBotCascade(botId: string): string[] {
    const runIds = this.all<Run>('runs')
      .filter((run) => run.botId === botId)
      .map((run) => run.id)
    this.db.exec('BEGIN;')
    try {
      for (const runId of runIds) {
        this.db.prepare('DELETE FROM events WHERE run_id=?').run(runId)
        this.db.prepare('DELETE FROM runs WHERE id=?').run(runId)
      }
      this.db.prepare('DELETE FROM bot_logs WHERE bot_id=?').run(botId)
      this.db.prepare('DELETE FROM bots WHERE id=?').run(botId)
      this.db.exec('COMMIT;')
    } catch (error) {
      this.db.exec('ROLLBACK;')
      throw error
    }
    return runIds
  }
  addBotLog(input: Omit<BotRoutineLog, 'id' | 'createdAt'>): BotRoutineLog {
    const log: BotRoutineLog = {
      ...input,
      id: randomUUID(),
      createdAt: new Date().toISOString(),
    }
    this.db
      .prepare('INSERT INTO bot_logs (id,bot_id,data) VALUES (?,?,?)')
      .run(log.id, log.botId, JSON.stringify(log))
    this.db
      .prepare(
        `DELETE FROM bot_logs WHERE bot_id=? AND rowid NOT IN (
          SELECT rowid FROM bot_logs WHERE bot_id=? ORDER BY rowid DESC LIMIT 200
        )`,
      )
      .run(log.botId, log.botId)
    return log
  }
  botLogs(botId: string, limit = 100): BotRoutineLog[] {
    return (
      this.db
        .prepare('SELECT data FROM bot_logs WHERE bot_id=? ORDER BY rowid DESC LIMIT ?')
        .all(botId, limit) as { data: string }[]
    ).map((row) => JSON.parse(row.data))
  }
  settings(): Settings {
    const row = this.db.prepare("SELECT data FROM preferences WHERE id='settings'").get() as
      { data: string } | undefined
    if (!row) return normalizeSettings()
    return normalizeSettings(JSON.parse(row.data) as SettingsPatch)
  }
  saveSettings(value: SettingsPatch) {
    const normalized = normalizeSettings(value)
    this.db
      .prepare("INSERT OR REPLACE INTO preferences (id,data) VALUES ('settings',?)")
      .run(JSON.stringify(normalized))
  }
  event(
    runId: string,
    kind: RunEvent['kind'],
    text: string,
    attachments?: RunAttachment[],
  ): RunEvent {
    const event: RunEvent = {
      id: randomUUID(),
      runId,
      kind,
      text,
      ...(attachments?.length ? { attachments } : {}),
      createdAt: new Date().toISOString(),
    }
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
      bots: this.all<Bot>('bots'),
      settings: this.settings(),
    }
  }
  close() {
    this.db.close()
  }
}
