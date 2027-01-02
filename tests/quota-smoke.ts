import { _electron as electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdtemp, mkdir } from 'node:fs/promises'
import { resolve, join } from 'node:path'

await mkdir('.local', { recursive: true })
const root = await mkdtemp(join(resolve('.local'), 'quota-smoke-'))
const env = Object.fromEntries(
  Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
)
delete env.ELECTRON_RUN_AS_NODE
env.TERABYTE_DATA_DIR = root
const app = await electron.launch({
  executablePath: createRequire(import.meta.url)('electron'),
  args: [resolve('.')],
  env,
})
try {
  const page = await app.firstWindow()
  const fixture = resolve('tests/fixtures/cli.mjs')
  await page.evaluate(async (path) => {
    await window.tera.call('settings', {
      codexPath: path,
      antigravityPath: path,
      opencodePath: '',
      claudePath: '',
      localBaseUrl: '',
    })
  }, fixture)
  await page.getByRole('button', { name: 'Configurações', exact: true }).click()
  await page.getByRole('button', { name: 'Verificar novamente' }).click()
  const indicator = page.getByRole('button', { name: /Limites de ChatGPT.*75% restante/ })
  await expect(indicator).toBeVisible({ timeout: 30000 })
  await expect
    .poll(() => indicator.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0)
  await indicator.hover()
  await expect(page.getByText('Limites · ChatGPT / Codex', { exact: true })).toBeVisible()
  await expect(page.getByText('25% restante', { exact: true })).toBeVisible()
  await expect(indicator.locator('svg circle')).toHaveCount(4)
  await page.screenshot({ path: '.local/quota-smoke.png' })
  await indicator.focus()
  await indicator.press('Escape')
  await expect(page.getByText('Limites · ChatGPT / Codex', { exact: true })).toBeHidden()
  const agy = page.getByRole('button', { name: /Limites de Antigravity.*75% restante/ })
  await agy.focus()
  await expect(page.getByText('Controlled Gemini', { exact: true }).first()).toBeVisible()
  console.log('Quota UI: two rings, hover, keyboard and provider details passed (controlled CLIs).')
} finally {
  await app.close()
}
