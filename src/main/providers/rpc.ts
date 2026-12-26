import { EventEmitter } from 'node:events'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { killTree } from './process'
export class JsonRpc extends EventEmitter {
  private nextId = 0
  private pending = new Map<
    number,
    {
      resolve: (value: any) => void
      reject: (error: Error) => void
      timer?: ReturnType<typeof setTimeout>
    }
  >()
  private buffer = ''
  private stopped = false
  constructor(private child: ChildProcessWithoutNullStreams) {
    super()
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => this.consume(chunk))
    // Drain diagnostics, but never persist raw stderr (it can contain credentials).
    child.stderr.on('data', () => {})
    child.stdin.on('error', () => this.fail(new Error('A conexão com a CLI foi encerrada.')))
    child.on('error', () =>
      this.fail(new Error('Não foi possível iniciar a CLI. Verifique seu caminho.')),
    )
    child.on('exit', (code) =>
      this.fail(new Error(`A CLI encerrou a conexão (código ${code ?? 'sinal'}).`)),
    )
  }
  private fail(error: Error) {
    for (const p of this.pending.values()) {
      clearTimeout(p.timer)
      p.reject(error)
    }
    this.pending.clear()
    if (!this.stopped) {
      this.stopped = true
      this.emit('closed', error)
    }
  }
  private consume(chunk: string) {
    this.buffer += chunk
    if (this.buffer.length > 8_000_000) {
      this.close()
      return
    }
    let index: number
    while ((index = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, index).trim()
      this.buffer = this.buffer.slice(index + 1)
      if (!line) continue
      let message: any
      try {
        message = JSON.parse(line)
      } catch {
        continue
      }
      if (message.method) {
        this.emit(message.id === undefined ? 'notification' : 'request', message)
      } else {
        const pending = this.pending.get(message.id)
        if (!pending) continue
        this.pending.delete(message.id)
        clearTimeout(pending.timer)
        if (message.error)
          pending.reject(new Error(message.error.message || 'Erro de protocolo da CLI.'))
        else pending.resolve(message.result)
      }
    }
  }
  private write(value: unknown) {
    if (this.stopped) throw new Error('CLI desconectada. Retome a sessão.')
    this.child.stdin.write(JSON.stringify(value) + '\n')
  }
  request(method: string, params: unknown, timeout = 30000): Promise<any> {
    const id = ++this.nextId
    return new Promise((resolve, reject) => {
      const timer = timeout
        ? setTimeout(() => {
            this.pending.delete(id)
            reject(
              new Error(
                `A CLI não respondeu a ${method}. Verifique autenticação e compatibilidade.`,
              ),
            )
          }, timeout)
        : undefined
      this.pending.set(id, { resolve, reject, timer })
      try {
        this.write({ jsonrpc: '2.0', id, method, params })
      } catch (error) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(error)
      }
    })
  }
  notify(method: string, params?: unknown) {
    this.write({ jsonrpc: '2.0', method, params })
  }
  respond(id: number | string, result: unknown) {
    this.write({ jsonrpc: '2.0', id, result })
  }
  reject(id: number | string) {
    this.write({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: 'Capability not supported by Tera' },
    })
  }
  close() {
    this.stopped = true
    killTree(this.child)
    this.fail(new Error('Execução encerrada.'))
  }
}
