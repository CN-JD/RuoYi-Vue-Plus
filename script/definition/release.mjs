import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs'
import { resolve, relative, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { project, verifyRequisition } from './view.mjs'
import { registration } from './registration.mjs'
import { render } from './document-target.mjs'
import { switchSQL } from './release-switch.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const source = 'docs/agent/examples/requisition.'
const archive = 'ruoyi-modules/ruoyi-erp/src/main/resources/models/requisition.releases.json'
const manifest = 'docs/agent/examples/requisition.release-lock.json'
const read = p => readFileSync(resolve(root,p),'utf8').replaceAll('\r\n','\n')
const json = o => JSON.stringify(o,null,2)+'\n'
const hash = text => createHash('sha256').update(text).digest('hex')
const digest = obj => hash(json(obj))
const parsed = name => JSON.parse(read(source+name+'.json'))

// Everything outside the reviewed surface requires a new adapter/migration review.
export function review(previous, next) {
  const accepted = structuredClone(previous)
  const changes = []
  function allow(path,value) {
    const keys = path.slice(1).split('/')
    const key = keys.pop()
    const parent = keys.reduce((o,k)=>o[k],accepted)
    if (isDeepStrictEqual(parent[key],value)) return
    changes.push({path,before:parent[key] ?? null,after:value})
    parent[key] = value
  }
  allow('/application/definitionVersion',next.application.definitionVersion)
  const summary = next.views.form.summary
  if (isDeepStrictEqual([...summary].sort(),[...previous.views.form.summary].sort()))
    allow('/views/form/summary',summary)
  for (const [key,action] of Object.entries(previous.lifecycle.actions)) {
    const candidate = next.lifecycle.actions[key]
    if (!candidate) throw Error('removed action: '+key)
    allow('/lifecycle/actions/'+key+'/label',candidate.label)
    if (action.input==='decision' && candidate.requireNonBlank?.length===1 &&
        Object.hasOwn(previous.lifecycle.inputs.decision.fields,candidate.requireNonBlank[0]) &&
        previous.lifecycle.inputs.decision.fields[candidate.requireNonBlank[0]].type==='string')
      allow('/lifecycle/actions/'+key+'/requireNonBlank',candidate.requireNonBlank)
  }
  if (!isDeepStrictEqual(accepted,next)) throw Error('blocked: requires migration or native adapter review')
  return changes
}

export function compile(base, plan) {
  const versions = {1:base}, changes = []
  let prior = base
  for (const entry of plan) {
    const next = structuredClone(prior)
    const parts = v => {
      if (!/^\d+\.\d+\.\d+$/.test(v)) throw Error('invalid version')
      return v.split('.').map(Number)
    }
    const before = parts(prior.application.definitionVersion)
    const delta = parts(entry.version).map((n,i)=>n-before[i]).find(n=>n!==0)
    if (!(delta>0)) throw Error('non-increasing version')
    next.application.definitionVersion = entry.version
    for (const [path,value] of Object.entries(entry.changes)) {
      if (!/^\/(views\/form\/summary|lifecycle\/actions\/[a-zA-Z][a-zA-Z0-9_]*\/(label|requireNonBlank))$/.test(path))
        throw Error('blocked path: '+path)
      const keys = path.slice(1).split('/')
      const last = keys.pop()
      const parent = keys.reduce((o,k)=>{
        if (!Object.hasOwn(o,k)) throw Error('unknown path')
        return o[k]
      },next)
      parent[last] = value
    }
    changes.push(review(prior,next))
    versions[changes.length+1] = next
    prior = next
  }
  return {versions,changes}
}

export function build(ui) {
  const {versions,changes} = compile(parsed('application'),parsed('release-plan'))
  return buildWithApproval(ui,'requisition',source,versions,changes,verifyRequisition)
}

export function buildWithApproval(ui,key,source,versions,changes,verify,extra=[]) {
  const bindings = 'ruoyi-modules/ruoyi-erp/src/main/resources/models/'+key+'.approval.json'
  const sql = 'script/sql/workflow/'+key+'.sql'
  const {registry,files}=registration(read,p=>existsSync(resolve(root,p)),key)
  for(const [path,expected] of Object.entries(files))
    if(read(path)!==expected) throw Error('Registration drift: '+path)
  const feature = registry.modules[0]
  const installed = JSON.parse(read('script/baseline/modules.json'))
  if(!isDeepStrictEqual(feature,installed.modules.find(f=>f.key===key)) ||
    !isDeepStrictEqual(registry.install,installed.install) || !isDeepStrictEqual(registry.migrations,installed.migrations))
    throw Error('Module registration drift: '+key)
  const target = render(feature,versions[1],JSON.parse(read('script/definition/bindings/'+key+'.json')),versions)
  for (const [path,expected] of Object.entries(target.files)) {
    const actual = read(path.startsWith('ui/') ? resolve(ui,path.slice(3)) : path)
    if (actual!==expected) throw Error('Generated document drift: '+path)
  }
  const result = buildArchive(ui,key,source,versions,changes,verify,[...extra,bindings,sql,'script/sql/workflow/approval.sql',
    source+'definition.json','script/definition/registration.mjs','script/definition/codegen.mjs','script/definition/document-target.mjs','script/definition/bindings/'+key+'.json',
    'ruoyi-api/src/main/java/org/dromara/workflow/api/DocumentApproval.java',
    ...['service/impl/FlwDefinitionServiceImpl','mapper/FlwTaskMapper','service/impl/DocumentApprovalAdapter','service/ManagedDocumentGuard','listener/WorkflowSideEffectListener',
      'controller/FlwTaskController','controller/FlwInstanceController','controller/FlwDefinitionController']
      .map(name=>'ruoyi-modules/ruoyi-workflow/src/main/java/org/dromara/workflow/'+name+'.java')])
  result.lock.approvals = target.approvals
  return result
}

export function installInputs(registry,key) {
  const other=new Set()
  for(const m of registry.modules) {
    if(!m.migration || m.key===key) continue
    other.add(m.install ?? 'update/'+m.migration)
    for(const file of m.patches??[]) other.add('update/'+file)
  }
  return registry.install.filter(f=>!other.has(f))
}

export function buildArchive(ui,key,prefix,versions,changes,verify,extra=[]) {
  const registry = JSON.parse(read('script/baseline/modules.json'))
  const scope = registry.modules.find(f=>f.key===key)
  if (!scope || scope.template!=='document') throw Error('Unknown document')
  const views = {}, records = []
  for (const [id,d] of Object.entries(versions)) {
    const v = project(d)
    verify(v,d.lifecycle)
    views[id] = v
    records.push({id:Number(id),version:d.application.definitionVersion,definition:digest(d),view:digest(v)})
  }
  const inputs = [prefix+'contract.json',prefix+'storage.json','openapi/erp/'+key+'/openapi.json',...extra,
    ...['release','release-switch','check','schema','semantics','storage','view'].map(f=>'script/definition/'+f+'.mjs'),
    'script/definition/package-lock.json',
    ...installInputs(registry,key).map(f=>'script/sql/'+f)]
  const service = 'ruoyi-modules/ruoyi-erp/src/main/java'
  const paths = readdirSync(resolve(root,service),{recursive:true}).filter(p=>p.endsWith('.java')).map(p=>p.replaceAll('\\','/')).filter(p=>p.startsWith('org/dromara/erp/'+key+'/') || p.startsWith('org/dromara/erp/support/')).sort()
  const code = paths.map(p=>[p.replaceAll('\\','/'),hash(read(service+'/'+p))])
  const frontend = ['components/DocumentView/ApprovalProgress.vue','views/erp/'+key+'/index.vue','views/erp/'+key+'/document.ts','api/erp/'+key+'/index.ts','api/erp/intent.ts',
    ...readdirSync(resolve(ui,'src/components/DocumentView')).sort().map(p=>'components/DocumentView/'+p)]
  const renderer = frontend.map(p=>[p,hash(read(resolve(ui,'src',p)))])
  const lock = {application:versions[1].application.id,records,changes,service:digest(code),renderer:digest(renderer),
    dependencies:Object.fromEntries(inputs.map(p=>[p,hash(read(p))]))}
  return {versions,views,lock}
}

export function checkFrozen(old,lock) {
  if (old.approvals && !isDeepStrictEqual(old.approvals,lock.approvals?.slice(0,old.approvals.length)))
    throw Error('published approval changed or removed')
  if (old.application!==lock.application || !isDeepStrictEqual(old.records,lock.records.slice(0,old.records.length)))
    throw Error('published version changed or removed')
}

async function main([mode,uiArg,token,...rest]) {
  const ui = resolve(uiArg ?? resolve(root,'../plus-ui'))
  const {versions,views,lock} = build(ui)
  const outputs = [[resolve(root,archive),versions],[resolve(ui,'src/views/erp/requisition/releases.json'),views]]
  const fingerprint = digest(lock)
  if (mode!=='--check') {
    const {checkStorage} = await import('./storage.mjs')
    for (const definition of Object.values(versions)) {
      const errors = checkStorage(json(definition),read(source+'contract.json'),read(source+'storage.json'))
      if (errors.length) throw Error(json(errors))
    }
  }
  const old = parsed('release-lock')
  checkFrozen(old,lock)
  if (mode==='--review') {
    console.log(json(lock),fingerprint)
    return
  }
  if (mode==='--stage') {
    if (token!==fingerprint || rest.length!==1) throw Error('expected reviewed digest and new output directory')
    const dir = resolve(rest[0])
    mkdirSync(dir)
    for (const [name,data] of Object.entries({'definitions.json':versions,'views.json':views,'manifest.json':lock}))
      writeFileSync(resolve(dir,name),json(data),{flag:'wx'})
    return
  }
  if (mode==='--build') {
    if (token!==fingerprint) throw Error('review digest mismatch')
    for (const [file,obj] of [...outputs,[resolve(root,manifest),lock]]) {
      mkdirSync(dirname(file),{recursive:true})
      writeFileSync(file,json(obj))
    }
    return
  }
  if (digest(old)!==fingerprint) throw Error('release lock stale: review changes')
  for (const [file,obj] of outputs)
    if (read(file)!==json(obj)) throw Error('stale release artifact: '+relative(root,file))
  if (mode==='--switch') {
    if (token!==fingerprint || rest.length!==3) throw Error('expected reviewed digest, from, to, revision')
    console.log(switchSQL(...rest.map(Number),lock.records.map(r=>r.id)))
  } else if (mode==='--check') console.log('Release verified',fingerprint)
  else throw Error('expected --review, --build, --check or --switch')
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2))
