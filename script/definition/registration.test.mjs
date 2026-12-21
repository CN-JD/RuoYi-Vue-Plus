import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {expand,registration} from './registration.mjs'
import {render} from './document-target.mjs'
import {review,installInputs} from './release.mjs'

const file=p=>new URL('../../'+p,import.meta.url)
const read=p=>readFileSync(file(p),'utf8')
const json=p=>JSON.parse(read(p))
const source='script/baseline/modules.source.json'
const prefix=key=>'ruoyi-modules/ruoyi-erp/src/main/resources/models/'+key+'.'
function fixture(key) {
  const feature=json(source).modules.find(f=>f.key===key)
  const spec=json(prefix(key)+'definition.json')
  const contract=read(prefix(key)+'contract.json')
  return {spec,build:()=>expand(feature,spec,contract)}
}
function register(input) {
  return registration(p=>p===source?JSON.stringify(input):read(p),p=>existsSync(file(p)))
}

test('stocktake optional input projects a column but still requires migration and adapter review',()=>{
  const {spec,build}=fixture('stocktake')
  const before=build()
  spec.entities.stocktake.fields.binCode={type:'string',source:'input',maxLength:24,label:'库位'}
  spec.views.form.fields.unshift('binCode')
  const next=build()
  assert.equal(next.physical.entities.stocktake.columns.binCode,'bin_code')
  assert.throws(()=>review(before.d,next.d),/blocked/)
  spec.storage.columns={stocktake:{binCode:'purpose'}}
  assert.throws(build,/COLLISION/)
  spec.storage.columns={stocktake:{allowedActions:'actions'}}
  assert.throws(build,/transient/)
})

test('loan retains native quantity mapping, independent ownership and explicit exceptions',()=>{
  const {spec,build}=fixture('loan')
  assert.equal(build().physical.entities.loanLine.columns.quantity,'qty')
  spec.storage.columns.loanLine.quantity='device_qty'
  assert.equal(build().physical.entities.loanLine.columns.quantity,'device_qty')
  spec.entities.loan.fields.borrowerId.source='input'
  assert.throws(build,/PROTECTED/)
})

test('booking action feeds registration and permission, never grants a role or changes frozen lifecycle',()=>{
  const {spec,build}=fixture('booking')
  const before=build()
  const actions=spec.lifecycle.actions
  actions.releaseRoom={...actions.cancel,label:'释放场地',operation:'releaseRoom'}
  const {module,d}=build()
  assert.ok(module.actions.includes('releaseRoom'))
  const binding=json('script/definition/bindings/booking.json')
  const result=render(module,d,binding,Object.fromEntries(binding.flow.versions.map(({version})=>[version,d])))
  const controller=Object.entries(result.files).find(([p])=>p.endsWith('Controller.java'))[1]
  assert.match(controller,/@SaCheckPermission\("erp:booking:releaseRoom"\)/)
  assert.deepEqual(d.access,before.d.access)
  assert.throws(()=>review(before.d,d))
  delete actions.releaseRoom
  spec.queries.detail.permission='list'
  assert.throws(build,/permission/)
  delete spec.queries.detail.permission
  spec.access.permissionPrefix='erp:other:'
  assert.throws(build,/prefix/)
})

test('one migration entry drives both paths and module ownership, preserves legacy split',()=>{
  const input=json(source)
  const {registry}=register(input)
  assert.deepEqual(registry,json('script/baseline/modules.json'))
  assert.ok(registry.install.includes('install/document.sql'))
  assert.equal(registry.modules.find(f=>f.key==='requisition').install,'install/requisition.sql')
  const file='V99991231_999__extra.sql'
  input.migrations.push(file)
  assert.throws(()=>register(input),/Missing/)
  const trial=registration(p=>p===source?JSON.stringify(input):read(p),p=>p.endsWith(file)||existsSync(new URL('../../'+p,import.meta.url)))
  assert.equal(trial.registry.migrations.at(-1),file)
  assert.equal(trial.registry.install.at(-1),'update/'+file)
  input.migrations.pop()
  input.migrations.find(m=>m.owner==='stocktake').owner='loan'
  assert.throws(()=>register(input),/Missing migration/)
})

test('a later owned patch follows the initial migration and only enters its own release',()=>{
  const input=json(source)
  const file='V99991231_999__add_menu.sql'
  input.migrations.push({owner:'booking',file})
  const generate=()=>registration(p=>p===source?JSON.stringify(input):read(p),
    p=>p==='script/sql/update/'+file || existsSync(new URL('../../'+p,import.meta.url))).registry
  const next=generate()
  assert.deepEqual(next.modules.find(f=>f.key==='booking').patches,[file])
  assert.equal(next.migrations.at(-1),file)
  assert.equal(installInputs(next,'booking').at(-1),'update/'+file)
  assert.deepEqual(installInputs(next,'loan'),installInputs(json('script/baseline/modules.json'),'loan'))
  input.migrations.at(-1).install=['install/document.sql']
  assert.throws(generate)
})

test('duplicate keys, conflicting actions and detached storage owners are rejected',()=>{
  assert.throws(()=>registration(p=>p===source?'{"modules":[],"modules":[]}':read(p),()=>true),/DUPLICATE/)
  const input=json(source)
  input.modules.find(f=>f.key==='loan').actions=['approve']
  assert.throws(()=>register(input))
  const {spec,build}=fixture('loan')
  spec.storage.managed.missing=['hidden']
  assert.throws(build,/Unknown storage entity/)
})

test('a scoped release does not read unrelated business definitions',()=>{
  const trial=registration(p=>{
    assert.ok(!p.includes('booking.definition'))
    return read(p)
  },p=>existsSync(file(p)),'loan')
  assert.deepEqual(trial.registry.modules.map(m=>m.key),['loan'])
  assert.equal(Object.keys(trial.files).length,2)
})

test('requisition catalog rename retains list permission, reviewed supply contract and assistant scope',()=>{
  const key='requisition'
  const p='docs/agent/examples/requisition.'
  const spec=json(p+'definition.json')
  const binding=json('script/definition/bindings/requisition.json')
  const feature=json(source).modules.find(f=>f.key===key)
  const contract=read(p+'contract.json')
  const before=expand(feature,spec,contract)
  spec.queries.catalog={...spec.queries.supplies,operation:'getSupplyCatalog'}
  delete spec.queries.supplies
  spec.entities.request.collections.items.catalog.query='catalog'
  binding.catalogs.catalog=binding.catalogs.supplies
  delete binding.catalogs.supplies
  const {module,d}=expand(feature,spec,contract)
  assert.equal(d.queries.catalog.permission,'list')
  assert.deepEqual(d.extensions.assistant.permissions,['list','add'])
  const result=render(module,d,binding,Object.fromEntries(binding.flow.versions.map(({version})=>[version,d])))
  const controller=Object.entries(result.files).find(([p])=>p.endsWith('Controller.java'))[1]
  assert.match(controller,/getSupplyCatalog"\)\s+@SaCheckPermission\("erp:requisition:list"\)/)
  assert.throws(()=>review(before.d,d),/blocked/)
})
