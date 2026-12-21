import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { build, review, compile, checkFrozen } from './release.mjs'
import { checkStorage } from './storage.mjs'
import { readExample } from './view.mjs'
import { switchSQL } from './release-switch.mjs'

const ui = process.env.PILOT_UI_ROOT ?? fileURLToPath(new URL('../../../plus-ui/',import.meta.url))
const read = part => readFileSync(new URL('../../docs/agent/examples/requisition.'+part+'.json',import.meta.url),'utf8')
test('clean staged builds match byte for byte, reject stale approval and refuse overwrites', t=>{
  const dir=mkdtempSync(join(tmpdir(),'m4-stage-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const token=createHash('sha256').update(read('release-lock').replaceAll('\r\n','\n')).digest('hex')
  const stage=(label,hash=token)=>execFileSync(process.execPath,[
    fileURLToPath(new URL('./release.mjs',import.meta.url)),'--stage',ui,hash,join(dir,label)
  ],{stdio:'pipe'})
  assert.throws(()=>stage('bad','stale'),/reviewed digest/)
  assert.equal(existsSync(join(dir,'bad')),false)
  stage('a')
  stage('b')
  assert.throws(()=>stage('a'),/EEXIST/)
  for (const file of ['definitions.json','views.json','manifest.json'])
    assert.deepEqual(readFileSync(join(dir,'a',file)),readFileSync(join(dir,'b',file)))
})

test('release reproducibility, reviewed digests and old view binding',()=>{
  const {versions,views,lock} = build(ui)
  const rebound = structuredClone(lock)
  rebound.approvals[0].digest = 'changed'
  assert.throws(()=>checkFrozen(lock,rebound),/published approval/)
  assert.equal(JSON.stringify(build(ui)),JSON.stringify({versions,views,lock}))
  assert.deepEqual(lock,JSON.parse(read('release-lock')))
  for (const model of Object.values(versions))
    assert.deepEqual(checkStorage(JSON.stringify(model),read('contract'),read('storage')),[])
  assert.equal(views[1].actions.approve.fields.opinion.required,false)
  assert.equal(views[2].actions.approve.fields.opinion.required,true)
  assert.notDeepEqual(views[1].form.summary,views[2].form.summary)
  const edited = structuredClone(lock)
  edited.records[0].definition='replaced'
  assert.throws(()=>checkFrozen(lock,edited),/published/)
  assert.throws(()=>checkFrozen(lock,{...lock,records:lock.records.slice(0,1)}),/published/)
})
test('out-of-order releases, unknown versions and unsupported edits fail closed',()=>{
  const req=readExample('requisition')
  for (const changes of [{'/entities/request/fields/applicantId/source':'input'},
    {'/views/form/summary':['status']},{'/lifecycle/actions/approve/to':'VOIDED'}])
    assert.throws(()=>compile(req,[{version:'0.2.0',changes}]),/blocked/)
  assert.throws(()=>compile(req,[{version:'0.1.0',changes:{}}]),/non-increasing/)
  for(const args of [[1,3,1],[1,1,1],[2,1,0],[2,1,1.5]]) assert.throws(()=>switchSQL(...args))
})
test('loan cannot change settlement semantics, custody guards or balance source under a view release',()=>{
  const loan=readExample('equipment-loan')
  for (const edit of [
    d=>{d.lifecycle.actions.receive.to.byOutcome.outstanding='CLOSED'},
    d=>{d.lifecycle.actions.issue.guard.role='owner'},
    d=>{d.entities.loan.collections.devices.write='append'},
    d=>{d.lifecycle.inputs.receipt.fields.amount.max=10000}
  ]) {
    const next=structuredClone(loan)
    edit(next)
    assert.throws(()=>review(loan,next),/blocked/)
  }
  const ok=compile(loan,[{version:'0.2.0',changes:{'/lifecycle/actions/receive/label':'确认本次归还'}}])
  assert.deepEqual(ok.versions[2].lifecycle.actions.receive.to,loan.lifecycle.actions.receive.to)
})

test('loan rollback is scoped and cannot retarget owner, purpose or settlement',()=>{
  const base = new URL('../../ruoyi-modules/ruoyi-erp/src/main/resources/models/loan.',import.meta.url)
  const get = key=>JSON.parse(readFileSync(new URL(base.href+key+'.json'),'utf8'))
  const plan = new URL('../../docs/agent/examples/loan.release-plan.json',import.meta.url)
  const {versions} = compile(get('application'),JSON.parse(readFileSync(plan,'utf8')))
  assert.deepEqual(versions,get('releases'))
  assert.equal(versions[1].lifecycle.actions.approve.requireNonBlank,undefined)
  assert.deepEqual(versions[2].lifecycle.actions.approve.requireNonBlank,['note'])
  for (const change of [
    d=>{d.entities.loan.fields.purpose.maxLength=80},
    d=>{d.lifecycle.actions.issue.guard.role='owner'},
    d=>{d.lifecycle.actions.receive.to.byOutcome.settled='PARTIAL'}
  ]) {
    const altered=structuredClone(versions[2])
    change(altered)
    assert.throws(()=>review(versions[2],altered),/blocked/)
  }
  assert.match(switchSQL(2,1,2,[1,2],'loan'),/document_type='loan' AND active_version=2 AND revision=2/)
  assert.throws(()=>switchSQL(2,1,2,[1,2],"loan' OR '1'='1"))
  assert.throws(()=>switchSQL(2,3,2,[1,2],'loan'))
})
