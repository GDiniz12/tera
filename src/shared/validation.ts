import { z } from 'zod'
import type { Operation } from './types'
const id = z.string().min(1).max(100)
const path = z.string().max(4096)
const context = z.object({ projectId: id, runId: id.optional() })
const run = z.object({ runId: id })
const branch = z
  .string()
  .min(1)
  .max(200)
  .regex(/^(?!-)[A-Za-z0-9_][A-Za-z0-9_./-]*$/)
const revision = z.string().regex(/^[a-f0-9]{64}$/)
const dueDate = z
  .string()
  .refine(
    (s) =>
      !s ||
      (/^\d{4}-\d{2}-\d{2}$/.test(s) &&
        Number.isFinite(Date.parse(s)) &&
        new Date(s).toISOString().slice(0, 10) === s),
    'Prazo inválido',
  )
export const schemas: Record<Operation, z.ZodType> = {
  providerQuota: z.object({ provider: z.enum(['codex', 'antigravity']) }),
  repositoryState: z.object({ projectId: id }),
  githubState: z.object({ projectId: id }),
  githubOpen: z.object({ projectId: id, number: z.number().int().positive().optional() }),
  repositoryMutate: z.object({
    projectId: id,
    revision,
    action: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('stage'), path: path.min(1) }),
      z.object({ kind: z.literal('unstage'), path: path.min(1) }),
      z.object({ kind: z.literal('createBranch'), branch }),
      z.object({ kind: z.literal('switchBranch'), branch }),
      z.object({ kind: z.literal('deleteBranch'), branch }),
      z.object({ kind: z.literal('commit'), message: z.string().trim().min(1).max(10000) }),
      z.object({ kind: z.literal('fetch') }),
      z.object({ kind: z.literal('pull') }),
      z.object({ kind: z.literal('push') }),
    ]),
  }),
  githubCreatePull: z.object({
    projectId: id,
    revision,
    repository: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/),
    base: branch,
    title: z.string().trim().min(1).max(200),
    body: z.string().max(50000),
  }),
  snapshot: z.undefined(),
  openProject: z.undefined(),
  providers: z.undefined(),
  installProvider: z.object({ provider: z.enum(['codex', 'antigravity']) }),
  connectProvider: z.object({ provider: z.enum(['codex', 'antigravity']) }),
  saveTask: z.object({
    id: id.optional(),
    projectId: id,
    title: z.string().trim().min(1).max(200),
    description: z.string().max(20000),
    status: z.enum(['todo', 'doing', 'review', 'done']),
    dueDate,
  }),
  deleteTask: z.object({ id }),
  settings: z.object({ codexPath: path, antigravityPath: path }),
  listFiles: context.extend({ path }),
  searchFiles: context.extend({ query: z.string().max(200) }),
  readFile: context.extend({ path }),
  saveFile: context.extend({
    path,
    text: z.string().max(2_000_000),
    revision: z.string().length(64),
  }),
  createFile: context.extend({ path: path.min(1), directory: z.boolean() }),
  renameFile: context.extend({ path: path.min(1), target: path.min(1) }),
  trashFile: context.extend({ path: path.min(1) }),
  gitStatus: z.object({ projectId: id }),
  startRun: z.object({
    projectId: id,
    taskId: id.optional(),
    provider: z.enum(['codex', 'antigravity']),
    model: z.string().max(200),
    effort: z.string().max(40).optional(),
    autonomy: z.enum(['approve', 'autonomous']),
    prompt: z.string().trim().min(1).max(100000),
  }),
  runDetails: run,
  sendMessage: run.extend({ text: z.string().trim().min(1).max(100000) }),
  cancelRun: run,
  setModel: run.extend({
    model: z.string().min(1).max(200),
    effort: z.string().max(40).optional(),
  }),
  setAutonomy: run.extend({ autonomy: z.enum(['approve', 'autonomous']) }),
  removeAllowedCommand: run.extend({ pattern: z.string().trim().min(1).max(1000) }),
  approve: run.extend({ approvalId: id, optionId: z.string().min(1).max(200) }),
  diff: run,
  revealRun: run,
}
