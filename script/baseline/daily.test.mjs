import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {dailyPlan} from './daily.mjs'
import {consumers,plan} from './impact.mjs'
import {verifyConverters} from './converters.mjs'
import {modules} from './registry.mjs'

const docs=modules.filter(m=>m.template==='document')
const main='backend/ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/'
const tests='backend/ruoyi-modules/ruoyi-system/src/test/java/org/dromara/erp/'
const original=names=>({ui:'ui',java:'21',node:'24',files:Object.fromEntries(names.map(n=>[n,'old']))})
function delta(...names) {
  const previous=original(names)
  const now=structuredClone(previous)
  for(const n of names) now.files[n]='new'
  return dailyPlan(previous,now)
}

test('each registered document selects its own service and actual test under ruoyi-system',()=>{
  for(const {key,model} of docs) {
    const service=main+key+'/service/impl/'+model+'ServiceImpl.java'
    const spec=tests+key+'/'+model+'Test.java'
    const result=delta(service,spec,'backend/docs/agent/examples/'+key+'.release-lock.json')
    assert.equal(result.incremental,true)
    assert.ok(result.selected.includes(key))
    assert.equal(result.browsers,'matrix')
    assert.deepEqual(delta(spec).selected,result.selected)
    assert.ok(delta(spec.replace(model+'Test','UnregisteredTest')).full)
  }
})

test('mixed edits take the union, support closes over documents and dependencies flow toward consumers',()=>{
  const [a,b]=docs
  const two=delta(...[a,b].map(m=>main+m.key+'/service/impl/Rules.java'))
  assert.ok([a,b].every(m=>two.selected.includes(m.key)))
  const shared=delta(main+'support/model/DocumentModel.java')
  assert.ok(docs.every(m=>shared.selected.includes(m.key)))
  assert.equal(shared.incremental,false)
  const chain=['a','b','c','d'].map((key,i)=>({key,dependsOn:[['d'],['a'],['b'],[]][i]}))
  assert.deepEqual([...consumers(['a'],chain)],['a','b','c'])
})

test('cold, environment, new, removed, unmatched locks, unknown and contract edits widen coverage',()=>{
  const base=original(['old'])
  for(const old of [null,{...base,ui:'other'},{...base,java:'22'},original([]),original(['old','deleted'])])
    assert.ok(dailyPlan(old,base).full)
  for(const path of ['backend/docs/agent/examples/loan.release-lock.json',main+'loan/controller/LoanController.java',
    'backend/script/sql/update/V2.sql','ui/src/components/DocumentView/index.vue','backend/pom.xml',
    'backend/ruoyi-api/src/main/java/org/dromara/workflow/api/DocumentApproval.java','unrecognized'])
    assert.ok(delta(path).full,path)
  for(const path of ['backend/ruoyi-api/src/main/java/org/dromara/workflow/api/DocumentApproval.java',
    'ui/src/components/DocumentView/index.vue','backend/pom.xml'])
    assert.equal(plan([path]).browsers,'matrix')
})

test('a duplicate generated suffix cannot satisfy the exact converter index',t=>{
  const root=mkdtempSync(join(tmpdir(),'pilot-classes-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  mkdirSync(join(root,'META-INF/mapstruct-plus'),{recursive:true})
  mkdirSync(join(root,'demo'))
  const index=join(root,'META-INF/mapstruct-plus/module-mappers')
  writeFileSync(index,'adapter=demo.Adapter__2\nbean=demo.ExampleMapperImpl\n')
  for(const name of ['Adapter__2','ExampleMapper__1Impl']) writeFileSync(join(root,'demo',name+'.class'),'fixture')
  assert.throws(()=>verifyConverters(root),/Missing generated converter/)
  writeFileSync(join(root,'demo','ExampleMapperImpl.class'),'fixture')
  assert.equal(verifyConverters(root),2)
  writeFileSync(index,'adapter=demo.Adapter__2')
  assert.throws(()=>verifyConverters(root),/Incomplete/)
})
