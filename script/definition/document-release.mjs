import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import { resolveBinding } from './document-target.mjs'
import assert from 'node:assert/strict'
import {checkStorage} from './storage.mjs'
import {compile,buildWithApproval,checkFrozen} from './release.mjs'
import {project} from './view.mjs'
import {switchSQL} from './release-switch.mjs'

export function release(key,mode,ui='../plus-ui',token,...args) {
assert.match(key,/^[a-z][A-Za-z0-9_]*$/)
const feature=JSON.parse(readFileSync('script/baseline/modules.json','utf8')).modules.find(f=>f.key===key)
const spec=resolveBinding(feature,JSON.parse(readFileSync('script/definition/bindings/'+key+'.json','utf8')))
const base = 'ruoyi-modules/ruoyi-erp/src/main/resources/models/'+key+'.'
const read = name => readFileSync(base+name+'.json','utf8')
const plan = JSON.parse(readFileSync('docs/agent/examples/'+key+'.release-plan.json','utf8'))
const {versions,changes} = compile(JSON.parse(read('application')),plan)
for (const d of Object.values(versions)) {
  assert.deepEqual(checkStorage(JSON.stringify(d),read('contract'),read('storage')),[])
}
const dir = join(ui,'src/views/erp',key)
const manifest = 'docs/agent/examples/'+key+'.release-lock.json'
const json = obj => JSON.stringify(obj,null,2)+'\n'
if (mode==='--prepare') {
  // Only for a first build. The final release still requires OpenAPI verification and a reviewed digest.
  assert.equal(feature.template,'document')
  const target=join(dir,'releases.json')
  const archive=base+'releases.json'
  assert.ok(![manifest,archive,target].some(path=>existsSync(path)),'Existing release or projection')
  const initial=Object.fromEntries(Object.entries(versions).map(([id,d])=>[id,project(d)]))
  mkdirSync(dir,{recursive:true})
  writeFileSync(archive,json(versions),{flag:'wx'})
  writeFileSync(target,json(initial),{flag:'wx'})
  return
}
const api = JSON.parse(readFileSync('openapi/erp/'+key+'/openapi.json','utf8'))
const schemas = api.components.schemas
const {views,lock} = buildWithApproval(ui,key,base,versions,changes,(view,lifecycle)=>{
  const exact = (keys,name) => assert.deepEqual(keys.sort(),Object.keys(schemas[name].properties).sort())
  exact([...view.form.fields,'version'],spec.inputs.save)
  assert.deepEqual(Object.keys(spec.lines).sort(),Object.keys(view.form.tables).sort())
  for (const [name,table] of Object.entries(view.form.tables)) {
    exact([...table.columns.filter(k=>table.fields[k].editable),table.key],spec.lines[name])
  }
  const types = spec.inputs
  const operations = Object.values(api.paths).flatMap(p=>Object.values(p)).map(o=>o.operationId)
  for (const [key,action] of Object.entries(view.actions)) {
    const binding = lifecycle.actions[key]
    assert.ok(operations.includes(binding.operation))
    if (!action.aggregate) exact([...Object.keys(action.fields),'version'],types[binding.input])
  }
},['script/definition/document-release.mjs',...(spec.page?['script/definition/standard.vue.tpl']:[])])
const hash = createHash('sha256').update(json(lock)).digest('hex')
if (existsSync(manifest)) checkFrozen(JSON.parse(readFileSync(manifest,'utf8')),lock)
if (mode==='--review') console.log(json(lock),hash)
else {
  const outputs = [[base+'releases.json',versions],[join(dir,'releases.json'),views],[manifest,lock]]
  if (mode==='--build') {
    assert.equal(token,hash,'review digest mismatch')
    mkdirSync(dir,{recursive:true})
    for (const [path,data] of outputs) writeFileSync(path,json(data))
  } else {
    for (const [path,data] of outputs)
      if (readFileSync(path,'utf8').replaceAll('\r','')!==json(data)) throw Error('Release drift '+path)
    if (mode==='--switch') {
      assert.equal(token,hash)
      assert.equal(args.length,3)
      console.log(switchSQL(...args.map(Number),lock.records.map(r=>r.id),key))
    } else assert.equal(mode,'--check')
  }
}

}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) release(...process.argv.slice(2))
