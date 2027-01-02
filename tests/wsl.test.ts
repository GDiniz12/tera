import { afterEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  buildWslHomeShortcutPath,
  buildWslProfileId,
  buildWslUncPath,
  formatWslDisplayPath,
  isWslPath,
  parseWslHomeShortcutPath,
  parseWslPath,
  parseWslProfileId,
} from '../src/shared/wsl'
import { decodeWslOutput, parseWslListVerbose } from '../src/main/wsl'
import { listDirectories } from '../src/main/directory-browser'
import { resolveTerminalLaunch, type ResolvedProfile } from '../src/main/terminal'
import { isInside } from '../src/main/files'
import { schemas } from '../src/shared/validation'

const directories: string[] = []

async function scratch() {
  const path = await mkdtemp(join(tmpdir(), 'terabyte-wsl-test-'))
  directories.push(path)
  return path
}

afterEach(async () => {
  for (const path of directories.splice(0)) {
    if (!resolve(path).startsWith(join(tmpdir(), 'terabyte-wsl-test-'))) {
      throw new Error('Unsafe test cleanup')
    }
    await rm(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})

describe('utilitários de caminhos WSL', () => {
  it('faz parse de caminhos \\\\wsl.localhost e \\\\wsl$', () => {
    expect(parseWslPath('\\\\wsl.localhost\\Ubuntu\\home\\dev\\app')).toEqual({
      distro: 'Ubuntu',
      linuxPath: '/home/dev/app',
      host: 'wsl.localhost',
    })
    expect(parseWslPath('\\\\wsl$\\Debian\\var\\www\\')).toEqual({
      distro: 'Debian',
      linuxPath: '/var/www',
      host: 'wsl$',
    })
    expect(parseWslPath('\\\\wsl.localhost\\Ubuntu')).toEqual({
      distro: 'Ubuntu',
      linuxPath: '/',
      host: 'wsl.localhost',
    })
    expect(parseWslPath('C:\\Users\\dev\\app')).toBeNull()
    expect(isWslPath('\\\\wsl.localhost\\Ubuntu\\home\\dev')).toBe(true)
    expect(isWslPath('C:\\Users\\dev')).toBe(false)
  })

  it('constrói e formata caminhos WSL e atalhos de perfil/home', () => {
    expect(buildWslUncPath('Ubuntu', '/home/dev/app')).toBe(
      '\\\\wsl.localhost\\Ubuntu\\home\\dev\\app',
    )
    expect(buildWslUncPath('Ubuntu', '/')).toBe('\\\\wsl.localhost\\Ubuntu')
    expect(formatWslDisplayPath('\\\\wsl.localhost\\Ubuntu\\home\\dev\\app')).toBe(
      'WSL (Ubuntu): /home/dev/app',
    )
    expect(parseWslProfileId(buildWslProfileId('Ubuntu-24.04'))).toBe('Ubuntu-24.04')
    expect(parseWslHomeShortcutPath(buildWslHomeShortcutPath('Ubuntu'))).toBe('Ubuntu')
  })

  it('mantém isolamento isInside para caminhos UNC do WSL', () => {
    const root = '\\\\wsl.localhost\\Ubuntu\\home\\dev\\app'
    expect(isInside(root, '\\\\wsl.localhost\\Ubuntu\\home\\dev\\app\\src\\index.ts')).toBe(true)
    expect(isInside(root, '\\\\wsl.localhost\\Ubuntu\\home\\dev\\other')).toBe(false)
  })
})

describe('detecção de distros WSL (wsl.exe -l -v)', () => {
  it('decodifica saída UTF-16LE com BOM e filtra distros auxiliares do Docker', () => {
    const text = [
      '  NAME                   STATE           VERSION',
      '* Ubuntu-24.04           Running         2',
      '  Debian                 Stopped         2',
      '  docker-desktop         Running         2',
      '  docker-desktop-data    Stopped         2',
    ].join('\r\n')
    const buffer = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')])
    const decoded = decodeWslOutput(buffer)
    expect(parseWslListVerbose(decoded)).toEqual([
      {
        name: 'Ubuntu-24.04',
        isDefault: true,
        state: 'Running',
        version: 2,
        rootPath: '\\\\wsl.localhost\\Ubuntu-24.04',
      },
      {
        name: 'Debian',
        isDefault: false,
        state: 'Stopped',
        version: 2,
        rootPath: '\\\\wsl.localhost\\Debian',
      },
    ])
  })

  it('aceita cabeçalho localizado em português', () => {
    const text = ['  NOME      ESTADO     VERSÃO', '* Ubuntu    Parado     2'].join('\r\n')
    const distros = parseWslListVerbose(text)
    expect(distros).toHaveLength(1)
    expect(distros[0].name).toBe('Ubuntu')
    expect(distros[0].isDefault).toBe(true)
  })
})

describe('navegador de diretórios', () => {
  it('lista apenas subpastas, respeita toggle de pastas ocultas e rejeita arquivos', async () => {
    const root = await scratch()
    await mkdir(join(root, 'alpha'))
    await mkdir(join(root, 'beta'))
    await mkdir(join(root, '.hidden-dir'))
    await writeFile(join(root, 'readme.md'), 'hello', 'utf8')

    const visibleOnly = await listDirectories(root, false)
    expect(visibleOnly.entries.map((entry) => entry.name)).toEqual(['alpha', 'beta'])
    expect(visibleOnly.parentPath).toBeTruthy()

    const withHidden = await listDirectories(root, true)
    expect(withHidden.entries.map((entry) => entry.name)).toEqual([
      '.hidden-dir',
      'alpha',
      'beta',
    ])
    expect(withHidden.entries[0].hidden).toBe(true)

    await expect(listDirectories(join(root, 'readme.md'))).rejects.toThrow(
      'O caminho informado não é uma pasta.',
    )
    await expect(listDirectories(join(root, 'nao-existe'))).rejects.toThrow(
      'Pasta não encontrada ou inacessível',
    )
  })
})

describe('resolução de terminal para projetos WSL e Windows', () => {
  const profiles: ResolvedProfile[] = [
    {
      id: 'pwsh',
      name: 'PowerShell 7',
      executable: 'C:\\Program Files\\PowerShell\\7\\pwsh.exe',
      args: ['-NoLogo'],
      isDefault: true,
    },
    {
      id: 'cmd',
      name: 'Prompt de Comando',
      executable: 'C:\\Windows\\System32\\cmd.exe',
      args: [],
      isDefault: false,
    },
    {
      id: 'wsl:Ubuntu',
      name: 'WSL (Ubuntu)',
      executable: 'C:\\Windows\\System32\\wsl.exe',
      args: ['-d', 'Ubuntu'],
      wslDistro: 'Ubuntu',
      isDefault: false,
    },
  ]

  it('seleciona automaticamente o perfil WSL da distro em projetos WSL', () => {
    const launch = resolveTerminalLaunch({
      profiles,
      cwd: '\\\\wsl.localhost\\Ubuntu\\home\\dev\\meu-app',
      defaultProfileId: 'pwsh',
      hostHomeDir: 'C:\\Users\\dev',
    })
    expect(launch.profile.id).toBe('wsl:Ubuntu')
    expect(launch.args).toEqual(['-d', 'Ubuntu', '--cd', '/home/dev/meu-app'])
    expect(launch.spawnCwd).toBe('C:\\Users\\dev')
  })

  it('bloqueia cmd.exe em projetos WSL com mensagem clara', () => {
    expect(() =>
      resolveTerminalLaunch({
        profiles,
        cwd: '\\\\wsl.localhost\\Ubuntu\\home\\dev\\meu-app',
        profileId: 'cmd',
        hostHomeDir: 'C:\\Users\\dev',
      }),
    ).toThrow('O Prompt de Comando (cmd.exe) não suporta caminhos de rede ou WSL')
  })

  it('permite PowerShell manualmente em projetos WSL e perfil WSL em projetos Windows', () => {
    const pwshInWsl = resolveTerminalLaunch({
      profiles,
      cwd: '\\\\wsl.localhost\\Ubuntu\\home\\dev\\meu-app',
      profileId: 'pwsh',
      hostHomeDir: 'C:\\Users\\dev',
    })
    expect(pwshInWsl.profile.id).toBe('pwsh')
    expect(pwshInWsl.spawnCwd).toBe('\\\\wsl.localhost\\Ubuntu\\home\\dev\\meu-app')

    const wslInWindows = resolveTerminalLaunch({
      profiles,
      cwd: 'C:\\Users\\dev\\projeto-win',
      profileId: 'wsl:Ubuntu',
      hostHomeDir: 'C:\\Users\\dev',
    })
    expect(wslInWindows.profile.id).toBe('wsl:Ubuntu')
    expect(wslInWindows.args).toEqual(['-d', 'Ubuntu'])
    expect(wslInWindows.spawnCwd).toBe('C:\\Users\\dev\\projeto-win')
  })
})

describe('schemas IPC do seletor de pastas', () => {
  it('valida directoryRoots, listDirectories e openProject', () => {
    expect(schemas.directoryRoots.parse(undefined)).toBeUndefined()
    expect(schemas.listDirectories.parse({ path: 'C:\\Users\\dev', showHidden: true })).toEqual({
      path: 'C:\\Users\\dev',
      showHidden: true,
    })
    expect(() => schemas.listDirectories.parse({ path: '   ' })).toThrow()
    expect(schemas.openProject.parse(undefined)).toBeUndefined()
    expect(schemas.openProject.parse({ path: '\\\\wsl.localhost\\Ubuntu\\home\\dev' })).toEqual({
      path: '\\\\wsl.localhost\\Ubuntu\\home\\dev',
    })
  })
})
