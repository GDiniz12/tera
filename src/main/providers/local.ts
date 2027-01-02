import { randomUUID } from 'node:crypto'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import { basename, delimiter, dirname, extname, join, relative } from 'node:path'
import type {
  ApprovalDiffFile,
  ApprovalOption,
  Autonomy,
  LocalDiscovery,
  LocalRuntimeDetection,
  LocalRuntimeId,
  ModelOption,
  QuestionResponse,
  Run,
  UserQuestion,
} from '../../shared/types'
import { evaluateCommandPermission, extractCommandPattern } from '../../shared/permissions'
import {
  isImageAttachment,
  readAttachmentBase64,
  readAttachmentTextPreview,
  type ResolvedAttachment,
} from '../attachments'
import { listFiles, safePath, searchFiles } from '../files'
import { killTree } from './process'
import { normalizeModels } from './models'
import {
  composePlatformInstructions,
  type Adapter,
  type AdapterHooks,
} from './adapters'
import { formatLocalQuestionAnswers, parseLocalAskUserQuestions } from './questions'

const MAX_TOOL_STEPS = 25
const MAX_TOOL_OUTPUT = 20_000
const COMMAND_TIMEOUT_MS = 120_000

export const DEFAULT_LOCAL_ENDPOINTS: readonly {
  id: Exclude<LocalRuntimeId, 'custom'>
  url: string
  label: string
}[] = [
  { id: 'ollama', url: 'http://127.0.0.1:11434', label: 'Ollama' },
  { id: 'lmstudio', url: 'http://127.0.0.1:1234', label: 'LM Studio' },
  { id: 'llamacpp', url: 'http://127.0.0.1:8080', label: 'llama.cpp / Servidor local' },
  { id: 'vllm', url: 'http://127.0.0.1:8000', label: 'vLLM' },
  { id: 'jan', url: 'http://127.0.0.1:1337', label: 'Jan' },
  { id: 'gpt4all', url: 'http://127.0.0.1:4891', label: 'GPT4All' },
] as const

export interface LocalDiscoveryResult {
  available: boolean
  connected: boolean
  baseUrl: string
  version: string
  accountLabel?: string
  models: ModelOption[]
  local: LocalDiscovery
  error?: string
}

export interface DiscoverLocalOptions {
  homeDir?: string
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  endpoints?: readonly { id: LocalRuntimeId; url: string; label: string }[]
  skipInstalledScan?: boolean
  apiKey?: string | null
  autoStart?: boolean
}

export interface LocalAdapterOptions {
  apiKey?: string | null
  autoStart?: boolean
  timeoutMs?: number
}

interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | Record<string, unknown>[] | null
  tool_calls?: {
    id: string
    type: 'function'
    function: { name: string; arguments: string }
  }[]
  tool_call_id?: string
}

const LOCAL_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Lê o conteúdo de um arquivo dentro do diretório do projeto.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Caminho relativo ao diretório do projeto.' },
          start_line: { type: 'integer', description: 'Linha inicial opcional (1-based).' },
          end_line: { type: 'integer', description: 'Linha final opcional (1-based, inclusiva).' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_files',
      description: 'Lista arquivos e pastas dentro de um diretório do projeto.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Diretório relativo ao projeto (vazio para raiz).' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_files',
      description: 'Busca arquivos pelo nome ou caminho no projeto.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Trecho do nome ou caminho do arquivo.' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'edit_file',
      description: 'Substitui uma ocorrência exata de texto em um arquivo existente do projeto.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Caminho relativo ao projeto.' },
          old_text: { type: 'string', description: 'Trecho exato atual a ser substituído.' },
          new_text: { type: 'string', description: 'Novo conteúdo para substituir old_text.' },
        },
        required: ['path', 'old_text', 'new_text'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Cria um novo arquivo ou sobrescreve completamente um arquivo no projeto.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Caminho relativo ao projeto.' },
          content: { type: 'string', description: 'Conteúdo completo do arquivo.' },
        },
        required: ['path', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_command',
      description: 'Executa um comando no diretório do projeto (ex: testes, build, lint).',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Comando a executar.' },
        },
        required: ['command'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ask_user',
      description:
        'Faz uma ou mais perguntas ao usuário com opções clicáveis e/ou campo de texto livre quando precisar de esclarecimento ou decisão antes de continuar.',
      parameters: {
        type: 'object',
        properties: {
          questions: {
            type: 'array',
            description: 'Lista de perguntas para o usuário.',
            items: {
              type: 'object',
              properties: {
                header: { type: 'string', description: 'Rótulo curto do tema (opcional).' },
                question: { type: 'string', description: 'Texto claro da pergunta.' },
                multiSelect: {
                  type: 'boolean',
                  description: 'Permite selecionar mais de uma opção.',
                },
                allowOther: {
                  type: 'boolean',
                  description: 'Permite o usuário digitar uma resposta personalizada (padrão: true).',
                },
                options: {
                  type: 'array',
                  description: 'Opções clicáveis para o usuário escolher.',
                  items: {
                    type: 'object',
                    properties: {
                      label: { type: 'string', description: 'Texto da opção.' },
                      description: {
                        type: 'string',
                        description: 'Explicação curta da opção (opcional).',
                      },
                    },
                    required: ['label'],
                  },
                },
              },
              required: ['question'],
            },
          },
        },
        required: ['questions'],
      },
    },
  },
] as const

function truncatePattern(pattern: string, max = 40): string {
  return pattern.length > max ? `${pattern.slice(0, max - 1)}…` : pattern
}

export function normalizeLocalBaseUrl(raw: string): { rootUrl: string; v1Url: string } {
  const trimmed = raw.trim().replace(/\/+$/, '')
  const parsed = new URL(trimmed)
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('URL do servidor local inválida. Use http:// ou https://.')
  }
  const normalized = parsed.toString().replace(/\/+$/, '')
  if (normalized.endsWith('/v1')) {
    return { rootUrl: normalized.slice(0, -3), v1Url: normalized }
  }
  return { rootUrl: normalized, v1Url: `${normalized}/v1` }
}

function authHeaders(apiKey?: string | null): Record<string, string> {
  const token = (apiKey || process.env.TERA_LOCAL_API_KEY || process.env.OPENAI_API_KEY || '').trim()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

async function fetchJson(url: string, timeoutMs: number, apiKey?: string | null): Promise<any> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json', ...authHeaders(apiKey) },
      signal: controller.signal,
    })
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`)
    }
    return await response.json()
  } finally {
    clearTimeout(timer)
  }
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await fs.access(target)
    return true
  } catch {
    return false
  }
}

async function findExecutableInPath(
  names: string[],
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
): Promise<string | undefined> {
  const pathEnv = env.PATH || env.Path || ''
  if (!pathEnv) return undefined
  const dirs = pathEnv.split(delimiter).filter(Boolean)
  const exts = platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : ['']
  for (const dir of dirs) {
    for (const name of names) {
      for (const ext of exts) {
        const candidate = join(dir, name.endsWith(ext) ? name : `${name}${ext}`)
        if (await pathExists(candidate)) return candidate
      }
    }
  }
  return undefined
}

async function firstExistingPath(candidates: string[]): Promise<string | undefined> {
  for (const candidate of candidates) {
    if (candidate && (await pathExists(candidate))) return candidate
  }
  return undefined
}

async function scanOllamaDiskModels(homeDir: string, env: NodeJS.ProcessEnv): Promise<string[]> {
  const modelsRoot = (env.OLLAMA_MODELS || '').trim() || join(homeDir, '.ollama', 'models')
  const manifestsDir = join(modelsRoot, 'manifests')
  const found: string[] = []
  const seen = new Set<string>()

  async function walk(dir: string, parts: string[]): Promise<void> {
    if (parts.length > 4 || found.length >= 64) return
    let entries
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const next = join(dir, entry.name)
      const nextParts = [...parts, entry.name]
      if (entry.isDirectory()) {
        await walk(next, nextParts)
      } else if (entry.isFile() && nextParts.length >= 2) {
        const tag = nextParts[nextParts.length - 1]
        const model = nextParts[nextParts.length - 2]
        const namespace = nextParts.length >= 3 ? nextParts[nextParts.length - 3] : 'library'
        const registry = nextParts.length >= 4 ? nextParts[0] : 'registry.ollama.ai'
        const label =
          registry === 'registry.ollama.ai' && namespace === 'library'
            ? `${model}:${tag}`
            : `${namespace}/${model}:${tag}`
        if (!seen.has(label)) {
          seen.add(label)
          found.push(label)
        }
      }
    }
  }

  await walk(manifestsDir, [])
  return found.sort((a, b) => a.localeCompare(b))
}

async function readLmStudioDownloadsFolder(homeDir: string): Promise<string | undefined> {
  try {
    const raw = await fs.readFile(join(homeDir, '.lmstudio', 'settings.json'), 'utf8')
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const folder = typeof parsed.downloadsFolder === 'string' ? parsed.downloadsFolder.trim() : ''
    return folder || undefined
  } catch {
    return undefined
  }
}

async function scanGgufModels(dirs: string[], maxDepth = 4): Promise<string[]> {
  const found: string[] = []
  const seen = new Set<string>()

  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > maxDepth || found.length >= 64) return
    let entries
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const next = join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(next, depth + 1)
      } else if (entry.isFile() && extname(entry.name).toLowerCase() === '.gguf') {
        if (/mmproj/i.test(entry.name)) continue
        const name = basename(entry.name, extname(entry.name))
        if (name && !seen.has(name)) {
          seen.add(name)
          found.push(name)
        }
      }
    }
  }

  for (const dir of dirs) {
    if (dir) await walk(dir, 0)
  }
  return found.sort((a, b) => a.localeCompare(b))
}

export async function detectInstalledLocalRuntimes(
  options: Pick<DiscoverLocalOptions, 'homeDir' | 'env' | 'platform'> = {},
): Promise<LocalRuntimeDetection[]> {
  const home = options.homeDir ?? homedir()
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  const localAppData = env.LOCALAPPDATA || ''
  const appData = env.APPDATA || ''
  const programFiles = env.ProgramFiles || ''

  const [
    ollamaBin,
    ollamaModels,
    lmStudioBin,
    lmStudioModels,
    llamaCppBin,
    janPath,
    janModels,
    gpt4allPath,
    gpt4allModels,
  ] = await Promise.all([
    (async () =>
      (await findExecutableInPath(['ollama'], env, platform)) ??
      (await firstExistingPath(
        platform === 'win32'
          ? [
              localAppData ? join(localAppData, 'Programs', 'Ollama', 'ollama.exe') : '',
              programFiles ? join(programFiles, 'Ollama', 'ollama.exe') : '',
            ]
          : platform === 'darwin'
            ? ['/Applications/Ollama.app', '/usr/local/bin/ollama', '/opt/homebrew/bin/ollama']
            : ['/usr/local/bin/ollama', '/usr/bin/ollama'],
      )))(),
    scanOllamaDiskModels(home, env),
    (async () =>
      (await findExecutableInPath(['lms'], env, platform)) ??
      (await firstExistingPath(
        platform === 'win32'
          ? [
              localAppData ? join(localAppData, 'Programs', 'LM Studio', 'LM Studio.exe') : '',
              localAppData ? join(localAppData, 'LM-Studio', 'LM Studio.exe') : '',
              join(home, '.lmstudio'),
            ]
          : platform === 'darwin'
            ? ['/Applications/LM Studio.app', join(home, '.lmstudio')]
            : [join(home, '.lmstudio')],
      )))(),
    (async () => {
      const customFolder = await readLmStudioDownloadsFolder(home)
      const dirs = [
        customFolder ?? '',
        join(home, '.lmstudio', 'models'),
        join(home, '.cache', 'lm-studio', 'models'),
      ].filter(Boolean)
      return scanGgufModels([...new Set(dirs)])
    })(),
    findExecutableInPath(['llama-server', 'llama-cli'], env, platform),
    firstExistingPath(
      platform === 'win32'
        ? [appData ? join(appData, 'Jan') : '', join(home, 'jan')]
        : [join(home, 'jan')],
    ),
    scanGgufModels([join(home, 'jan', 'models')]),
    firstExistingPath(
      platform === 'win32'
        ? [localAppData ? join(localAppData, 'nomic.ai', 'GPT4All') : '']
        : [join(home, '.local', 'share', 'nomic.ai', 'GPT4All')],
    ),
    scanGgufModels(
      platform === 'win32'
        ? [localAppData ? join(localAppData, 'nomic.ai', 'GPT4All') : '']
        : [join(home, '.local', 'share', 'nomic.ai', 'GPT4All')],
      2,
    ),
  ])

  const detected: LocalRuntimeDetection[] = []

  if (ollamaBin || ollamaModels.length > 0) {
    detected.push({
      id: 'ollama',
      label: 'Ollama',
      status: 'installed',
      models: ollamaModels,
      ...(ollamaBin ? { installedPath: ollamaBin } : {}),
    })
  }
  if (lmStudioBin || lmStudioModels.length > 0) {
    detected.push({
      id: 'lmstudio',
      label: 'LM Studio',
      status: 'installed',
      models: lmStudioModels,
      ...(lmStudioBin ? { installedPath: lmStudioBin } : {}),
    })
  }
  if (llamaCppBin) {
    detected.push({
      id: 'llamacpp',
      label: 'llama.cpp',
      status: 'installed',
      models: [],
      installedPath: llamaCppBin,
    })
  }
  if (janPath || janModels.length > 0) {
    detected.push({
      id: 'jan',
      label: 'Jan',
      status: 'installed',
      models: janModels,
      ...(janPath ? { installedPath: janPath } : {}),
    })
  }
  if (gpt4allPath || gpt4allModels.length > 0) {
    detected.push({
      id: 'gpt4all',
      label: 'GPT4All',
      status: 'installed',
      models: gpt4allModels,
      ...(gpt4allPath ? { installedPath: gpt4allPath } : {}),
    })
  }

  return detected
}

interface ProbedEndpointResult {
  id: LocalRuntimeId
  label: string
  available: boolean
  connected: boolean
  baseUrl: string
  version: string
  accountLabel: string
  models: ModelOption[]
  activeModels: string[]
  error?: string
}

async function probeEndpoint(
  rawUrl: string,
  preferredId: LocalRuntimeId,
  preferredLabel?: string,
  timeoutMs = 2000,
): Promise<ProbedEndpointResult | null> {
  const { rootUrl, v1Url } = normalizeLocalBaseUrl(rawUrl)
  const hostLabel = new URL(rootUrl).host

  let models: ModelOption[] = []
  let activeModels: string[] = []
  let version = ''
  let detectedId: LocalRuntimeId = preferredId
  let detectedLabel = preferredLabel

  const ollamaTagsPromise = fetchJson(`${rootUrl}/api/tags`, timeoutMs).catch(() => null)
  const openAiModelsPromise = fetchJson(`${v1Url}/models`, timeoutMs).catch(() => null)
  const ollamaVersionPromise = fetchJson(`${rootUrl}/api/version`, timeoutMs).catch(() => null)
  const ollamaPsPromise = fetchJson(`${rootUrl}/api/ps`, timeoutMs).catch(() => null)
  const lmStudioModelsPromise = fetchJson(`${rootUrl}/api/v0/models`, timeoutMs).catch(() => null)

  const [openAiData, ollamaTags, ollamaVersion, ollamaPs, lmStudioData] = await Promise.all([
    openAiModelsPromise,
    ollamaTagsPromise,
    ollamaVersionPromise,
    ollamaPsPromise,
    lmStudioModelsPromise,
  ])

  if (!openAiData && !ollamaTags && !lmStudioData) return null

  if (ollamaVersion && typeof ollamaVersion.version === 'string') {
    version = `Ollama ${ollamaVersion.version}`
    detectedId = 'ollama'
    detectedLabel = 'Ollama'
  }

  if (Array.isArray(ollamaPs?.models)) {
    activeModels = ollamaPs.models
      .map((item: any) => String(item?.name || item?.model || '').trim())
      .filter(Boolean)
  }

  if (Array.isArray(lmStudioData?.data)) {
    detectedId = 'lmstudio'
    detectedLabel = 'LM Studio'
    const lmModels = lmStudioData.data
      .filter((item: any) => !item?.type || item.type === 'llm' || item.type === 'vlm')
      .map((item: any) => ({
        id: item?.id,
        name: item?.id,
        loaded: item?.state === 'loaded',
      }))
    if (activeModels.length === 0) {
      activeModels = lmModels
        .filter((m: { loaded: boolean; id?: string }) => m.loaded && m.id)
        .map((m: { id: string }) => m.id)
    }
    models = normalizeModels(lmModels)
  }

  if (models.length === 0 && Array.isArray(openAiData?.data)) {
    models = normalizeModels(
      openAiData.data.map((item: any) => ({
        id: item?.id,
        name: item?.name || item?.id,
      })),
    )
  }

  if (models.length === 0 && Array.isArray(ollamaTags?.models)) {
    detectedId = 'ollama'
    detectedLabel = detectedLabel || 'Ollama'
    models = normalizeModels(
      ollamaTags.models.map((item: any) => ({
        id: item?.name || item?.model,
        name: item?.name || item?.model,
      })),
    )
  }

  const runtimeLabel = detectedLabel || 'Servidor local'
  const accountLabel = `${runtimeLabel} (${hostLabel})`
  return {
    id: detectedId,
    label: runtimeLabel,
    available: true,
    connected: models.length > 0,
    baseUrl: rootUrl,
    version: version || 'OpenAI-compatible',
    accountLabel,
    models,
    activeModels,
    ...(models.length === 0
      ? { error: `Servidor encontrado em ${rootUrl}, mas nenhum modelo está carregado.` }
      : {}),
  }
}

function mergeLocalDiscovery(
  running: ProbedEndpointResult[],
  installed: LocalRuntimeDetection[],
  primary?: ProbedEndpointResult,
): LocalDiscovery {
  const byId = new Map<string, LocalRuntimeDetection>()

  for (const item of running) {
    const key = item.id === 'custom' ? `custom:${item.baseUrl}` : item.id
    byId.set(key, {
      id: item.id,
      label: item.label,
      status: 'running',
      url: item.baseUrl,
      version: item.version,
      models: item.models.map((m) => m.id),
      ...(item.activeModels.length > 0 ? { activeModels: item.activeModels } : {}),
    })
  }

  for (const item of installed) {
    const existing = byId.get(item.id)
    if (existing) {
      if (item.installedPath) existing.installedPath = item.installedPath
      if (existing.models.length === 0 && item.models.length > 0) {
        existing.models = item.models
      }
    } else {
      byId.set(item.id, item)
    }
  }

  const runtimes = [...byId.values()].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'running' ? -1 : 1
    return a.label.localeCompare(b.label)
  })

  const modelSet = new Set<string>()
  for (const runtime of runtimes) {
    for (const model of runtime.models) modelSet.add(model)
  }

  const status: LocalDiscovery['status'] =
    running.length > 0
      ? 'running'
      : runtimes.length > 0
        ? 'installed-stopped'
        : 'not-found'

  return {
    status,
    ...(primary ? { activeRuntime: primary.label } : {}),
    runtimes,
    installedModels: [...modelSet],
  }
}

export async function discoverLocalProvider(
  configuredUrl: string,
  options: DiscoverLocalOptions = {},
): Promise<LocalDiscoveryResult> {
  const configured = configuredUrl.trim()
  if (configured) {
    try {
      const result = await probeEndpoint(configured, 'custom', 'Servidor local', 3500)
      if (result) {
        return {
          available: result.available,
          connected: result.connected,
          baseUrl: result.baseUrl,
          version: result.version,
          accountLabel: result.accountLabel,
          models: result.models,
          local: mergeLocalDiscovery([result], [], result),
          ...(result.error ? { error: result.error } : {}),
        }
      }
      const installed = options.skipInstalledScan
        ? []
        : await detectInstalledLocalRuntimes(options)
      return {
        available: false,
        connected: false,
        baseUrl: configured,
        version: '',
        models: [],
        local: mergeLocalDiscovery([], installed),
        error: `Não foi possível conectar ao servidor local em ${configured}. Verifique se o Ollama, LM Studio ou servidor OpenAI-compatible está em execução.`,
      }
    } catch (error: any) {
      return {
        available: false,
        connected: false,
        baseUrl: configured,
        version: '',
        models: [],
        local: { status: 'not-found', runtimes: [], installedModels: [] },
        error: error?.message || 'URL do servidor local inválida.',
      }
    }
  }

  const endpoints = options.endpoints ?? DEFAULT_LOCAL_ENDPOINTS
  const [probeResults, installed] = await Promise.all([
    Promise.all(endpoints.map((entry) => probeEndpoint(entry.url, entry.id, entry.label, 1800))),
    options.skipInstalledScan ? Promise.resolve([]) : detectInstalledLocalRuntimes(options),
  ])

  const running = probeResults.filter((item): item is ProbedEndpointResult => Boolean(item))
  const primary = running.find((item) => item.connected) ?? running[0]
  const local = mergeLocalDiscovery(running, installed, primary)

  if (primary) {
    const models =
      primary.models.length > 0
        ? primary.models
        : normalizeModels(local.installedModels.map((id) => ({ id, name: id })))
    const connected = primary.connected || models.length > 0
    return {
      available: primary.available,
      connected,
      baseUrl: primary.baseUrl,
      version: primary.version,
      accountLabel: primary.accountLabel,
      models,
      local,
      ...(connected ? {} : primary.error ? { error: primary.error } : {}),
    }
  }

  if (local.status === 'installed-stopped') {
    const names = local.runtimes.map((r) => r.label).join(', ')
    const modelsCount = local.installedModels.length
    return {
      available: false,
      connected: false,
      baseUrl: '',
      version: '',
      models: [],
      local,
      error:
        modelsCount > 0
          ? `Detectado na máquina: ${names} (${modelsCount} ${modelsCount === 1 ? 'modelo local encontrado' : 'modelos locais encontrados'}), mas o servidor está parado. Inicie o servidor e clique em Verificar novamente.`
          : `Detectado na máquina: ${names}, mas o servidor local está parado. Inicie o servidor com um modelo carregado e clique em Verificar novamente.`,
    }
  }

  return {
    available: false,
    connected: false,
    baseUrl: '',
    version: '',
    models: [],
    local,
    error:
      'Nenhum servidor ou modelo local detectado na máquina (Ollama, LM Studio, llama.cpp). Inicie um servidor local ou configure a URL abaixo.',
  }
}

export async function ensureLocalServerRunning(
  configuredUrl: string,
  options: DiscoverLocalOptions = {},
): Promise<LocalDiscoveryResult> {
  const initial = await discoverLocalProvider(configuredUrl, options)
  if (initial.available && initial.baseUrl) return initial
  if (options.autoStart === false) return initial
  if (configuredUrl.trim() || initial.local.status !== 'installed-stopped') return initial

  const lmStudio = initial.local.runtimes.find(
    (r) => r.id === 'lmstudio' && r.installedPath && /lms(\.(exe|cmd|bat))?$/i.test(r.installedPath),
  )
  const ollama = initial.local.runtimes.find(
    (r) => r.id === 'ollama' && r.installedPath && /ollama(\.exe)?$/i.test(r.installedPath),
  )

  const target = ollama ?? lmStudio
  if (!target?.installedPath) return initial

  try {
    const args = target.id === 'ollama' ? ['serve'] : ['server', 'start']
    const child = spawn(target.installedPath, args, {
      windowsHide: true,
      shell: false,
      detached: true,
      stdio: 'ignore',
    })
    child.unref()
  } catch {
    return initial
  }

  for (let attempt = 0; attempt < 10; attempt++) {
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 500))
    const retry = await discoverLocalProvider(configuredUrl, {
      ...options,
      skipInstalledScan: true,
    })
    if (retry.available && retry.baseUrl) return retry
  }

  return initial
}

function isToolUnsupportedError(status: number, body: string): boolean {
  if (status < 400 || status >= 500) return false
  return /does not support tools|tools? (is |are )?not supported|function calling.*not supported|unknown field.*tools/i.test(
    body,
  )
}

export class LocalAdapter implements Adapter {
  models: ModelOption[] = []
  private baseUrl = ''
  private messages: ChatMessage[] = []
  private abortController: AbortController | null = null
  private activeChild: ChildProcessWithoutNullStreams | null = null
  private allowEditsForSession = false
  private toolsSupported = true
  private closed = false

  constructor(
    private configuredUrl: string,
    private run: Run,
    private hooks: AdapterHooks,
    initialHistory: { role: 'user' | 'assistant'; text: string }[] = [],
    private readonly options: LocalAdapterOptions = {},
  ) {
    this.messages = [
      {
        role: 'system',
        content: `${composePlatformInstructions(hooks.extraInstructions?.())}\n\nVocê tem acesso a ferramentas para ler, listar, buscar, editar e criar arquivos no diretório do projeto, executar comandos e fazer perguntas estruturadas ao usuário com ask_user quando houver dúvida ou decisão importante. Sempre verifique arquivos relevantes antes de editar.`,
      },
      ...initialHistory
        .filter((entry) => entry.text.trim())
        .map((entry) => ({ role: entry.role, content: entry.text })),
    ]
  }

  async start(): Promise<void> {
    const discovery = await ensureLocalServerRunning(this.configuredUrl, {
      apiKey: this.options.apiKey,
      autoStart: this.options.autoStart,
    })
    if (!discovery.available || !discovery.baseUrl) {
      throw new Error(discovery.error || 'Servidor de modelos locais indisponível.')
    }
    this.baseUrl = discovery.baseUrl
    this.models = discovery.models
    if (this.run.model && this.models.length > 0 && !this.models.some((m) => m.id === this.run.model)) {
      throw new Error('Modelo não encontrado no servidor local.')
    }
    if (!this.run.model && this.models.length > 0) {
      this.run.model = this.models[0].id
    }
    if (!this.run.model) {
      throw new Error('Nenhum modelo disponível no servidor local.')
    }
    this.hooks.remote(this.baseUrl)
  }

  private requestApproval(approval: Parameters<AdapterHooks['approval']>[0]): Promise<string> {
    return new Promise((resolve) => {
      this.hooks.approval(approval, (optionId) => resolve(optionId))
    })
  }

  private requestQuestion(question: UserQuestion): Promise<QuestionResponse> {
    if (!this.hooks.question) return Promise.resolve({ action: 'cancel' })
    const ask = this.hooks.question
    return new Promise((resolve) => {
      ask(question, (response) => resolve(response))
    })
  }

  private async runShellCommand(command: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const executable = process.platform === 'win32' ? 'powershell.exe' : '/bin/sh'
      const args =
        process.platform === 'win32'
          ? ['-NoProfile', '-NonInteractive', '-Command', command]
          : ['-c', command]
      const child = spawn(executable, args, {
        cwd: this.run.worktree,
        windowsHide: true,
        shell: false,
        stdio: 'pipe',
        detached: process.platform !== 'win32',
      })
      this.activeChild = child
      let output = ''
      let timedOut = false
      const append = (chunk: Buffer) => {
        output += chunk.toString('utf8')
        if (output.length > MAX_TOOL_OUTPUT * 2) {
          output = output.slice(-MAX_TOOL_OUTPUT * 2)
        }
      }
      child.stdout.on('data', append)
      child.stderr.on('data', append)
      const timer = setTimeout(() => {
        timedOut = true
        killTree(child)
      }, this.options.timeoutMs ?? COMMAND_TIMEOUT_MS)
      child.on('error', (error) => {
        clearTimeout(timer)
        this.activeChild = null
        reject(error)
      })
      child.on('close', (code) => {
        clearTimeout(timer)
        this.activeChild = null
        const trimmed = output.slice(-MAX_TOOL_OUTPUT)
        if (timedOut) {
          resolve(`Comando excedeu o tempo limite.\n${trimmed}`)
          return
        }
        resolve(`Código de saída: ${code ?? 'sinal'}\n${trimmed}`.trim())
      })
    })
  }

  private async executeToolCall(
    name: string,
    rawArgs: string,
  ): Promise<{ output: string; cancelled?: boolean }> {
    let args: Record<string, any>
    try {
      args = rawArgs.trim() ? JSON.parse(rawArgs) : {}
    } catch {
      return { output: 'Erro: argumentos JSON inválidos para a ferramenta.' }
    }

    if (name === 'read_file') {
      const relPath = typeof args.path === 'string' ? args.path : ''
      if (!relPath) return { output: 'Erro: informe o parâmetro path.' }
      this.hooks.event('tool', `Iniciou: read_file\n${relPath}`)
      try {
        const target = await safePath(this.run.worktree, relPath)
        const content = await fs.readFile(target, 'utf8')
        const lines = content.split('\n')
        const start = typeof args.start_line === 'number' && args.start_line > 0 ? args.start_line : 1
        const end =
          typeof args.end_line === 'number' && args.end_line >= start
            ? Math.min(args.end_line, lines.length)
            : Math.min(lines.length, start + 399)
        const slice = lines.slice(start - 1, end).join('\n').slice(0, MAX_TOOL_OUTPUT)
        const result = `Linhas ${start}-${end} de ${lines.length}:\n${slice}`
        this.hooks.event('tool', `Finalizou: read_file\n${relPath} (${lines.length} linhas)`)
        return { output: result }
      } catch (error: any) {
        return { output: `Erro ao ler arquivo: ${error.message}` }
      }
    }

    if (name === 'list_files') {
      const relPath = typeof args.path === 'string' ? args.path : ''
      this.hooks.event('tool', `Iniciou: list_files\n${relPath || '.'}`)
      try {
        const entries = await listFiles(this.run.worktree, relPath)
        const formatted = entries
          .map((e) => `${e.directory ? '[dir] ' : ''}${e.path}`)
          .join('\n')
          .slice(0, MAX_TOOL_OUTPUT)
        this.hooks.event('tool', `Finalizou: list_files\n${entries.length} itens`)
        return { output: formatted || '(diretório vazio)' }
      } catch (error: any) {
        return { output: `Erro ao listar arquivos: ${error.message}` }
      }
    }

    if (name === 'search_files') {
      const query = typeof args.query === 'string' ? args.query : ''
      this.hooks.event('tool', `Iniciou: search_files\n${query}`)
      try {
        const entries = await searchFiles(this.run.worktree, query)
        const formatted = entries
          .map((e) => e.path)
          .join('\n')
          .slice(0, MAX_TOOL_OUTPUT)
        this.hooks.event('tool', `Finalizou: search_files\n${entries.length} resultados`)
        return { output: formatted || 'Nenhum arquivo encontrado.' }
      } catch (error: any) {
        return { output: `Erro ao buscar arquivos: ${error.message}` }
      }
    }

    if (name === 'edit_file' || name === 'write_file') {
      const relPath = typeof args.path === 'string' ? args.path : ''
      if (!relPath) return { output: 'Erro: informe o parâmetro path.' }
      let target: string
      try {
        target = await safePath(this.run.worktree, relPath, name === 'write_file')
      } catch (error: any) {
        return { output: `Erro de caminho: ${error.message}` }
      }
      const displayPath = relative(this.run.worktree, target).replaceAll('\\', '/')

      let oldText = ''
      let existed: boolean
      try {
        oldText = await fs.readFile(target, 'utf8')
        existed = true
      } catch {
        existed = false
      }

      let nextContent: string
      let diff: ApprovalDiffFile

      if (name === 'edit_file') {
        if (!existed) return { output: `Erro: arquivo ${displayPath} não encontrado.` }
        const findText = typeof args.old_text === 'string' ? args.old_text : ''
        const replaceText = typeof args.new_text === 'string' ? args.new_text : ''
        if (!findText) return { output: 'Erro: informe old_text.' }
        const idx = oldText.indexOf(findText)
        if (idx === -1) {
          return { output: `Erro: trecho old_text não encontrado em ${displayPath}.` }
        }
        nextContent = oldText.slice(0, idx) + replaceText + oldText.slice(idx + findText.length)
        const startLine = oldText.slice(0, idx).split('\n').length
        diff = {
          path: displayPath,
          changeType: 'modify',
          oldText: findText,
          newText: replaceText,
          startLine,
        }
      } else {
        nextContent = typeof args.content === 'string' ? args.content : ''
        diff = {
          path: displayPath,
          changeType: existed ? 'modify' : 'create',
          oldText,
          newText: nextContent,
          startLine: 1,
        }
      }

      if (this.run.autonomy === 'autonomous') {
        this.hooks.event(
          'system',
          `Permissão concedida automaticamente (Acesso completo): ${displayPath}`,
        )
      } else if (this.allowEditsForSession) {
        this.hooks.event(
          'system',
          `Permissão concedida automaticamente (edições na sessão): ${displayPath}`,
        )
      } else {
        const decision = await this.requestApproval({
          id: randomUUID(),
          runId: this.run.id,
          kind: 'edit',
          title:
            diff.changeType === 'create'
              ? `Permissão para criar ${displayPath}`
              : `Permissão para editar ${displayPath}`,
          detail: displayPath,
          diffs: [diff],
          options: [
            { id: 'allow', label: 'Permitir uma vez', kind: 'allow_once' },
            {
              id: 'allow_always_edits',
              label: 'Sempre permitir edições nesta sessão',
              kind: 'allow_always',
            },
            { id: 'deny', label: 'Negar', kind: 'deny' },
            { id: 'cancel', label: 'Cancelar turno', kind: 'cancel' },
          ],
        })
        if (decision === 'cancel') return { output: 'Turno cancelado pelo usuário.', cancelled: true }
        if (decision === 'deny') return { output: 'Alteração negada pelo usuário.' }
        if (decision === 'allow_always_edits') this.allowEditsForSession = true
      }

      try {
        await fs.mkdir(dirname(target), { recursive: true })
        await fs.writeFile(target, nextContent, 'utf8')
        this.hooks.event('tool', `Finalizou: ${name}\n${displayPath}`)
        return { output: `Arquivo salvo com sucesso: ${displayPath}` }
      } catch (error: any) {
        return { output: `Erro ao salvar arquivo: ${error.message}` }
      }
    }

    if (name === 'run_command') {
      const command = typeof args.command === 'string' ? args.command.trim() : ''
      if (!command) return { output: 'Erro: informe o parâmetro command.' }

      const evaluation = evaluateCommandPermission(
        command,
        this.run.autonomy,
        this.hooks.allowedCommands?.() ?? this.run.allowedCommands ?? [],
        this.hooks.blockedCommands?.() ?? [],
      )

      if (evaluation.decision === 'allow_autonomous') {
        this.hooks.event(
          'system',
          `Permissão concedida automaticamente (Acesso completo): ${command}`,
        )
      } else if (evaluation.decision === 'allow_remembered') {
        this.hooks.event(
          'system',
          `Permissão concedida automaticamente (${evaluation.matchedAllowed}): ${command}`,
        )
      } else {
        const pattern = evaluation.matchedBlocked ? null : extractCommandPattern(command)
        const blockedNote = evaluation.matchedBlocked
          ? `Regra de bloqueio ativa (${evaluation.matchedBlocked}): aprovação manual obrigatória.\n`
          : ''
        const options: ApprovalOption[] = [
          { id: 'allow', label: 'Permitir uma vez', kind: 'allow_once' },
          ...(evaluation.matchedBlocked
            ? []
            : [
                {
                  id: 'allow_always',
                  label: pattern
                    ? `Sempre permitir "${truncatePattern(pattern)}"`
                    : 'Sempre permitir nesta sessão',
                  kind: 'allow_always' as const,
                  ...(pattern ? { rememberCommand: pattern } : {}),
                },
              ]),
          { id: 'deny', label: 'Negar', kind: 'deny' },
          { id: 'cancel', label: 'Cancelar turno', kind: 'cancel' },
        ]
        const decision = await this.requestApproval({
          id: randomUUID(),
          runId: this.run.id,
          kind: 'command',
          command,
          title: evaluation.matchedBlocked
            ? 'Comando bloqueado — aprovação obrigatória'
            : 'Permissão para executar comando',
          detail: `${blockedNote}${command}`,
          options,
        })
        if (decision === 'cancel') return { output: 'Turno cancelado pelo usuário.', cancelled: true }
        if (decision === 'deny') return { output: 'Execução de comando negada pelo usuário.' }
      }

      this.hooks.event('tool', `Iniciou: run_command\n${command}`)
      try {
        const output = await this.runShellCommand(command)
        this.hooks.event('tool', `Finalizou: run_command\n${command}\n${output}`)
        return { output }
      } catch (error: any) {
        return { output: `Erro ao executar comando: ${error.message}` }
      }
    }

    if (name === 'ask_user') {
      const questions = parseLocalAskUserQuestions(args)
      if (questions.length === 0) {
        return { output: 'Erro: informe ao menos uma pergunta válida em questions.' }
      }
      this.hooks.event(
        'tool',
        `Aguardando resposta do usuário\n${questions.map((q) => `• ${q.question}`).join('\n')}`,
      )
      const response = await this.requestQuestion({
        id: randomUUID(),
        runId: this.run.id,
        title: 'Pergunta do agente',
        questions,
      })
      if (response.action === 'cancel') {
        return { output: 'O usuário cancelou ou pulou a pergunta.' }
      }
      return { output: formatLocalQuestionAnswers(questions, response.answers) }
    }

    return { output: `Ferramenta desconhecida: ${name}` }
  }

  private async streamCompletion(useTools: boolean): Promise<{
    text: string
    toolCalls: { id: string; type: 'function'; function: { name: string; arguments: string } }[]
  }> {
    const { v1Url } = normalizeLocalBaseUrl(this.baseUrl)
    this.abortController = new AbortController()

    const body: Record<string, unknown> = {
      model: this.run.model,
      messages: this.messages,
      stream: true,
      ...(useTools ? { tools: LOCAL_TOOLS, tool_choice: 'auto' } : {}),
    }

    const response = await fetch(`${v1Url}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        ...authHeaders(this.options.apiKey),
      },
      body: JSON.stringify(body),
      signal: this.abortController.signal,
    })

    if (!response.ok) {
      const errorBody = await response.text().catch(() => '')
      if (useTools && isToolUnsupportedError(response.status, errorBody)) {
        this.toolsSupported = false
        this.hooks.event(
          'system',
          'Este modelo local não suporta chamadas de ferramenta. Continuando em modo chat.',
        )
        return this.streamCompletion(false)
      }
      throw new Error(
        `Servidor local retornou erro HTTP ${response.status}${errorBody ? `: ${errorBody.slice(0, 300)}` : ''}`,
      )
    }

    const contentType = response.headers.get('content-type') ?? ''
    const messageKey = randomUUID()
    let text = ''
    const toolCallsByIndex = new Map<
      number,
      { id: string; type: 'function'; function: { name: string; arguments: string } }
    >()

    if (contentType.includes('application/json')) {
      const data = (await response.json()) as any
      const msg = data.choices?.[0]?.message
      if (typeof msg?.content === 'string' && msg.content) {
        text = msg.content
        this.hooks.event('assistant', `\u0000${messageKey}\u0000${text}`)
      }
      const calls = Array.isArray(msg?.tool_calls) ? msg.tool_calls : []
      return {
        text,
        toolCalls: calls.map((call: any, idx: number) => ({
          id: typeof call.id === 'string' && call.id ? call.id : `call_${idx}_${randomUUID()}`,
          type: 'function' as const,
          function: {
            name: String(call.function?.name ?? ''),
            arguments:
              typeof call.function?.arguments === 'string'
                ? call.function.arguments
                : JSON.stringify(call.function?.arguments ?? {}),
          },
        })),
      }
    }

    if (!response.body) {
      throw new Error('Servidor local retornou resposta vazia.')
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let sseBuffer = ''

    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      sseBuffer += decoder.decode(value, { stream: true })
      let newlineIdx: number
      while ((newlineIdx = sseBuffer.indexOf('\n')) >= 0) {
        const line = sseBuffer.slice(0, newlineIdx).trim()
        sseBuffer = sseBuffer.slice(newlineIdx + 1)
        if (!line || !line.startsWith('data:')) continue
        const payload = line.slice(5).trim()
        if (payload === '[DONE]') continue
        let parsed: any
        try {
          parsed = JSON.parse(payload)
        } catch {
          continue
        }
        const delta = parsed.choices?.[0]?.delta
        if (!delta) continue
        if (typeof delta.content === 'string' && delta.content) {
          text += delta.content
          this.hooks.event('assistant', `\u0000${messageKey}\u0000${text}`)
        }
        if (Array.isArray(delta.tool_calls)) {
          for (const tc of delta.tool_calls) {
            const idx = typeof tc.index === 'number' ? tc.index : 0
            const existing = toolCallsByIndex.get(idx) ?? {
              id: typeof tc.id === 'string' && tc.id ? tc.id : `call_${idx}_${randomUUID()}`,
              type: 'function' as const,
              function: { name: '', arguments: '' },
            }
            if (typeof tc.id === 'string' && tc.id) existing.id = tc.id
            if (typeof tc.function?.name === 'string') existing.function.name += tc.function.name
            if (typeof tc.function?.arguments === 'string')
              existing.function.arguments += tc.function.arguments
            toolCallsByIndex.set(idx, existing)
          }
        }
      }
    }

    const toolCalls = [...toolCallsByIndex.entries()]
      .sort(([a], [b]) => a - b)
      .map(([, call]) => call)
      .filter((call) => call.function.name)

    return { text, toolCalls }
  }

  async send(text: string, attachments: ResolvedAttachment[] = []): Promise<void> {
    this.hooks.status('running')

    const parts: Record<string, unknown>[] = []
    const fileNotes: string[] = []
    for (const attachment of attachments) {
      if (isImageAttachment(attachment.mediaType)) {
        const data = await readAttachmentBase64(attachment.absolutePath)
        parts.push({
          type: 'image_url',
          image_url: { url: `data:${attachment.mediaType};base64,${data}` },
        })
      } else {
        const preview = await readAttachmentTextPreview(
          attachment.absolutePath,
          attachment.size,
          attachment.mediaType,
          attachment.name,
        )
        if (preview !== null) {
          fileNotes.push(
            `Arquivo anexado: ${attachment.name} (${attachment.mediaType}, ${attachment.size} bytes)\n\`\`\`\n${preview}\n\`\`\``,
          )
        } else {
          fileNotes.push(
            `Arquivo anexado: ${attachment.name} (${attachment.mediaType}, ${attachment.size} bytes)`,
          )
        }
      }
    }
    const baseText =
      text.trim() ||
      (attachments.length === 1 ? 'Analise o anexo enviado.' : 'Analise os anexos enviados.')
    const finalText = fileNotes.length ? `${baseText}\n\n${fileNotes.join('\n\n')}` : baseText

    if (parts.length > 0) {
      this.messages.push({
        role: 'user',
        content: [{ type: 'text', text: finalText }, ...parts],
      })
    } else {
      this.messages.push({ role: 'user', content: finalText })
    }

    try {
      for (let step = 0; step < MAX_TOOL_STEPS; step++) {
        if (this.closed) return
        const { text: assistantText, toolCalls } = await this.streamCompletion(this.toolsSupported)
        if (this.closed) return

        if (toolCalls.length === 0) {
          this.messages.push({ role: 'assistant', content: assistantText })
          this.hooks.status('completed')
          return
        }

        this.messages.push({
          role: 'assistant',
          content: assistantText || null,
          tool_calls: toolCalls,
        })

        for (const call of toolCalls) {
          if (this.closed) return
          const { output, cancelled } = await this.executeToolCall(
            call.function.name,
            call.function.arguments,
          )
          if (cancelled || this.closed) {
            this.hooks.status('cancelled')
            return
          }
          this.messages.push({
            role: 'tool',
            tool_call_id: call.id,
            content: output,
          })
        }
      }
      this.hooks.event(
        'system',
        'Limite máximo de etapas de ferramentas atingido neste turno. Envie uma nova mensagem para continuar.',
      )
      this.hooks.status('completed')
    } catch (error: any) {
      if (this.closed || error?.name === 'AbortError') {
        this.hooks.status('cancelled')
        return
      }
      throw error
    } finally {
      this.abortController = null
    }
  }

  async cancel(): Promise<void> {
    this.close()
  }

  async setModel(model: string, effort?: string): Promise<void> {
    if (this.models.length > 0 && !this.models.some((m) => m.id === model)) {
      throw new Error('Modelo indisponível no servidor local.')
    }
    this.run.model = model
    this.run.effort = effort
  }

  async setAutonomy(autonomy: Autonomy): Promise<void> {
    this.run.autonomy = autonomy
  }

  close(): void {
    this.closed = true
    this.abortController?.abort()
    this.abortController = null
    if (this.activeChild) {
      killTree(this.activeChild)
      this.activeChild = null
    }
  }
}
