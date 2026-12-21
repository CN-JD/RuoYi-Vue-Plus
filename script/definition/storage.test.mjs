import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { checkStorage, impact } from './storage.mjs'
import { open, seed } from './experiment/loan.mjs'

const read = (name, part) => readFileSync(new URL('../../docs/agent/examples/' + name + '.' + part + '.json', import.meta.url), 'utf8')
function fixture(name = 'requisition') {
  const raw = read(name, 'application'), trusted = read(name, 'contract'), storage = read(name, 'storage')
  const app = JSON.parse(raw), db = JSON.parse(storage)
  return { app, db, errors: () => checkStorage(JSON.stringify(app), trusted, JSON.stringify(db)),
    changes: () => impact([JSON.parse(raw), JSON.parse(storage)], [app, db]) }
}

for (const name of ['requisition', 'equipment-loan']) {
  test(name + ' storage is complete, including original JSON keys', () => {
    assert.deepEqual(checkStorage(...['application', 'contract', 'storage'].map(k => read(name, k))), [])
    assert.deepEqual(fixture(name).changes(), [])
  })
}

test('additional business field requires a migration decision, input contract and historical review', () => {
  const { app, db, changes, errors } = fixture()
  app.entities.request.fields.location = { type: 'string', source: 'input', required: true, maxLength: 80 }
  assert.deepEqual(errors().map(e => [e.code, e.path]), [['UNMAPPED', '/entities/request/columns/location']])
  const [change] = changes()
  assert.equal(change.path, '/entities/request/fields/location')
  assert.equal(change.kind, 'add')
  for (const topic of ['migration','input','openapi','adapter','historicalData']) assert.ok(change.review.includes(topic))
  db.entities.request.columns.location = 'use_location'
  assert.deepEqual(errors(), [])
  assert.equal(changes()[1].path, '/storage/entities/request/columns/location')
})
test('snapshot and link drift require review, even with unchanged application id', () => {
  const { app, db, changes } = fixture()
  app.entities.line.fields.unit.maxLength = 8
  db.collections.items.foreignKey = 'other_id'
  assert.ok(changes().find(c => c.path.endsWith('/unit')).review.includes('snapshot'))
  assert.ok(changes().find(c => c.path.endsWith('/collections')).review.includes('ownership'))
})
test('column reassignment, removal and narrowing remain visible', () => {
  const { app, db, changes } = fixture()
  db.entities.line.columns.unit = 'unit_name'
  delete app.entities.request.fields.approveTime
  app.entities.request.fields.reason.maxLength = 30
  assert.ok(changes()[0].review.includes('historicalData'))
  assert.deepEqual(changes().map(c => [c.kind,c.path]), [
    ['change','/entities/request/fields/reason'], ['remove','/entities/request/fields/approveTime'],
    ['change','/storage/entities/line/columns/unit']
  ])
})
for (const [label, mutate, code, path] of [
  ['computed field', s => { s.entities.request.columns.allowedActions = 'actions' }, 'ORPHAN', '/entities/request/columns/allowedActions'],
  ['shared parent key', s => { s.collections.items.foreignKey = 'id' }, 'COLLISION', '/entities/line/columns/id'],
  ['missing parent key', s => { delete s.collections.items }, 'UNMAPPED', '/collections/items'],
  ['managed timestamp', s => { s.entities.request.columns.reason = 'create_time' }, 'COLLISION', '/entities/request/columns/reason'],
  ['SQL expressions', s => { s.entities.request.columns.id = 'coalesce(id,0)' }, 'SCHEMA', '/entities/request/columns/id']
]) {
  test('reject ' + label, () => {
    const { db, errors } = fixture()
    mutate(db)
    assert.ok(errors().some(e => e.code === code && e.path === path))
  })
}
test('actual loan tables have only owned data, ledger and balance view are separate', t => {
  const { db } = fixture('equipment-loan')
  const connection = open(':memory:')
  t.after(() => connection.close())
  seed(connection)
  const names = table => connection.prepare('SELECT name FROM pragma_table_info(?)').all(table).map(r => r.name).sort()
  assert.deepEqual(names(db.entities.loan.table), Object.values(db.entities.loan.columns).sort())
  assert.deepEqual(names(db.entities.loanLine.table),
    [...Object.values(db.entities.loanLine.columns), db.collections.devices.foreignKey].sort())
  const type = connection.prepare('SELECT type FROM sqlite_master WHERE name=?')
  assert.equal(type.get(db.external.movements.resource).type, 'table')
  assert.equal(type.get(db.external.balances.resource).type, 'view')
})
for (const key of ['movements','balances']) {
  test('reject replacing owned lines with ' + key, () => {
    const { db, errors } = fixture('equipment-loan')
    db.entities.loanLine.table = db.external[key].resource
    assert.ok(errors().some(e => e.path === '/entities/loanLine/table' && e.code === 'COLLISION'))
  })
}
