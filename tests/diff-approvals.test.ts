import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  buildParsedDiffFiles,
  buildSplitRows,
  computeDiffFromTexts,
  parseUnifiedDiff,
} from '../src/shared/diff'
import {
  extractAcpPermissionApproval,
  extractCodexFileChangeApproval,
} from '../src/main/providers/approval-diffs'

let tempRoot: string | undefined
afterEach(async () => {
  if (tempRoot) {
    if (!resolve(tempRoot).startsWith(join(tmpdir(), 'terabyte-diff-'))) {
      throw new Error('Unsafe cleanup')
    }
    await rm(tempRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    tempRoot = undefined
  }
})

describe('motor e parser de diff', () => {
  it('calcula hunks, destaques inline e linhas lado a lado entre texto atual e proposto', () => {
    const oldText = ['const a = 1', 'const title = "antigo"', 'const c = 3'].join('\n')
    const newText = ['const a = 1', 'const title = "proposto"', 'const d = 4', 'const c = 3'].join(
      '\n',
    )

    const hunks = computeDiffFromTexts(oldText, newText)
    expect(hunks).toHaveLength(1)
    const removed = hunks[0].lines.find((l) => l.kind === 'removed')
    const added = hunks[0].lines.filter((l) => l.kind === 'added')
    expect(removed?.content).toBe('const title = "antigo"')
    expect(removed?.spans?.some((s) => s.changed && s.text.includes('antigo'))).toBe(true)
    expect(added).toHaveLength(2)
    expect(added[0].spans?.some((s) => s.changed && s.text.includes('proposto'))).toBe(true)

    const split = buildSplitRows(hunks[0])
    expect(split[0].left?.kind).toBe('context')
    expect(split[0].right?.kind).toBe('context')
    expect(split[1].left?.kind).toBe('removed')
    expect(split[1].right?.kind).toBe('added')
    expect(split[2].left).toBeUndefined()
    expect(split[2].right?.content).toBe('const d = 4')
  })

  it('interpreta diff unificado do Git e lista arquivos não rastreados', () => {
    const raw = [
      'diff --git a/src/app.ts b/src/app.ts',
      'index 1111111..2222222 100644',
      '--- a/src/app.ts',
      '+++ b/src/app.ts',
      '@@ -1,3 +1,3 @@',
      ' export const ok = true',
      '-export const version = 1',
      '+export const version = 2',
      ' export const end = true',
      '',
      'Arquivos novos (não rastreados):',
      'src/novo.ts',
    ].join('\n')

    const parsed = parseUnifiedDiff(raw)
    expect(parsed.files).toHaveLength(1)
    expect(parsed.files[0].path).toBe('src/app.ts')
    expect(parsed.files[0].additions).toBe(1)
    expect(parsed.files[0].deletions).toBe(1)
    expect(parsed.untracked).toEqual(['src/novo.ts'])
  })

  it('interpreta patches no formato apply_patch do Codex', () => {
    const patch = [
      '*** Begin Patch',
      '*** Update File: src/hello.ts',
      '@@',
      ' const msg = 1',
      '-console.log("antes")',
      '+console.log("depois")',
      '*** Add File: src/extra.ts',
      '+export const extra = true',
      '*** End Patch',
    ].join('\n')

    const parsed = parseUnifiedDiff(patch)
    expect(parsed.files).toHaveLength(2)
    expect(parsed.files[0]).toMatchObject({
      path: 'src/hello.ts',
      changeType: 'modify',
      additions: 1,
      deletions: 1,
    })
    expect(parsed.files[1]).toMatchObject({
      path: 'src/extra.ts',
      changeType: 'create',
      additions: 1,
      deletions: 0,
    })
  })
})

describe('extração de diffs em solicitações de permissão', () => {
  it('extrai alterações estruturadas do Codex combinando item rastreado e params', async () => {
    const worktree = resolve('C:/fake-project')
    const tracked = {
      id: 'item-1',
      type: 'fileChange',
      changes: [
        {
          path: join(worktree, 'src', 'index.ts'),
          kind: 'update',
          diff: ['@@ -1,2 +1,2 @@', '-const x = 1', '+const x = 2', ' export { x }'].join('\n'),
        },
      ],
    }

    const result = await extractCodexFileChangeApproval(
      worktree,
      { itemId: 'item-1', reason: 'Atualizar constante' },
      tracked,
    )

    expect(result.kind).toBe('edit')
    expect(result.title).toBe('Permissão para editar index.ts')
    expect(result.detail).toBe('Atualizar constante')
    expect(result.diffs).toHaveLength(1)
    expect(result.diffs[0].path).toBe('src/index.ts')

    const parsed = buildParsedDiffFiles(result.diffs)
    expect(parsed[0].additions).toBe(1)
    expect(parsed[0].deletions).toBe(1)
  })

  it('extrai blocos diff oficiais do ACP e compara escrita completa com o arquivo local', async () => {
    tempRoot = await mkdtemp(join(tmpdir(), 'terabyte-diff-'))
    const workspace = join(tempRoot, 'workspace')
    await mkdir(join(workspace, 'src'), { recursive: true })
    await writeFile(join(workspace, 'src', 'demo.ts'), 'export const a = 1\nexport const b = 2\n')
    await writeFile(join(tempRoot, 'secret.txt'), 'SEGREDO_FORA_DO_PROJETO')

    const acpDiff = await extractAcpPermissionApproval(workspace, {
      toolCallId: 'tc-1',
      kind: 'edit',
      title: 'Editar demo.ts',
      content: [
        {
          type: 'diff',
          path: join(workspace, 'src', 'demo.ts'),
          oldText: 'export const a = 1\n',
          newText: 'export const a = 99\n',
        },
      ],
    })
    expect(acpDiff.kind).toBe('edit')
    expect(acpDiff.diffs).toHaveLength(1)
    expect(acpDiff.diffs[0].path).toBe('src/demo.ts')
    expect(acpDiff.diffs[0].oldText).toContain('a = 1')
    expect(acpDiff.diffs[0].newText).toContain('a = 99')

    const writeDiff = await extractAcpPermissionApproval(workspace, {
      toolCallId: 'tc-2',
      kind: 'edit',
      title: 'Atualizar demo.ts',
      rawInput: {
        TargetFile: 'src/demo.ts',
        CodeContent: 'export const a = 1\nexport const b = 3\n',
      },
    })
    expect(writeDiff.diffs).toHaveLength(1)
    expect(writeDiff.diffs[0].changeType).toBe('modify')
    expect(writeDiff.diffs[0].oldText).toContain('b = 2')
    expect(writeDiff.diffs[0].newText).toContain('b = 3')

    // Isolamento: não deve ler arquivos fora do projeto ao montar o diff
    const escaped = await extractAcpPermissionApproval(workspace, {
      toolCallId: 'tc-3',
      kind: 'edit',
      title: 'Escrita fora do projeto',
      rawInput: {
        TargetFile: '../secret.txt',
        CodeContent: 'novo conteúdo',
      },
    })
    expect(escaped.diffs[0].oldText).not.toContain('SEGREDO_FORA_DO_PROJETO')
    expect(escaped.diffs[0].oldText).toBe('')
  })
})
