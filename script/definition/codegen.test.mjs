import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { outputs, generate } from './codegen.mjs'
import { render } from './document-target.mjs'

const read = path => readFileSync(new URL(path,import.meta.url),'utf8').replaceAll('\r\n','\n')
const parse = path => JSON.parse(read(path))
function fixture() {
  const feature = parse('../baseline/modules.json').modules.find(f=>f.key==='loan')
  const versions = parse('../../ruoyi-modules/ruoyi-erp/src/main/resources/models/loan.releases.json')
  return [feature,versions[1],parse('bindings/loan.json'),versions]
}

test('all registered document targets regenerate from sources into empty directories and preserve installed SQL', t=>{
  const dir=mkdtempSync(join(tmpdir(),'document-compile-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  for(const run of ['a','b']) generate('--stage',null,join(dir,run))
  assert.throws(()=>generate('--stage',null,join(dir,'a')),/EEXIST/)
  const files=outputs()
  for(const [p,content] of Object.entries(files)) {
    for(const run of ['a','b']) assert.equal(readFileSync(join(dir,run,p),'utf8'),content)
    if(p.endsWith('.sql')||p.endsWith('.approval.json')) assert.equal(content,read('../../'+p))
  }
  assert.throws(()=>generate('--write',join(dir,'empty'),'stale'),/unreviewed/)
})

test('native dispatch, transport permissions, aggregate writes and approval scope agree',()=>{
  const files=outputs()
  for(const f of parse('../baseline/modules.json').modules.filter(f=>f.template==='document')) {
    const file=suffix=>Object.entries(files).find(([key])=>key.endsWith(suffix))[1]
    const java=file('/'+f.model+'Controller.java')
    const flow=file('/'+f.model+'Workflow.java')
    const api=file('/erp/'+f.key+'/index.ts')
    const model=parse('../../ruoyi-modules/ruoyi-erp/src/main/resources/models/'+f.key+'.releases.json')[1]
    for(const [action,spec] of Object.entries(model.lifecycle.actions)){
      assert.ok(java.includes('@Operation(operationId = "'+spec.operation+'")'))
      assert.ok(java.includes('@SaCheckPermission("erp:'+f.key+':'+action+'")'))
      assert.ok(api.includes(spec.operation))
      assert.equal(flow.includes('"'+action+'", Operation.'),spec.input==='decision')
    }
    assert.equal(java.match(/@RequestHeader\("Idempotency-Key"\)/g).length,Object.keys(model.lifecycle.actions).length)
  }
})

test('a renamed document uses declared operation IDs and a distinct graph without editing templates',()=>{
  const [f,d,s,versions]=fixture()
  Object.assign(f,{key:'rental',route:'/erp/rental',model:'Rental'})
  d.application.id='erp.rental'
  d.access.permissionPrefix='erp:rental:'
  d.lifecycle.actions.approve.operation='confirmRental'
  s.flow.code='managed_rental'
  const {files,bindings}=render(f,d,s,versions)
  assert.equal(bindings[0].flowCode,'managed_rental_3')
  assert.match(files['ui/src/api/erp/rental/index.ts'],/approve: confirmRental/)
  assert.match(files['ui/src/views/erp/rental/document.ts'],/getRentalTask/)
})

test('missing type, altered approval semantics, invalid identifiers and release gaps are rejected',()=>{
  for(const change of [
    (f,d,s)=>delete s.inputs.receipt,
    (f,d)=>d.lifecycle.actions.approve.guard.policy='owner',
    (f,d)=>d.lifecycle.actions.submit.to='ISSUED',
    (f,d)=>d.lifecycle.actions.submit.operation='bad.name',
    (f,d,s)=>s.flow.versions[0].reviewNode='apply',
    (f,d,s)=>s.flow.versions.reverse(),
    (f,d,s)=>s.flow.title="invalid'"
  ]) {
    const args=fixture()
    change(...args)
    assert.throws(()=>render(...args))
  }
})

test('standard page dispatch follows binding and refuses structured fulfillment commands',()=>{
  const files=outputs()
  const page=files['ui/src/views/erp/booking/index.vue']
  assert.ok(page && !page.includes('__KEY__'))
  const model=parse('../../ruoyi-modules/ruoyi-erp/src/main/resources/models/booking.application.json')
  for(const [key,a] of Object.entries(model.lifecycle.actions))
    assert.ok(page.includes("case '"+key+"': await api."+a.operation+"("))
  const [f,d,s,versions]=fixture()
  assert.throws(()=>render(f,d,{...s,page:'standard'},versions),/Native editor required/)
})
test('standard native names follow registered model and accept explicit overrides', async () => {
  const {resolveBinding}=await import('./document-target.mjs')
  const [f,,s]=fixture()
  const resolved=resolveBinding({...f,model:'RentalOrder'},s)
  assert.equal(resolved.detail,'RentalOrderDetail')
  assert.equal(resolved.inputs.save,'RentalOrderSave')
  assert.equal(resolved.inputs.receipt,'ReceiptInput')
  assert.equal(resolved.flow.code,'managed_loan')
  assert.equal(resolveBinding(f,{...s,actor:'Operator'}).actor,'Operator')
})

test('first build prepares both version archives without OpenAPI and never overwrites releases', async t=>{
  const {execFileSync}=await import('node:child_process')
  const {fileURLToPath}=await import('node:url')
  const {mkdirSync,writeFileSync}=await import('node:fs')
  const {dirname}=await import('node:path')
  const cwd=mkdtempSync(join(tmpdir(),'first-document-'))
  t.after(()=>rmSync(cwd,{recursive:true,force:true}))
  const prefix='ruoyi-modules/ruoyi-erp/src/main/resources/models/stocktake.'
  const copy=p=>{
    mkdirSync(dirname(join(cwd,p)),{recursive:true})
    writeFileSync(join(cwd,p),read('../../'+p))
  }
  for(const p of ['script/baseline/modules.json','script/definition/bindings/stocktake.json',
    'docs/agent/examples/stocktake.release-plan.json',...['application','storage','contract'].map(k=>prefix+k+'.json')]) copy(p)
  const prepare=()=>execFileSync(process.execPath,[fileURLToPath(new URL('document-release.mjs',import.meta.url)),
    'stocktake','--prepare','ui'],{cwd,stdio:'pipe'})
  prepare()
  assert.equal(readFileSync(join(cwd,prefix+'releases.json'),'utf8'),read('../../'+prefix+'releases.json'))
  const views=JSON.parse(readFileSync(join(cwd,'ui/src/views/erp/stocktake/releases.json'),'utf8'))
  assert.deepEqual(Object.keys(views),Object.keys(parse('../../'+prefix+'releases.json')))
  assert.equal(views[2].labels.approve,'复核并调账')
  assert.throws(prepare,/Existing release/)
  copy('docs/agent/examples/stocktake.release-lock.json')
  rmSync(join(cwd,prefix+'releases.json'))
  rmSync(join(cwd,'ui/src/views/erp/stocktake/releases.json'))
  assert.throws(prepare,/Existing release/)
})

test('presentation releases only change the business-to-graph mapping for every registered example', async ()=>{
  const {checkFrozen}=await import('./release.mjs')
  const releases={requisition:5,loan:5,booking:3,stocktake:3}
  for(const [key,last] of Object.entries(releases)) {
    const f=parse('../baseline/modules.json').modules.find(f=>f.key===key)
    const spec=parse('bindings/'+f.key+'.json')
    const versions=parse('../../ruoyi-modules/ruoyi-erp/src/main/resources/models/'+f.key+'.releases.json')
    for(const id of Object.keys(versions)) if(Number(id)>last) delete versions[id]
    spec.flow.versions=spec.flow.versions.filter(b=>b.version<=last)
    const graph=spec.flow.versions.at(-1)
    const build=()=>render(f,versions[1],spec,versions)
    const next=build()
    const lock=parse('../../docs/agent/examples/'+f.key+'.release-lock.json')
    lock.approvals=lock.approvals.filter(a=>a.version<=last)
    assert.deepEqual(next.approvals,lock.approvals)
    const mapped=JSON.parse(Object.entries(next.files).find(([p])=>p.endsWith('.approval.json'))[1])
    assert.deepEqual(mapped.at(-1),{...mapped.at(-2),version:last})
    assert.equal(mapped.at(-1).definitionId,graph.definitionId)
    delete versions[last]
    const before=build()
    assert.deepEqual(Object.keys(next.files).filter(p=>next.files[p]!==before.files[p]).map(p=>p.split('/').at(-1)),
      [f.key+'.approval.json'])
    spec.flow.versions.pop()
    const rebound=build()
    assert.throws(()=>checkFrozen(lock,{...lock,approvals:rebound.approvals}),/published approval/)
  }
})

test('a new decision constraint needs explicit graph review, subsequent labels inherit that graph', async ()=>{
  const [f,d,s,versions]=fixture()
  for(const id of Object.keys(versions)) if(Number(id)>5) delete versions[id]
  s.flow.versions=s.flow.versions.filter(b=>b.version<=5)
  const {compile}=await import('./release.mjs')
  const {project}=await import('./view.mjs')
  const next=compile(versions[5],[{version:'6.0.0',changes:{
    '/lifecycle/actions/submit/requireNonBlank':['note']
  }}]).versions[2]
  assert.equal(project(next).actions.submit.fields.note.required,true)
  versions[6]=next
  const build=()=>render(f,d,s,versions)
  assert.throws(build,/Non-presentation/)
  s.flow.versions.push({version:6,definitionId:8311600,reviewNode:'warehouseReview'})
  const explicit=build()
  versions[7]=structuredClone(next)
  versions[7].lifecycle.actions.submit.label='提交复核'
  const later=build()
  assert.equal(later.approvals.at(-1).digest,explicit.approvals.at(-1).digest)
  assert.equal(later.files['script/sql/workflow/loan.sql'],explicit.files['script/sql/workflow/loan.sql'])
  versions[7].lifecycle.actions.approve.guard.policy='owner'
  assert.throws(build,/Non-presentation/)
})

test('mandatory submission reasons are versioned and require explicit approval review across four documents',async ()=>{
  const {project}=await import('./view.mjs')
  for(const [key,last] of Object.entries({requisition:6,loan:6,booking:4,stocktake:4})) {
    const feature=parse('../baseline/modules.json').modules.find(f=>f.key===key)
    const spec=parse('bindings/'+key+'.json')
    const versions=parse('../../ruoyi-modules/ruoyi-erp/src/main/resources/models/'+key+'.releases.json')
    const field=key==='requisition'?'opinion':'note'
    const required=id=>project(versions[id]).actions.submit.fields[field].required
    assert.equal(required(last-1),false,key)
    assert.equal(required(last),true,key)
    for(const id of Object.keys(versions)) if(Number(id)>last) delete versions[id]
    spec.flow.versions=spec.flow.versions.filter(b=>b.version<last)
    assert.throws(()=>render(feature,versions[1],spec,versions),/Non-presentation/,key)
  }
})
