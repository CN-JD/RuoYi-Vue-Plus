import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { project, readExample, verifyRequisition } from './view.mjs'

const ui = process.env.PILOT_UI_ROOT ?? fileURLToPath(new URL('../../../plus-ui/', import.meta.url))
const { makeDraft, projectSave, queryValues, canAppend, selectOption, formWritable, availableActions } =
  await import(pathToFileURL(resolve(ui,'src/components/DocumentView/model.ts')).href)
const req = () => readExample('requisition')
const loan = () => readExample('equipment-loan')
const id = '9223372036854775806'
const paper = { itemCode: 'A', itemName: 'Paper', specification: '80g', unit: 'pack' }
const pen = { itemCode: 'B', itemName: 'Pen', specification: 'black', unit: 'piece' }

test('action grants gate the whole aggregate; decision and custody commands cannot edit rows', () => {
  const v = project(req())
  assert.deepEqual(availableActions(v,'PENDING',['approve','edit','void','unknown']),['approve'])
  assert.deepEqual(availableActions(v,'APPROVED',['edit','approve']),[])
  assert.equal(formWritable(v,'add',undefined,['add']),true)
  assert.equal(formWritable(v,'add',undefined,[]),false)
  assert.equal(formWritable(v,'edit','REJECTED',['edit']),true)
  assert.equal(formWritable(v,'edit','DRAFT',[]),false)
  assert.equal(formWritable(v,'edit','PENDING',['edit']),false)
  assert.equal(v.actions.reject.fields.opinion.required,true)
  assert.equal(v.actions.approve.fields.opinion.required,false)
  const l = project(loan())
  assert.deepEqual(availableActions(l,'APPROVED',['issue','edit','receive']),['issue'])
  assert.deepEqual(availableActions(l,'PARTIAL',['issue','receive']),['receive'])
  assert.deepEqual(availableActions(l,'CLOSED',['receive']),[])
  assert.equal(formWritable(l,'receive','PARTIAL',['receive']),false)
  assert.deepEqual(Object.keys(l.actions.receive.fields),['lineId','amount'])
  assert.equal(l.actions.receive.fields.amount.min,1)
})

test('mismatched approval endpoint or unregistered action stops the build', () => {
  const d = req()
  d.lifecycle.actions.approve.operation = d.lifecycle.actions.reject.operation
  assert.throws(() => verifyRequisition(project(d),d.lifecycle), /operation\/approve/)
  const extra = req()
  extra.lifecycle.actions.forward = extra.lifecycle.actions.submit
  assert.throws(() => verifyRequisition(project(extra),extra.lifecycle), /unbound action/)
})

test('allowlist excludes storage, permissions, effects and unrelated fields', () => {
  const d = req()
  d.entities.request.fields.reason.extra = 'private-marker'
  const view = project(d)
  verifyRequisition(view)
  assert.doesNotMatch(JSON.stringify(view), /private-marker|actionPermission|ERP_APPROVER|erp_requisition|positiveDepartmentMatches|actor\.|applicantId|erp\.officeSupplies/)
  delete d.extensions
  assert.equal(project(d).assistant, false)
})

test('reorder and remove filters, columns and controls without editing Vue', () => {
  const d = req()
  d.views.list.filters = ['status']
  d.views.list.columns = ['reason','documentNo']
  d.views.form.fields.reverse()
  d.views.form.tables.items.controls = ['remove']
  d.entities.request.fields.reason.label = '用途'
  const v = project(d)
  verifyRequisition(v)
  assert.deepEqual(v.form.fields, ['items','reason','applyDate'])
  assert.equal(v.fields.reason.label, '用途')
  assert.deepEqual(v.list.columns, ['reason','documentNo'])
  assert.deepEqual(v.form.tables.items.controls, ['remove'])
  assert.deepEqual(queryValues(v, { keyword: 'abc', status: 'DRAFT' }), { status: 'DRAFT' })
  assert.deepEqual(queryValues(project(req()), { keyword: '  LY012  ', status: '', extra: 'x' }), { keyword: 'LY012' })
})

test('unbound query, absent input, invalid table controls and incomplete save projection fail', () => {
  const d = req()
  d.queries.list.filters.free = { field: 'reason', match: 'contains' }
  d.views.list.filters.push('free')
  assert.throws(() => verifyRequisition(project(d)), /list\/filters\/free/)
  const a = req()
  a.views.form.fields = ['items']
  assert.throws(() => project(a), /missing input/)
  const b = req()
  b.views.form.tables.items.controls.push('receive')
  assert.throws(() => project(b), /controls/)
  const c = project(req())
  c.fields.reason.editable = false
  assert.throws(() => verifyRequisition(c), /RequisitionSaveBo/)
})

test('new rows copy only catalog snapshots, not supplied keys or untrusted data', () => {
  const v = project(req())
  const draft = makeDraft(v)
  const t = v.form.tables.items
  assert.match(draft.values.applyDate, /^\d{4}-\d\d-\d\d$/)
  assert.equal(draft.tables.items.length, 1)
  const row = draft.tables.items[0]
  row.itemCode = paper.itemCode
  selectOption(t, row, { ...paper, quantity: 42, id, extra: true })
  assert.equal(row.quantity, 1)
  assert.equal(row.itemName, 'Paper')
  assert.equal(row.id, undefined)
  assert.equal(row.extra, undefined)
  Object.assign(draft.values, { reason: '  file  ', applicantId: id, status: 'APPROVED', version: 9 })
  assert.deepEqual(projectSave(v, draft, { supplies: [paper] }),
    { applyDate: draft.values.applyDate, reason: 'file', items: [{ itemCode: 'A', quantity: 1 }] })
})

test('adapter rejects mismatched editor types and snapshots missing from the API', () => {
  const view = project(req())
  view.fields.applyDate.type = 'integer'
  assert.throws(() => verifyRequisition(view), /RequisitionSaveBo\/fields\/applyDate/)
  const other = project(req())
  other.form.tables.items.catalog.labels.push('privateColumn')
  assert.throws(() => verifyRequisition(other), /catalog\/privateColumn/)
})

test('a stricter field constraint changes validation without modifying components', () => {
  const d = req()
  d.entities.request.fields.reason.maxLength = 3
  const v = project(d)
  verifyRequisition(v)
  const draft = makeDraft(v)
  draft.values.reason = '四个汉字'
  draft.tables.items = [{ itemCode: 'A', quantity: 1 }]
  assert.throws(() => projectSave(v, draft, { supplies: [paper] }), /领用事由/)
  draft.values.reason = '归档'
  assert.equal(projectSave(v, draft, { supplies: [paper] }).reason, '归档')
})

test('stable IDs, snapshots and display order survive an expired catalog and reordering', () => {
  const v = project(req())
  const input = [{ ...paper, id, quantity: 4 }, { ...pen, id: '123', quantity: 1 }]
  const draft = makeDraft(v, { applyDate: '2026-01-01', reason: 'use' }, { items: input })
  const table = v.form.tables.items
  selectOption(table, draft.tables.items[0], pen)
  assert.equal(draft.tables.items[0].itemName, 'Paper')
  draft.tables.items.reverse()
  assert.equal(input[0].id, id)
  const rows = projectSave(v, draft, { supplies: [] }).items
  assert.deepEqual(rows, [{ id: '123', itemCode: 'B', quantity: 1 }, { id, itemCode: 'A', quantity: 4 }])
  assert.throws(() => makeDraft(v, { id }), /缺少完整明细/)
})

test('quantity, text length, duplicate codes, empty collection and stale choices fail locally', () => {
  const v = project(req())
  const d = makeDraft(v)
  const save = () => projectSave(v, d, { supplies: [paper] })
  d.values.reason = ' '.repeat(10)
  assert.throws(save, /领用事由/)
  d.values.reason = 'x'.repeat(201)
  assert.throws(save, /领用事由/)
  d.values.reason = 'ok'
  for (const quantity of [0, -1, 1.1, 1000001]) {
    d.tables.items = [{ ...paper, quantity }]
    assert.throws(save, /数量/)
  }
  d.tables.items = [{ ...pen, quantity: 1 }]
  assert.throws(save, /失效/)
  d.tables.items = Array(2).fill({ ...paper, quantity: 1 })
  assert.throws(save, /重复/)
  d.tables.items = []
  assert.throws(save, /明细/)
  const t = v.form.tables.items
  assert.equal(canAppend(t, [{ itemCode: '' }], [paper]), false)
  assert.equal(canAppend(t, [{ id, itemCode: 'retired' }], [paper]), true)
})

test('loan can edit its own lines but never post movements, derived balances or lifecycle status', () => {
  const v = project(loan())
  const draft = makeDraft(v)
  assert.deepEqual(v.list.filters, [])
  assert.equal(v.assistant, false)
  assert.equal(v.form.tables.devices.catalog, undefined)
  draft.values = { purpose: 'meeting', status: 'CLOSED', balance: 0 }
  draft.tables.devices = [{ deviceCode: 'X1', quantity: 2, received: 3 }]
  draft.tables.movements = [{ amount: 1 }]
  assert.deepEqual(projectSave(v, draft, {}), { purpose: 'meeting', devices: [{ deviceCode: 'X1', quantity: 2 }] })
  const d = loan()
  d.views.form.tables.movements = d.views.form.tables.devices
  d.views.form.fields.push('movements')
  assert.throws(() => project(d), /form\/tables\/movements/)
})
