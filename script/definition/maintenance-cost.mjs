import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {tmpdir} from 'node:os'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
import {render} from './document-target.mjs'
import {compile} from './release.mjs'
import {project} from './view.mjs'

// Run from the backend root. Optionally pass a local pre-change renderer with its sibling template.
const prior=process.argv[2] ? (await import(pathToFileURL(resolve(process.argv[2])))).render : render
const read=path=>JSON.parse(readFileSync(path,'utf8'))
const releases={requisition:5,loan:5,booking:3,stocktake:3}
const cases=read('script/baseline/modules.json').modules.filter(f=>Object.hasOwn(releases,f.key)).map(feature=>{
  const key=feature.key
  const prefix='ruoyi-modules/ruoyi-erp/src/main/resources/models/'+key+'.'
  const base=read(prefix+'releases.json')[1]
  const plan=read('docs/agent/examples/'+key+'.release-plan.json').slice(0,releases[key]-1)
  const spec=read('script/definition/bindings/'+key+'.json')
  spec.flow.versions=spec.flow.versions.filter(b=>b.version<releases[key])
  const old=compile(base,plan.slice(0,-1)).versions
  const baseline=render(feature,base,spec,old)
  const explicit=structuredClone(spec)
  const last=explicit.flow.versions.at(-1)
  explicit.flow.versions.push({...last,version:plan.length+1,definitionId:last.definitionId+100})
  const run=legacy=>{
    const {versions}=compile(base,plan)
    const result=(legacy?prior:render)(feature,base,legacy?explicit:spec,versions)
    const views=Object.values(versions).map(project)
    return {result,views,versions}
  }
  const a=run(true), b=run(false)
  assert.deepEqual(a.views,b.views)
  const delta=r=>Object.keys(r.result.files).filter(p=>baseline.files[p]!==r.result.files[p])
  assert.equal(delta(a).length,3)
  assert.deepEqual(delta(b),[prefix+'approval.json'])
  const stage=(dir,legacy)=>{
    const save=(name,data)=>writeFileSync(resolve(dir,key+'-'+name),typeof data==='string'?data:JSON.stringify(data,null,2))
    save('plan.json',plan)
    if(legacy) save('binding.json',explicit)
    const output=run(legacy)
    for(const p of delta(output)) save(p.split('/').at(-1),output.result.files[p])
    save('releases.json',output.versions)
    save('views.json',output.views)
  }
  return {key,run,stage}
})
assert.equal(cases.length,Object.keys(releases).length)
const samples=[[],[]]
for(let i=0;i<110;i++) {
  for(const side of [i%2,1-i%2]) {
    const start=performance.now()
    for(const item of cases) item.run(side===0)
    if(i>=10) samples[side].push(performance.now()-start)
  }
}
console.log(cases.map(c=>c.key), 'four-document median ms, explicit / inherited',
  samples.map(values=>values.sort((a,b)=>a-b)[49].toFixed(3)))

const dir=mkdtempSync(resolve(tmpdir(),'document-maintenance-'))
try {
  const times=[[],[]]
  for(let i=0;i<24;i++) {
    for(const side of [i%2,1-i%2]) {
      const start=performance.now()
      for(const item of cases) item.stage(dir,side===0)
      if(i>=4) times[side].push(performance.now()-start)
    }
  }
  console.log('with temporary writes excluding release lock, ms',times.map(v=>v.sort((a,b)=>a-b)[9].toFixed(3)))
} finally {
  rmSync(dir,{recursive:true,force:true})
}
