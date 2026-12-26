import { _electron as electron, expect } from '@playwright/test'
import { resolve, join } from 'node:path'
import { mkdtemp, mkdir } from 'node:fs/promises'
await mkdir(resolve('.local'), { recursive: true })
const root = await mkdtemp(join(resolve('.local'), 'package-test-'))
const env: Record<string, string> = Object.fromEntries(
  Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined),
)
delete env.ELECTRON_RUN_AS_NODE
env.TERABYTE_DATA_DIR = root
const app = await electron.launch({
  executablePath: resolve('release/win-unpacked/Tera.exe'),
  args: [],
  env,
  timeout: 30000,
})
try {
  const page = await app.firstWindow()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await expect(page.getByText('Abra um projeto', { exact: true })).toBeVisible()
  const snapshot = await page.evaluate(() => window.tera.call('snapshot', undefined))
  expect(snapshot.projects).toEqual([])
  await page.getByRole('button', { name: 'Configurações', exact: true }).click()
  await expect(page.getByText('Provedores de IA', { exact: true })).toBeVisible()
  expect(errors).toEqual([])
  console.log('Packaged Windows application passed: boot, isolated preload, SQLite and settings.')
} finally {
  await app.close()
}
