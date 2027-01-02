import { describe, expect, it, vi } from 'vitest'
import {
  inspectDesktopPackages,
  inspectOpenCodeDesktopInstallations,
  parseOpenCodeUninstallEntries,
} from '../src/main/providers/desktop'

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

describe('descoberta do aplicativo OpenCode Desktop', () => {
  it('lê registros do Uninstall no Windows usando InstallLocation ou DisplayIcon', () => {
    const raw = JSON.stringify([
      {
        DisplayName: 'OpenCode',
        InstallLocation: '',
        DisplayIcon: '"C:\\Users\\dev\\AppData\\Local\\OpenCode\\OpenCode.exe",0',
        DisplayVersion: '1.2.0',
      },
      {
        DisplayName: 'OpenCode Desktop',
        InstallLocation: 'D:\\Apps\\OpenCode\\',
        DisplayVersion: '1.10.0',
      },
      {
        DisplayName: 'Other App',
        InstallLocation: 'C:\\Other',
        DisplayVersion: '9.9.9',
      },
    ])
    expect(parseOpenCodeUninstallEntries(raw)).toEqual([
      { packageName: 'OpenCode Desktop', installDir: 'D:\\Apps\\OpenCode', version: '1.10.0' },
      {
        packageName: 'OpenCode',
        installDir: 'C:\\Users\\dev\\AppData\\Local\\OpenCode',
        version: '1.2.0',
      },
    ])
  })

  it('localiza o motor sidecar opencode-cli.exe dentro do aplicativo instalado', async () => {
    const result = await inspectOpenCodeDesktopInstallations(
      [{ packageName: 'OpenCode', installDir: 'C:\\Users\\dev\\AppData\\Local\\OpenCode', version: '1.2.0' }],
      async (p) => p.endsWith('opencode-cli.exe'),
      'win32',
    )
    expect(result).toEqual({
      status: 'detected',
      packageName: 'OpenCode',
      version: '1.2.0',
      runtimePath: 'C:\\Users\\dev\\AppData\\Local\\OpenCode\\opencode-cli.exe',
    })
  })

  it('distingue aplicativo OpenCode instalado sem motor sidecar acessível', async () => {
    const result = await inspectOpenCodeDesktopInstallations(
      [{ packageName: 'OpenCode', installDir: 'C:\\Program Files\\OpenCode', version: '1.2.0' }],
      async (p) => p.endsWith('OpenCode.exe'),
      'win32',
    )
    expect(result).toEqual({
      status: 'detected',
      packageName: 'OpenCode',
      version: '1.2.0',
    })
  })

  it('detecta OpenCode.app no macOS com sidecar em Contents/MacOS/opencode-cli', async () => {
    const result = await inspectOpenCodeDesktopInstallations(
      [{ packageName: 'OpenCode', installDir: '/Applications/OpenCode.app' }],
      async (p) => p === '/Applications/OpenCode.app/Contents/MacOS/opencode-cli',
      'darwin',
    )
    expect(result).toEqual({
      status: 'detected',
      packageName: 'OpenCode',
      runtimePath: '/Applications/OpenCode.app/Contents/MacOS/opencode-cli',
    })
  })
})
