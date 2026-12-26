import { expect, it } from 'vitest'
import { resolve } from 'node:path'
import { CodexAdapter, AntigravityAdapter } from '../src/main/providers/adapters'
import type { Run } from '../src/shared/types'
for (const provider of ['codex', 'antigravity'] as const) {
  it(`${provider}: negociação, aprovação, resposta e conclusão`, async () => {
    const statuses: string[] = [],
      messages: string[] = []
    const run: Run = {
      id: 'test',
      projectId: 'p',
      title: 'test',
      provider,
      model: '',
      autonomy: 'approve',
      status: 'starting',
      worktree: process.cwd(),
      branch: 'test',
      baseCommit: 'abc',
      createdAt: '',
    }
    const Adapter = provider === 'codex' ? CodexAdapter : AntigravityAdapter
    const adapter = new Adapter(
      {
        executable: process.execPath,
        args: [resolve('tests/fixtures/cli.mjs')],
        path: process.execPath,
      },
      run,
      {
        event: (_kind, text) => messages.push(text),
        remote: (id) => expect(id).toBeTruthy(),
        status: (status) => statuses.push(status),
        approval: (request, answer) => {
          expect(request.runId).toBe('test')
          answer(request.options[0].id)
        },
      },
    )
    try {
      await adapter.start()
      expect(adapter.models[0].id).toBe('test-model')
      if (provider === 'codex') {
        expect(adapter.models[0].efforts).toEqual(['low', 'medium', 'high'])
        expect(adapter.models[0].defaultEffort).toBe('medium')
        await expect(adapter.setModel('test-model', 'xhigh')).rejects.toThrow(
          'Esforço indisponível',
        )
      }
      await expect(adapter.setModel('invalid')).rejects.toThrow('Modelo indisponível')
      await adapter.setModel('test-model', 'high')
      await adapter.send('Teste de protocolo')
      await expect.poll(() => statuses).toContain('completed')
      expect(
        messages.some((m) =>
          m.includes(provider === 'codex' ? 'Resposta controlada (high).' : 'Resposta controlada.'),
        ),
      ).toBe(true)
    } finally {
      adapter.close()
    }
  })
}
