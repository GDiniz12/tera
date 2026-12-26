import { tmpdir } from 'node:os'
import { app, shell } from 'electron'
import type { ModelOption, Provider } from '../../shared/types'
import { JsonRpc } from './rpc'
import { resolveCommand, spawnCommand } from './process'
import { normalizeModels } from './models'

export async function client(
  provider: Provider,
  configured: string,
  cwd?: string,
): Promise<JsonRpc> {
  const command = await resolveCommand(provider, configured)
  const workingDir = cwd || app?.getPath?.('userData') || tmpdir()
  const rpc = new JsonRpc(
    spawnCommand(command, provider === 'codex' ? ['app-server'] : ['acp'], workingDir),
  )
  const params =
    provider === 'codex'
      ? { clientInfo: { name: 'terabyte', title: 'Tera', version: '0.1.0' }, capabilities: {} }
      : {
          protocolVersion: 1,
          clientInfo: { name: 'terabyte', version: '0.1.0' },
          clientCapabilities: {
            fs: { readTextFile: false, writeTextFile: false },
            terminal: false,
          },
        }
  try {
    const init = await rpc.request('initialize', params)
    if (provider === 'codex') rpc.notify('initialized')
    ;(rpc as JsonRpc & { authMethods?: Array<{ id: string; name: string }> }).authMethods =
      init.authMethods ?? []
    return rpc
  } catch (error) {
    rpc.close()
    throw error
  }
}

export async function providerAuthStatus(
  provider: Provider,
  configured: string,
  cwd?: string,
): Promise<{ connected: boolean; accountLabel?: string; models: ModelOption[] }> {
  const workingDir = cwd || app?.getPath?.('userData') || tmpdir()
  const rpc = await client(provider, configured, workingDir)
  try {
    if (provider === 'codex') {
      const result = await rpc.request('account/read', { refreshToken: false })
      const connected = Boolean(result.account) || result.requiresOpenaiAuth === false
      const accountLabel =
        result.account?.email ?? (result.account?.type === 'chatgpt' ? 'ChatGPT' : undefined)
      if (!connected) return { connected: false, models: [] }
      const listed = await rpc.request('model/list', {}, 15000).catch(() => ({ data: [] }))
      return {
        connected: true,
        accountLabel,
        models: normalizeModels(listed.data ?? []),
      }
    }
    try {
      const session = await rpc.request('session/new', { cwd: workingDir, mcpServers: [] }, 15000)
      const accountLabel =
        typeof session._meta?.antigravity?.tier?.name === 'string'
          ? session._meta.antigravity.tier.name
          : undefined
      return {
        connected: true,
        accountLabel,
        models: normalizeModels(session.models?.availableModels ?? []),
      }
    } catch {
      return { connected: false, models: [] }
    }
  } finally {
    rpc.close()
  }
}

export async function connectProvider(provider: Provider, configured: string): Promise<void> {
  const rpc = await client(provider, configured)
  let loginTimer: ReturnType<typeof setTimeout> | undefined
  try {
    if (provider === 'codex') {
      const current = await rpc.request('account/read', { refreshToken: false })
      if (current.account || current.requiresOpenaiAuth === false) return
      const done = new Promise<void>((resolve, reject) => {
        loginTimer = setTimeout(() => reject(new Error('Tempo de login esgotado.')), 180000)
        rpc.on('notification', (message: { method: string; params?: { success?: boolean } }) => {
          if (message.method !== 'account/login/completed') return
          clearTimeout(loginTimer)
          if (message.params?.success) resolve()
          else reject(new Error('O login do Codex não foi concluído.'))
        })
      })
      const login = await rpc.request('account/login/start', {
        type: 'chatgpt',
        useHostedLoginSuccessPage: true,
        appBrand: 'chatgpt',
      })
      const url = new URL(login.authUrl)
      if (url.protocol !== 'https:') throw new Error('A CLI retornou uma URL de login inválida.')
      await shell.openExternal(url.toString())
      await done
      const result = await rpc.request('account/read', { refreshToken: false })
      if (!result.account && result.requiresOpenaiAuth !== false)
        throw new Error('A conta não foi confirmada pelo Codex.')
    } else {
      const methods =
        (rpc as JsonRpc & { authMethods?: Array<{ id: string; name: string }> }).authMethods ?? []
      const method =
        methods.find((item) => item.id === 'oauth-personal') ??
        methods.find((item) => item.id === 'gemini-api-key')
      if (!method) throw new Error('Esta CLI não oferece um método de autenticação compatível.')
      await rpc.request('authenticate', { methodId: method.id }, 180000)
    }
  } finally {
    clearTimeout(loginTimer)
    rpc.close()
  }
}
