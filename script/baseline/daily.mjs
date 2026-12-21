import {createHash} from 'node:crypto'
import {execFileSync,spawnSync} from 'node:child_process'
import {existsSync,readFileSync,writeFileSync,statSync,realpathSync,mkdirSync,renameSync,readdirSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {isDeepStrictEqual} from 'node:util'
import {registry} from './registry.mjs'
import {consumers,plan} from './impact.mjs'
import {verifyConverters} from './converters.mjs'

const state='target/daily-state.json'
const pending='target/daily-pending.json'
const documents=registry.modules.filter(m=>m.template==='document')
const sha=data=>createHash('sha256').update(data).digest('hex')
const all=reason=>({full:true,incremental:false,selected:registry.modules.map(m=>m.key),reason})

// Compare working bytes, including untracked inputs in both repositories.
// A successful daily run never authorizes skipping the release/CI gate.
function snapshot(ui) {
  const files={}
  for(const [repo,root] of Object.entries({backend:'.',ui})) {
    const names=execFileSync('git',['ls-files','-co','--exclude-standard','-z'],{cwd:root,encoding:'utf8',maxBuffer:33554432})
    for(const name of names.split('\0').filter(Boolean).sort()) {
      const path=join(root,name)
      if(statSync(path,{throwIfNoEntry:false})?.isFile()) files[repo+'/'+name]=sha(readFileSync(path))
    }
  }
  const jdk=spawnSync(process.env.JAVA_HOME?join(process.env.JAVA_HOME,'bin/java'):'java',['-version'],{encoding:'utf8'})
  if(jdk.status!==0) throw Error('Cannot identify active Java runtime')
  return {ui:realpathSync(ui),node:process.version,java:[process.env.JAVA_HOME,jdk.stdout,jdk.stderr].join('|'),files}
}

export function dailyPlan(previous,current) {
  if(!previous?.files || previous.ui!==current.ui || previous.java!==current.java || previous.node!==current.node)
    return all('cold or changed environment')
  const changed=Object.keys(current.files).filter(p=>current.files[p]!==previous.files[p])
  if(Object.keys(previous.files).some(p=>!(p in current.files)) || changed.some(p=>!(p in previous.files)))
    return all('added, removed or renamed input')
  const scope=new Set(),locks=[]
  let shared=false
  for(const path of changed) {
    const lock=path.match(/^backend\/docs\/agent\/examples\/(\w+)\.release-lock\.json$/)
    if(lock) { locks.push(lock[1]); continue }
    if(/^backend\/ruoyi-modules\/ruoyi-erp\/src\/main\/java\/org\/dromara\/erp\/support\/.+\.java$/.test(path)) {
      shared=true
      continue
    }
    const service=path.match(/^backend\/ruoyi-modules\/ruoyi-erp\/src\/main\/java\/org\/dromara\/erp\/(\w+)\/service\/impl\/\w+\.java$/)
    const test=path.match(/^backend\/ruoyi-modules\/ruoyi-system\/src\/test\/java\/org\/dromara\/erp\/(\w+)\/(\w+)Test\.java$/)
    const doc=documents.find(m=>m.key===(service??test)?.[1])
    if(!doc || (test && doc.model!==test[2])) return all('outside native service/test scope: '+path)
    scope.add(doc.key)
  }
  if(shared || !changed.length) for(const doc of documents) scope.add(doc.key)
  if(locks.some(key=>!scope.has(key))) return all('unrelated release change')
  const selected=[...consumers(scope)]
  return {full:false,selected,incremental:!shared && changed.length>0,reason:shared?'shared document code':
    changed.length?'local implementation or tests':'repeat document suite',changed,browsers:plan(changed).browsers}
}

// Detect erased, replaced and stale class trees even when the source bytes did not change.
function outputs() {
  const hash=createHash('sha256')
  for(const dir of ['ruoyi-erp/target/daily/classes','ruoyi-system/target/daily/test-classes']) {
    const root=join('ruoyi-modules',dir)
    for(const file of readdirSync(root,{recursive:true}).sort()) {
      const path=join(root,file)
      if(statSync(path).isFile()) hash.update(file).update(sha(readFileSync(path)))
    }
  }
  return hash.digest('hex')
}

function main([action,ui]) {
  const now=snapshot(ui)
  if(action==='commit') {
    const start=JSON.parse(readFileSync(pending))
    if(!isDeepStrictEqual(start,now)) throw Error('Working files changed during verification. Re-run daily.')
    writeFileSync(pending,JSON.stringify({...now,outputs:outputs()}))
    renameSync(pending,state)
    return
  }
  if(action!=='begin') throw Error('Expected begin or commit')
  mkdirSync('target',{recursive:true})
  let previous
  try {
    if(!existsSync(pending)) {
      verifyConverters('ruoyi-modules/ruoyi-system/target/daily/classes')
      const saved=JSON.parse(readFileSync(state))
      if(saved.outputs===outputs()) previous=saved
    }
  } catch { /* absent or inconsistent outputs require a cold run */ }
  let result=dailyPlan(previous,now)
  if(!result.full) for(const path of result.changed.filter(p=>p.endsWith('.java'))) {
    const src=path.slice('backend/'.length)
    const output=src.replace('/src/main/java/','/target/daily/classes/')
      .replace('/src/test/java/','/target/daily/test-classes/').replace(/\.java$/,'.class')
    if(!existsSync(output) || statSync(src).mtimeMs<=statSync(output).mtimeMs) result=all('unsafe source timestamp')
  }
  writeFileSync(pending,JSON.stringify(now))
  console.log(JSON.stringify(result))
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) main(process.argv.slice(2))
