// Run against: pnpm dev --remoteDebuggingPort 9337
import { chromium, expect } from '@playwright/test'
const browser = await chromium.connectOverCDP('http://127.0.0.1:9337')
const page = browser
  .contexts()[0]
  .pages()
  .find((page) => page.url().startsWith('http://localhost:'))!
const errors: string[] = []
page.on('pageerror', (error) => errors.push(error.message))
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text())
})
try {
  await page.reload()
  await expect(page.getByText('Abra um projeto', { exact: true })).toBeVisible({ timeout: 20000 })
  await page.getByRole('button', { name: 'Configurações', exact: true }).click()
  await expect(page.getByText('Provedores de IA', { exact: true })).toBeVisible()
  expect(errors).toEqual([])
  console.log(
    'Development server passed: React refresh preamble, IPC, settings and no renderer errors.',
  )
} catch (error) {
  console.log('Development renderer errors:', errors)
  throw error
} finally {
  await page.evaluate(() => window.tera.confirmClose()).catch(() => {})
  await browser.close()
}
