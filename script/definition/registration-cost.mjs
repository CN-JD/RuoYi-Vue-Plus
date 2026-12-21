import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {registration,expand} from './registration.mjs'
import {checkStorage} from './storage.mjs'

const read=p=>readFileSync(p,'utf8').replaceAll('\r','')
const json=JSON.parse
const lines=s=>s.trimEnd().split('\n').length
const values=o=>o && typeof o==='object'?Object.values(o).reduce((a,b)=>a+values(b),0):1
const baseline=process.argv[2]?json(read(process.argv[2])):null
const registry=registration(read,existsSync).registry
const sources=json(read('script/baseline/modules.source.json'))
const cases=[]
const normalized=v=>lines(JSON.stringify(v,null,2))
let oldLines=normalized(baseline?.registry??registry),newLines=normalized(sources)
for(const feature of registry.modules.filter(f=>f.template==='document')) {
  const key=feature.key
  const prefix=['docs/agent/examples/','ruoyi-modules/ruoyi-erp/src/main/resources/models/']
    .map(dir=>dir+key+'.').find(p=>existsSync(p+'definition.json'))
  const a=baseline?.documents[key].a??read(prefix+'application.json')
  const s=baseline?.documents[key].s??read(prefix+'storage.json')
  const source=read(prefix+'definition.json')
  const contract=read(prefix+'contract.json')
  const fixed=[contract,read('script/definition/bindings/'+key+'.json'),read('docs/agent/examples/'+key+'.release-plan.json')]
  const cost=files=>[files.reduce((n,p)=>n+lines(p),0),files.reduce((n,p)=>n+values(json(p)),0)]
  const consistent=files=>files.reduce((n,p)=>n+normalized(json(p)),0)
  oldLines+=consistent([a,s,...fixed])
  newLines+=consistent([source,...fixed])
  const {d,physical}=expand(feature,json(source),contract)
  assert.deepEqual(d,json(a))
  assert.deepEqual(physical,json(s))
  const columns=Object.values(physical.entities).reduce((n,e)=>n+Object.keys(e.columns).length,0)
  const explicit=values(json(source).storage.columns??{})
  console.log(key,'lines,scalar values',cost([a,s,...fixed]),cost([source,...fixed]),
    'columns/overrides/actions/grants',columns,explicit,feature.actions.length,Object.keys(d.queries).length+1)
  cases.push({feature,source,a,s,contract,binding:fixed[1]})
}
console.log('registry lines,scalar values',lines(JSON.stringify(baseline?.registry??registry,null,2)),
  values(baseline?.registry??registry),lines(read('script/baseline/modules.source.json')),values(sources))
console.log('normalized lines',oldLines,newLines)
const samples=[[],[]]
for(let i=0;i<110;i++) {
  for(const mode of [i%2,1-i%2]) {
    const start=performance.now()
    for(const {feature,source,a,s,contract} of cases) {
      if(mode) expand(feature,json(source),contract)
      else assert.deepEqual(checkStorage(a,contract,s),[])
    }
    if(i>=10) samples[mode].push(performance.now()-start)
  }
}
console.log('validation only / expansion and validation ms',
  samples.map(v=>{v.sort((a,b)=>a-b);return ((v[49]+v[50])/2).toFixed(3)}))

// Compare only the configuration edits. Both paths produce the same candidate
// contracts and SQL names. Neither executes a migration or modifies a release.
function trial({feature,source,a,s,contract,binding},mode,save=()=>{}) {
  const d=json(mode?source:a)
  const physical=mode?d.storage:json(s)
  const native=json(binding)
  const registryActions=[...feature.actions]
  switch(feature.key) {
    case 'stocktake':
      d.entities.stocktake.fields.binCode={type:'string',source:'input',maxLength:24,label:'库位'}
      d.views.form.fields.unshift('binCode')
      if(!mode) physical.entities.stocktake.columns.binCode='bin_code'
      break
    case 'loan':
      if(mode) physical.columns.loanLine.quantity='device_qty'
      else physical.entities.loanLine.columns.quantity='device_qty'
      break
    case 'booking':
      d.lifecycle.actions.releaseRoom={...d.lifecycle.actions.cancel,label:'释放场地',operation:'releaseRoom'}
      if(!mode) registryActions.push('releaseRoom')
      break
    case 'requisition':
      d.queries.catalog={...d.queries.supplies,operation:'getSupplyCatalog'}
      delete d.queries.supplies
      native.catalogs.catalog=native.catalogs.supplies
      delete native.catalogs.supplies
      d.entities.request.collections.items.catalog.query='catalog'
      break
    default: return
  }
  save(mode?'definition':'application',d)
  save('binding',native)
  if(!mode) {
    save('storage',physical)
    save('modules',registryActions)
  }
  if(mode) {
    const result=expand(feature,d,contract)
    return [result.d,result.physical,result.module.actions,native]
  }
  assert.deepEqual(checkStorage(JSON.stringify(d),contract,JSON.stringify(physical)),[])
  return [d,physical,registryActions,native]
}
for(const item of cases) {
  const original={definition:json(item.source),application:json(item.a),storage:json(item.s),
    binding:json(item.binding),modules:item.feature.actions}
  const files=[[],[]]
  const [before,after]=files.map((names,mode)=>trial(item,mode,(key,value)=>{
    if(JSON.stringify(original[key])!==JSON.stringify(value)) names.push(key)
  }))
  assert.deepEqual(before,after)
  console.log(item.feature.key,'edited sources',...files)
}
const migration='V99991231_999__extra.sql'
const proposed=structuredClone(sources)
proposed.migrations.push(migration)
const next=registration(p=>p==='script/baseline/modules.source.json'?JSON.stringify(proposed):read(p),
  p=>p==='script/sql/update/'+migration || existsSync(p)).registry
const previous=structuredClone(registry)
previous.migrations.push(migration)
previous.install.push('update/'+migration)
assert.deepEqual(next,previous)
console.log('migration occurrences',...[previous,proposed].map(r=>JSON.stringify(r).split(migration).length-1))
const times=[[],[]]
for(let i=0;i<110;i++) {
  for(const side of [i%2,1-i%2]) {
    const start=performance.now()
    for(const item of cases) trial(item,side)
    if(i>=10) times[side].push(performance.now()-start)
  }
}
console.log('four candidate edits and checks ms',times.map(v=>{v.sort((a,b)=>a-b);return ((v[49]+v[50])/2).toFixed(3)}))
