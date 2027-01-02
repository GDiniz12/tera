import { promises as fs } from 'node:fs'
import { dirname, join } from 'node:path'
import type { LocalApiKeyStatus } from '../shared/types'

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean
  encryptString(plainText: string): Buffer
  decryptString(encrypted: Buffer): string
}

export class SecretStore {
  private readonly filePath: string

  constructor(
    dataDir: string,
    private readonly backend: SafeStorageLike,
    private readonly env: NodeJS.ProcessEnv = process.env,
  ) {
    this.filePath = join(dataDir, 'secrets', 'local-api-key.enc')
  }

  private async readStoredEncrypted(): Promise<Buffer | null> {
    try {
      const data = await fs.readFile(this.filePath)
      return data.length > 0 ? data : null
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return null
      throw error
    }
  }

  async getLocalApiKey(): Promise<string | null> {
    if (this.backend.isEncryptionAvailable()) {
      const encrypted = await this.readStoredEncrypted()
      if (encrypted) {
        try {
          const decrypted = this.backend.decryptString(encrypted).trim()
          if (decrypted) return decrypted
        } catch {
          // Ignore corrupted secret blob and fall back to environment variable.
        }
      }
    }
    const envValue = this.env.TERA_LOCAL_API_KEY?.trim()
    return envValue ? envValue : null
  }

  async status(): Promise<LocalApiKeyStatus> {
    const encryptionAvailable = this.backend.isEncryptionAvailable()
    if (encryptionAvailable) {
      const encrypted = await this.readStoredEncrypted()
      if (encrypted) {
        try {
          const decrypted = this.backend.decryptString(encrypted).trim()
          if (decrypted) {
            return { configured: true, source: 'safeStorage', encryptionAvailable }
          }
        } catch {
          // Treat unreadable encrypted blob as not configured.
        }
      }
    }
    const envValue = this.env.TERA_LOCAL_API_KEY?.trim()
    if (envValue) {
      return { configured: true, source: 'env', encryptionAvailable }
    }
    return { configured: false, source: 'none', encryptionAvailable }
  }

  async setLocalApiKey(apiKey: string | null): Promise<LocalApiKeyStatus> {
    const trimmed = apiKey?.trim() ?? ''
    if (!trimmed) {
      try {
        await fs.unlink(this.filePath)
      } catch (error: unknown) {
        if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw error
      }
      return this.status()
    }
    if (!this.backend.isEncryptionAvailable()) {
      throw new Error(
        'Armazenamento criptografado do sistema indisponível. Defina TERA_LOCAL_API_KEY no ambiente.',
      )
    }
    const encrypted = this.backend.encryptString(trimmed)
    await fs.mkdir(dirname(this.filePath), { recursive: true })
    await fs.writeFile(this.filePath, encrypted, { mode: 0o600 })
    return this.status()
  }
}
