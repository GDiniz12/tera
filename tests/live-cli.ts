// Opt-in live smoke test: uses the user's already authenticated CLI. Never authenticates automatically.
import { mkdir, mkdtemp } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { CodexAdapter, AntigravityAdapter } from '../src/main/providers/adapters'
import { resolveCommand } from '../src/main/providers/process'
import type { Run } from '../src/shared/types'
const provider = process.argv[2] === 'antigravity' ? 'antigravity' : 'codex'
await mkdir(resolve('.local'), { recursive: true })
const worktree = await mkdtemp(join(resolve('.local'), 'live-cli-'))
const run: Run = {
  id: 'live-smoke',
  projectId: 'test',
  provider,
  title: 'Teste de conexão',
  model: '',
  autonomy: 'approve',
  status: 'starting',
  worktree,
  branch: '',
  baseCommit: '',
  createdAt: new Date().toISOString(),
}
let finish: (value: string) => void = () => {}
const done = new Promise<string>((resolve) => {
  finish = resolve
})
const command = await resolveCommand(provider, process.argv[3] || '')
const Adapter = provider === 'codex' ? CodexAdapter : AntigravityAdapter
const adapter = new Adapter(command, run, {
  event: (kind, text) => {
    if (kind === 'assistant')
      console.log(
        'Assistant text received:',
        text.includes('TERABYTE_OK') ? 'TERABYTE_OK' : `${text.length} characters`,
      )
    if (kind === 'error') console.log('Provider error:', text)
  },
  remote: () => console.log('Session connected'),
  status: (status, error) => {
    console.log('Status:', status, error || '')
    if (['completed', 'failed', 'cancelled'].includes(status)) finish(status)
  },
  approval: (request, answer) => {
    const deny = request.options.find((o) =>
      ['decline', 'deny', 'reject_once', 'cancel'].includes(o.id),
    )
    if (deny) answer(deny.id)
    else {
      console.log('Unexpected permission request; stopping smoke')
      finish('failed')
    }
  },
})
const timeout = setTimeout(() => finish('timeout'), 60000)
try {
  await adapter.start()
  console.log('Available models:', adapter.models.length)
  await adapter.send(
    'Teste de conectividade. Não use ferramentas, não leia arquivos, não execute comandos. Responda somente TERABYTE_OK.',
  )
  const result = await done
  console.log('Live smoke:', result)
  if (result !== 'completed') process.exitCode = 1
} catch (error) {
  console.log('Live smoke unavailable:', (error as Error).message)
  process.exitCode = 1
} finally {
  clearTimeout(timeout)
  adapter.close()
}
