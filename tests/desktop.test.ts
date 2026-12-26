import { describe, expect, it, vi } from 'vitest'
import { inspectDesktopPackages } from '../src/main/providers/desktop'

const pkg = (name = 'OpenAI.ChatGPT', version = '1.0.0.0') => ({
  Name: name,
  Version: version,
  InstallLocation: `D:\\Apps com espaços\\${name}_${version}`,
})

describe('descoberta do aplicativo no Windows', () => {
  it('distingue aplicativo instalado de motor disponível', async () => {
    expect(await inspectDesktopPackages(JSON.stringify(pkg()), async () => false)).toEqual({
      status: 'detected',
      packageName: 'OpenAI.ChatGPT',
      version: '1.0.0.0',
    })
  })
  it('aceita instalação em outro volume e prefere versão numérica mais recente', async () => {
    const result = await inspectDesktopPackages(
      JSON.stringify([pkg('OpenAI.Codex', '9.0.0.0'), pkg('OpenAI.Codex', '10.0.0.0')]),
      async () => true,
    )
    expect(result.runtimePath).toBe(
      'D:\\Apps com espaços\\OpenAI.Codex_10.0.0.0\\app\\resources\\codex.exe',
    )
  })
  it('procura outro pacote quando o mais recente não contém o motor', async () => {
    const result = await inspectDesktopPackages(
      JSON.stringify([pkg('OpenAI.ChatGPT', '10.0.0.0'), pkg('OpenAI.Codex', '9.0.0.0')]),
      async (path) => path.includes('OpenAI.Codex'),
    )
    expect(result.packageName).toBe('OpenAI.Codex')
    expect(result.runtimePath).toBeTruthy()
  })
  it('ignora pacotes auxiliares, caminhos relativos e registros inválidos', async () => {
    const isFile = vi.fn(async () => true)
    const result = await inspectDesktopPackages(
      JSON.stringify([
        pkg('OpenAI.CodexPrimaryRuntime'),
        { ...pkg(), InstallLocation: '..\\fake' },
        null,
        {},
      ]),
      isFile,
    )
    expect(result.status).toBe('not-found')
    expect(isFile).not.toHaveBeenCalled()
  })
  it('aceita inventário vazio e BOM do PowerShell', async () => {
    expect((await inspectDesktopPackages('', async () => false)).status).toBe('not-found')
    expect((await inspectDesktopPackages('\uFEFF[]', async () => false)).status).toBe('not-found')
  })
  it('não transforma JSON inválido em detecção bem-sucedida', async () => {
    await expect(inspectDesktopPackages('broken', async () => true)).rejects.toThrow()
  })
})
