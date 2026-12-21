import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { check } from './check.mjs'

const file = suffix => fileURLToPath(new URL('../../docs/agent/examples/requisition.' + suffix + '.json', import.meta.url))
const original = readFileSync(file('application'), 'utf8')
const contract = readFileSync(file('contract'), 'utf8')
function expectError(raw, code, path, profile = contract) {
  const errors = check(raw, profile)
  assert.ok(errors.some(e => e.code === code && e.path === path), JSON.stringify(errors))
}

test('M0.2 unchanged', () => assert.deepEqual(check(original, contract), []))
test('assistant is optional', () => {
  const d = JSON.parse(original)
  delete d.extensions
  assert.deepEqual(check(JSON.stringify(d), contract), [])
})
test('application, entities, fields, actions and states can be renamed together', () => {
  const rename = raw => raw.replaceAll('"erp.requisition"', '"example.expense"')
    .replaceAll('"request"', '"claim"').replaceAll('"line"', '"cost"')
    .replaceAll('"applicantId"', '"creator"').replaceAll('"documentNo"', '"ticket"')
    .replaceAll('"approve"', '"accept"').replaceAll('"DRAFT"', '"NEW"').replaceAll('"APPROVED"', '"ACCEPTED"')
  assert.deepEqual(check(rename(original), rename(contract)), [])
})
test('additional stage after approval, no ERP terminal state convention', () => {
  const d = JSON.parse(original)
  d.lifecycle.states.DELIVERED = 'Delivered'
  d.lifecycle.actions.deliver = {
    label: 'Deliver', operation: 'deliver', input: 'decision', from: ['APPROVED'],
    to: 'DELIVERED', guard: { role: 'admin' }
  }
  assert.deepEqual(check(JSON.stringify(d), contract), [])
})
test('duplicate field even when escaped, before last value wins', () => {
  const raw = original.replace('"reason":', '"re\\u0061son": {}, "reason":')
  expectError(raw, 'DUPLICATE', '/entities/request/fields/reason')
})
test('JSON syntax and pointer escaping', () => {
  expectError('{', 'JSON', '')
  expectError('{"a/b~":1,"a/b~":2}', 'DUPLICATE', '/a~1b~0')
})
test('missing trusted contract data fails closed', () =>
  expectError(original, 'SCHEMA', '/sources', '{"applicationId":"erp.requisition"}'))

// Each negative fixture changes a fresh copy. Assert the exact diagnostic, not just rejection.
const cases = [
  ['SCHEMA', '/formatVersion', '9.9'],
  ['SCHEMA', '/entities/request/fields/reason/writable', true],
  ['SCHEMA', '/entities/request/fields/reason/required', 'yes'],
  ['SCHEMA', '/lifecycle/actions/edit/from', ['DRAFT', 'DRAFT']],
  ['SCHEMA', '/queries/list/permission', undefined],
  ['APPLICATION', '/application/id', 'other'],
  ['PROTECTED', '/entities/request/fields/applicantId/source', 'input'],
  ['PROTECTED', '/entities/request/fields/documentNo/source', 'input'],
  ['PROTECTED', '/entities/line/fields/unit/source', 'input'],
  ['PROTECTED', '/lifecycle/inputs/decision/fields/applicantId', { type: 'id' }],
  ['SCHEMA', '/entities/request/collections/items/maxItems', 0],
  ['RANGE', '/entities/line/fields/quantity/max', 0],
  ['REFERENCE', '/application/root', 'absent'],
  ['REFERENCE', '/entities/request/collections/items/entity', 'absent'],
  ['REFERENCE', '/entities/request/collections/items/catalog/query', 'absent'],
  ['REFERENCE', '/entities/request/collections/items/uniqueBy/0', 'missing'],
  ['REFERENCE', '/views/form/tables/items/columns/1', 'missing'],
  ['REFERENCE', '/views/list/filters/0', 'absent'],
  ['REFERENCE', '/views/form/create', 'absent'],
  ['REFERENCE', '/views/dialogs/byAction/cancel', { prompt: 'opinion', trim: true }],
  ['REFERENCE', '/queries/list/scope', 'absent'],
  ['REFERENCE', '/access/policies/visible/any/0/role', 'absent'],
  ['REFERENCE', '/lifecycle/actions/approve/guard/policy', 'absent'],
  ['REFERENCE', '/lifecycle/actions/edit/from/0', 'missing'],
  ['REFERENCE', '/lifecycle/actions/submit/to', 'missing'],
  ['REFERENCE', '/lifecycle/actions/approve/input', 'missing'],
  ['REFERENCE', '/audit/changes/rows/items/fields/1', 'missing'],
  ['REFERENCE', '/execution/receipt/1', 'missing'],
  ['REFERENCE', '/extensions/assistant/context', 'missing'],
  ['BINDING', '/execution/revision/field', 'reason'],
  ['DUPLICATE', '/lifecycle/actions/edit/operation', 'addRequisition'],
  ['CREATE', '/lifecycle/actions/add/to', '$same'],
  ['REQUIRED', '/lifecycle/actions/submit/guard', undefined],
  ['EFFECT', '/lifecycle/actions/approve/set/applicantId', 'actor.id'],
  ['UNREACHABLE', '/lifecycle/states/LOST', '孤立']
]
for (const [code, path, value] of cases) {
  test((code) + ' ' + path, () => {
    const d = JSON.parse(original)
    const keys = path.slice(1).split('/')
    const last = keys.pop()
    keys.reduce((o, k) => o[k], d)[last] = value
    expectError(JSON.stringify(d), code, path)
  })
}
test('circular role dependency', () => {
  const d = JSON.parse(original)
  d.access.roles.owner = { role: 'owner' }
  expectError(JSON.stringify(d), 'CYCLE', '/access/roles/owner/role')
})
test('changing the root cannot redirect protected fields to an editable clone', () => {
  const d = JSON.parse(original)
  d.entities.copy = structuredClone(d.entities.request)
  d.entities.copy.fields.applicantId.source = 'input'
  d.application.root = 'copy'
  expectError(JSON.stringify(d), 'PROTECTED', '/application/root')
})
test('changing the child cannot redirect protected snapshots to an editable clone', () => {
  const d = JSON.parse(original)
  d.entities.copy = structuredClone(d.entities.line)
  d.entities.copy.fields.unit.source = 'input'
  d.entities.request.collections.items.entity = 'copy'
  expectError(JSON.stringify(d), 'PROTECTED', '/entities/request/collections/items/entity')
})
test('disconnected cycle is unreachable despite incoming edges', () => {
  const d = JSON.parse(original)
  d.lifecycle.actions.submit.from = ['REJECTED']
  const raw = JSON.stringify(d)
  for (const s of ['PENDING', 'REJECTED', 'APPROVED']) expectError(raw, 'UNREACHABLE', '/lifecycle/states/' + s)
})
test('action references an input without a handler', () => {
  const d = JSON.parse(original)
  delete d.execution.handlers.byInput.save
  expectError(JSON.stringify(d), 'HANDLER', '/lifecycle/actions/add/input')
})
test('CLI exits 0 for valid, 1 for diagnostics and 2 for usage', () => {
  const cli = (...args) => spawnSync(process.execPath, [fileURLToPath(new URL('./check.mjs', import.meta.url)), ...args],
    { encoding: 'utf8' })
  assert.equal(cli(file('application'), file('contract')).status, 0)
  const invalid = cli(file('contract'), file('contract'))
  assert.equal(invalid.status, 1)
  assert.ok(JSON.parse(invalid.stderr).some(e => e.path === '/entities'))
  assert.equal(cli().status, 2)
})
test('document ownership is trusted independently of submitted definitions', () => {
  for (const [entity,field] of [['request','id'],['request','status'],['request','version'],['request','allowedActions'],['line','id']]) {
    const d = JSON.parse(original)
    d.entities[entity].fields[field].source='input'
    expectError(JSON.stringify(d),'PROTECTED','/entities/'+entity+'/fields/'+field+'/source')
  }
  const conflicting=JSON.parse(contract)
  conflicting.sources.request.status='input'
  expectError(original,'PROTECTED','/sources/request/status',JSON.stringify(conflicting))
})
