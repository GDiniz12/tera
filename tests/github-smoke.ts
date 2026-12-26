import { _electron as electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { git } from '../src/main/git'
const root = await mkdtemp(join(resolve('.local'), 'github-smoke-'))
const project = join(root, 'project')
await mkdir(project)
await git(project, ['init', '-b', 'main'])
await git(project, ['config', 'user.name', 'TeraByte Test'])
await git(project, ['config', 'user.email', 'test@localhost'])
await git(project, ['config', 'commit.gpgsign', 'false'])
await writeFile(join(project, 'hello.txt'), 'hello\n')
const env: Record<string, string> = Object.fromEntries(
  Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
)
delete env.ELECTRON_RUN_AS_NODE
delete env.GH_TOKEN
delete env.GITHUB_TOKEN
env.GH_CONFIG_DIR = join(root, 'gh-empty')
env.TERABYTE_DATA_DIR = join(root, 'data')
const app = await electron.launch({
  executablePath: createRequire(import.meta.url)('electron'),
  args: [resolve('.')],
  env,
})
try {
  const page = await app.firstWindow()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  }, project)
  await page.getByRole('button', { name: 'Abrir pasta', exact: true }).click()
  await page.getByRole('button', { name: 'GitHub', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'GitHub', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Atualizar', exact: true })).toBeEnabled({
    timeout: 30000,
  })
  await expect(page.getByText('Conectar ao GitHub', { exact: true })).toBeVisible()
  await page.getByRole('tab', { name: /Alterações/ }).click()
  await expect(page.getByText('hello.txt', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Preparar', exact: true }).click()
  await expect(page.getByLabel('Diff preparado para commit')).toContainText('+hello')
  await page.getByLabel('Mensagem do commit').fill('First controlled commit')
  await page.getByRole('button', { name: 'Revisar commit', exact: true }).click()
  await expect(page.getByText('Nenhuma alteração', { exact: true })).toBeVisible()
  await page.getByRole('tab', { name: 'Branches', exact: true }).click()
  await page.getByLabel('Nova branch', { exact: true }).fill('feature/smoke')
  await page.getByRole('button', { name: 'Criar branch', exact: true }).click()
  await expect(page.getByText('feature/smoke', { exact: true })).toHaveCount(2)
  await expect(page.getByRole('button', { name: 'Atualizar', exact: true })).toBeEnabled()
  await page.screenshot({ path: '.local/github-branches.png' })
  await page.getByRole('tab', { name: 'Pull requests', exact: true }).click()
  await page.screenshot({ path: '.local/github-pulls.png' })
  expect(await git(project, ['branch', '--show-current'])).toBe('feature/smoke')
  expect(errors).toEqual([])
  console.log(
    'GitHub desktop smoke passed: IPC, disconnected state, staging, initial commit and branch creation; no remote writes.',
  )
} finally {
  await app.close()
}
