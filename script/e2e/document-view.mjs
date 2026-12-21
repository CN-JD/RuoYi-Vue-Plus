// Render an alternate definition in memory, without installing a route or a second ERP module.
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { join, resolve } from 'node:path'
import { chromium, expect } from '@playwright/test'
import { project, readExample } from '../definition/view.mjs'

const root = resolve(process.argv[2] ?? fileURLToPath(new URL('../../../plus-ui/', import.meta.url)))
const fromUI = createRequire(join(root, 'package.json'))
const { build } = await import(pathToFileURL(fromUI.resolve('vite')).href)
const { default: vue } = await import(pathToFileURL(fromUI.resolve('@vitejs/plugin-vue')).href)
const entry = join(root, 'document-view-check.js').replaceAll('\\','/')
const fields = readExample('equipment-loan')
fields.views.list.columns = ['status','purpose','id']
fields.views.form.tables.devices.columns = ['quantity','deviceCode']
fields.entities.loan.fields.purpose.maxLength = 12
const view = project(fields)
const source = `
  import { createApp, h, ref } from 'vue'
  import ElementPlus from 'element-plus'
  import 'element-plus/dist/index.css'
  import DocumentForm from './src/components/DocumentView/DocumentForm.vue'
  import DocumentList from './src/components/DocumentView/DocumentList.vue'
  import { makeDraft } from './src/components/DocumentView/model.ts'
  const view = ${JSON.stringify(view)}
  const document = { id: '9223372036854775806', purpose: '会议', status: 'DRAFT', version: 1 }
  const partial = { id: '9223372036854775805', purpose: '培训', status: 'PARTIAL', version: 5 }
  const data = ref(makeDraft(view, document, { devices: [{ id: '9223372036854775807', quantity: 3, deviceCode: 'X01' }] }))
  const editing = ref(true)
  const app = createApp({
    render() {
      return h('main', [
        h(DocumentList, { view, rows: [document,partial], loading: false, total: 0, page: {pageNum:1, pageSize:10} }),
        h(DocumentForm, { view, modelValue: data.value, editable: editing.value, busy: false, existing: true, catalogs: {} }),
        h('button', { onClick: () => editing.value = false }, '只读预览'),
        h('output', JSON.stringify(data.value.tables.devices))
      ])
    }
  })
  app.use(ElementPlus)
  app.component('pagination', { render: () => null })
  app.mount('#app')
`
const bundle = await build({
  root, configFile: false, logLevel: 'error', define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [vue(), {
    name: 'document-view-fixture',
    enforce: 'pre',
    resolveId(id) { if (id.endsWith('document-view-check.js')) return entry },
    load(id) { if (id.endsWith('document-view-check.js')) return source }
  }],
  build: { write: false, minify: false, cssCodeSplit: false,
    lib: { entry, name: 'DocumentFixture', formats: ['iife'] } }
})
const assets = (Array.isArray(bundle) ? bundle[0] : bundle).output
const browser = await chromium.launch(existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe') ? { channel: 'msedge' } : {})
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.setContent('<div id="app"></div>')
  for (const asset of assets) {
    if (asset.type === 'chunk') await page.addScriptTag({ content: asset.code })
    else if (asset.fileName.endsWith('.css')) await page.addStyleTag({ content: asset.source })
  }
  expect(errors).toEqual([])
  await expect(page.locator('main')).toContainText('设备借还反例')
  await expect(page.locator('.el-card .el-table__header th')).toHaveText(['状态','借用用途','借用单 ID'])
  await expect(page.locator('.el-card')).toContainText('部分归还')
  await expect(page.locator('.el-card')).toContainText('9223372036854775806')
  await expect(page.locator('section .el-table__header th')).toHaveText(['借用数量','设备代码','操作'])
  await expect(page.getByPlaceholder('填写借用用途')).toHaveAttribute('maxlength', '12')
  await expect(page.locator('.el-select')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '上移' })).toHaveCount(0)
  const amount = page.locator('.el-input-number input')
  await amount.fill('7')
  await amount.blur()
  await expect(page.locator('output')).toContainText('"quantity":7')
  await expect(page.locator('output')).toContainText('"id":"9223372036854775807"')
  await page.getByText('只读预览').click()
  await expect(page.locator('main input')).toHaveCount(0)
  await expect(page.locator('section')).toContainText('X01')
  await expect(page.locator('section')).toContainText('7')
  expect(errors).toEqual([])
  console.log('Loan view passed: alternate columns, limits, input, identity and read-only detail')
} finally {
  await browser.close()
}
