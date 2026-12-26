import { _electron as electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
const root = await mkdtemp(join(resolve('.local'), 'workspace-smoke-'))
const project = join(root, 'my-project')
await mkdir(project)
await mkdir(join(project, 'src'))
await writeFile(join(project, 'src', 'hello.ts'), 'export const hello = 1\n')
const env: Record<string, string> = Object.fromEntries(
  Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
)
delete env.ELECTRON_RUN_AS_NODE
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
  const tabs = page.getByRole('tablist', { name: 'Abas abertas' })
  const selectTab = async (name: string) => tabs.getByRole('tab', { name, exact: true }).click()
  const projectSelector = page.getByRole('combobox', { name: 'Selecionar projeto' })
  const chooseProject = async (name: string) => {
    await projectSelector.click()
    await page.getByRole('option', { name, exact: true }).click()
  }
  await expect(page.getByText('Abra um projeto', { exact: true })).toBeVisible()
  await expect(page.getByText('Workspace', { exact: true })).toHaveCount(0)
  await expect(tabs).toHaveCount(0)
  await expect(page).toHaveTitle('Tera')
  await page.getByRole('button', { name: 'Recolher barra lateral' }).click()
  await expect
    .poll(() =>
      page
        .locator('header img[alt="Tera"]')
        .evaluate((element) => getComputedStyle(element).opacity),
    )
    .toBe('1')
  await expect(page.locator('[data-slot="sidebar"]')).toHaveAttribute(
    'data-collapsible',
    'offcanvas',
  )
  await expect
    .poll(async () => {
      const bounds = await page.locator('[data-slot="sidebar-container"]').boundingBox()
      return bounds ? bounds.x + bounds.width : Infinity
    })
    .toBeLessThanOrEqual(0)
  await expect
    .poll(async () => {
      const bounds = await page.locator('[data-slot="sidebar-inset"]').boundingBox()
      return bounds?.x
    })
    .toBe(56)
  await page.locator('header').hover()
  const expandSidebar = page.getByRole('button', { name: 'Expandir barra lateral' })
  await expect
    .poll(() => expandSidebar.evaluate((element) => getComputedStyle(element).opacity))
    .toBe('1')
  await expandSidebar.click()
  await expect
    .poll(async () => {
      const bounds = await page.locator('[data-slot="sidebar-container"]').boundingBox()
      return bounds?.x
    })
    .toBe(56)
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, project)
  await page.getByRole('button', { name: 'Abrir pasta', exact: true }).click()
  await expect(tabs.getByRole('tab', { name: 'my-project', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await expect(page).toHaveTitle('my-project — Tera')
  await page.getByRole('textbox', { name: 'Mensagem inicial' }).fill('Rascunho preservado')
  await page.getByRole('button', { name: 'src', exact: true }).click()
  await page.getByRole('button', { name: 'hello.ts', exact: true }).click()
  await expect(page.locator('.monaco-editor:visible .view-lines')).toContainText('hello')
  await expect(page.getByText('Workspace', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Tarefas', exact: true }).click()
  await expect(projectSelector).toHaveText('Selecione um projeto')
  await chooseProject('my-project')
  await expect(page.getByText('Do primeiro plano à próxima entrega.')).toBeVisible()
  await page.getByRole('button', { name: 'Tarefas', exact: true }).click()
  await expect(tabs.getByRole('tab', { name: 'Tarefas', exact: true }).last()).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await expect(projectSelector).toHaveText('Selecione um projeto')
  await page.getByRole('button', { name: 'GitHub', exact: true }).click()
  await expect(projectSelector).toHaveText('Selecione um projeto')
  await page.getByRole('button', { name: 'Configurações', exact: true }).click()
  await expect(page.getByText('Provedores de IA')).toBeVisible()
  await selectTab('my-project')
  await expect(page.getByRole('textbox', { name: 'Mensagem inicial' })).toHaveValue(
    'Rascunho preservado',
  )
  const second = join(root, 'second-project')
  await mkdir(second)
  await writeFile(join(second, 'second.ts'), 'export const second = 1\n')
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, second)
  await page.getByRole('button', { name: 'Abrir projeto', exact: true }).first().click()
  await expect(tabs.getByRole('tab', { name: 'second-project', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await selectTab('GitHub')
  await chooseProject('second-project')
  await tabs.getByRole('tab', { name: 'Tarefas', exact: true }).first().click()
  await expect(projectSelector).toHaveText('my-project')
  await page.getByRole('button', { name: 'Nova tarefa', exact: true }).click()
  await page.getByRole('textbox', { name: 'Título', exact: true }).fill('Tarefa criada em aba')
  await selectTab('Configurações')
  await selectTab('Tarefa — my-project')
  await expect(page.getByRole('textbox', { name: 'Título', exact: true })).toHaveValue(
    'Tarefa criada em aba',
  )
  await page.getByRole('button', { name: 'Salvar tarefa', exact: true }).click()
  await expect(tabs.getByRole('tab', { name: 'Tarefa — my-project', exact: true })).toHaveCount(0)
  await tabs.getByRole('tab', { name: 'Tarefas', exact: true }).first().click()
  await expect(page.getByText('Tarefa criada em aba', { exact: true })).toBeVisible()
  await chooseProject('second-project')
  await expect(page.getByText('Tarefa criada em aba', { exact: true })).toHaveCount(0)
  await selectTab('hello.ts — my-project')
  await writeFile(join(project, 'src', 'hello.ts'), 'export const externalChange = 2\n')
  await expect(page.locator('.monaco-editor:visible .view-lines')).toContainText('externalChange')
  await page.locator('.monaco-editor:visible').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('// unsaved')
  await expect(page.getByText('Há arquivos não salvos', { exact: true })).toBeVisible()
  await selectTab('Configurações')
  await selectTab('hello.ts — my-project •')
  await expect(page.locator('.monaco-editor:visible .view-lines')).toContainText('unsaved')
  await page.getByRole('button', { name: 'Fechar aba hello.ts — my-project', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Fechar aba sem salvar?' })).toBeVisible()
  await page.getByRole('button', { name: 'Continuar editando' }).click()
  await selectTab('Configurações')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await expect(page.getByRole('dialog', { name: 'Fechar Tera?' })).toBeVisible()
  await page.getByRole('button', { name: 'Continuar trabalhando' }).click()
  await page.getByRole('button', { name: 'Fechar aba hello.ts — my-project', exact: true }).click()
  await page.getByRole('button', { name: 'Descartar e fechar aba' }).click()
  await expect(tabs.getByRole('tab', { name: /hello.ts/ })).toHaveCount(0)
  await tabs.getByRole('tab', { name: 'Tarefas', exact: true }).first().click()
  await page.screenshot({ path: '.local/browser-tabs.png' })
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
  await expect(tabs.getByRole('tab')).toHaveCount(6)
  await tabs.getByRole('button', { name: 'Fechar aba my-project', exact: true }).click()
  await expect(tabs.getByRole('tab', { name: 'my-project', exact: true })).toHaveCount(0)
  // Navigation is renderer-only: the obsolete native-window operation is rejected.
  expect(
    await page.evaluate(async () => {
      try {
        await (window.tera.call as (operation: string, input: unknown) => Promise<unknown>)(
          'openWindow',
          { view: 'settings' },
        )
        return false
      } catch {
        return true
      }
    }),
  ).toBe(true)
  expect(errors).toEqual([])
  console.log(
    'Browser tabs passed: one native window, independent project selectors, preserved drafts, task creation, file watching across projects, tab and app close protection.',
  )
} finally {
  await app
    .evaluate(({ BrowserWindow }) => {
      for (const window of BrowserWindow.getAllWindows()) window.destroy()
    })
    .catch(() => {})
  await app.close()
}
