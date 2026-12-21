import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, rmSync, existsSync, copyFileSync, renameSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from './model.mjs'
import { answered, design, inspect, verifyApproval, approve } from './design.mjs'

const ui=process.env.PILOT_UI_ROOT ?? fileURLToPath(new URL('../../../../plus-ui/',import.meta.url))
const file=(dir,name)=>new URL('./'+dir+'/'+name+'.json',import.meta.url)
const read=(dir,name)=>parse(readFileSync(file(dir,name),'utf8'))
const sample=(dir='supply')=>[read(dir,'context'),read(dir,'proposal')]
const model=(dir,step)=>({...read(dir,step).output,routes:read(dir,'flow-result').output})
test('first real clarification missed essential choices; unanswered questions stop generation',()=>{
  assert.throws(()=>answered(read('requisition','context')),/incomplete clarification/)
  const [ctx]=sample()
  ctx.answers[1]=' '
  assert.throws(()=>answered(ctx),/unanswered/)
})
test('duplicate keys, executable attributes, missing inputs and untrusted targets are rejected',()=>{
  assert.throws(()=>parse('{"fields":1,"fields":2}'),/DUPLICATE/)
  for(const mutate of [
    p=>{p.script='invalid'}, p=>{p.fields[0]='status'},p=>{p.columns.pop()},
    p=>{p.workflow.push('approve')},p=>{p.routes.approve='UNKNOWN'},p=>{p.routes.approve='DRAFT'},
    p=>{p.approveLabel='<b>'}
  ]) {
    const [ctx,p]=sample()
    mutate(p)
    assert.throws(()=>design(ctx,p))
  }
})
test('real model output is not promoted when layout or exception semantics are wrong',()=>{
  const [ctx]=sample()
  const initial=inspect(ctx,model('supply','draft'),ui)
  assert.ok(initial.blockers.some(s=>s.includes('归档')))
  const revision=inspect(ctx,model('supply','revision'),ui)
  assert.ok(revision.blockers.some(s=>s.includes('自审')))
  assert.throws(()=>approve(revision,revision.hash,'test'),/blocked/)
})
test('new compatible wording only generates an M4 candidate, never a new deployed version',()=>{
  const [ctx,p]=sample()
  const plan=parse(readFileSync(new URL('../../../docs/agent/examples/requisition.release-plan.json',import.meta.url),'utf8'))
  const [major,minor,patch]=plan.at(-1).version.split('.').map(Number)
  ctx.candidateVersion=[major,minor,patch+1].join('.')
  p.approveLabel='核准并记录意见'
  const report=inspect(ctx,p,ui)
  assert.equal(report.view.actions.submit.fields.opinion.required,true)
  assert.throws(()=>inspect(ctx,{...p,opinion:'optional'},ui),/Cannot remove/)
  assert.deepEqual(report.candidate,{version:ctx.candidateVersion,changes:{'/lifecycle/actions/approve/label':p.approveLabel}})
  assert.throws(()=>approve(report,report.hash,'test'),/blocked/)
})

test('approval binds reviewed inputs and scope, including draft tests',()=>{
  const [ctx,p]=sample()
  const report=inspect(ctx,p,ui)
  assert.throws(()=>verifyApproval(report,read('supply','approval')),/stale review/)
  const record=approve(report,report.hash,'test')
  verifyApproval(report,record)
  assert.equal(report.id,2)
  assert.deepEqual(report.view.form.summary,['version','status','applicantName'])
  assert.equal(report.view.actions.approve.fields.opinion.required,true)
  assert.equal(report.view.actions.reject.fields.opinion.required,true)
  assert.equal(report.definition.lifecycle.actions.approve.guard.policy,'reviewOther')
  assert.throws(()=>verifyApproval(report,{...record,scope:'production'}))
  p.tests[0].scenario+='改动'
  assert.throws(()=>verifyApproval(inspect(ctx,p,ui),record),/stale review/)
})
test('loan model conflates approval and issue; even corrected cases cannot promote a simulated adapter',()=>{
  const [ctx,p]=sample('loan')
  for (const attempt of ['draft','revision']){
    const raw=design(ctx,model('loan',attempt))
    assert.ok(raw.blockers.some(s=>s.includes('测试预期')))
  }
  const report=inspect(ctx,p,ui)
  assert.deepEqual(report.definition.lifecycle.actions.receive.to.byOutcome,{outstanding:'PARTIAL',settled:'CLOSED'})
  assert.equal(report.blockers.length,1)
  assert.throws(()=>approve(report,report.hash,'test'),/blocked/)
})
test('offline CLI composes editable proposal and only stages approved artifacts in new directories',t=>{
  const tmp=mkdtempSync(join(tmpdir(),'m5-replay-'))
  t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  const cli=(...args)=>execFileSync(process.execPath,[fileURLToPath(new URL('./cli.mjs',import.meta.url)),...args],{stdio:'pipe'})
  const copy=name=>copyFileSync(file('supply',name),join(tmp,name+'.json'))
  for(const key of ['context','revision','flow-result'])copy(key)
  cli('compose',tmp,'revision')
  assert.deepEqual(parse(readFileSync(join(tmp,'proposal.json'),'utf8')),model('supply','revision'))
  const target=join(tmp,'release')
  assert.throws(()=>cli('stage',tmp,target))
  assert.equal(existsSync(target),false)
  copy('proposal')
  copy('approval')
  assert.throws(()=>cli('stage',tmp,target))
  renameSync(join(tmp,'approval.json'),join(tmp,'historical.json'))
  const {hash}=parse(cli('review',tmp).toString())
  cli('approve',tmp,hash,'test')
  cli('stage',tmp,target)
  const staged=name=>parse(readFileSync(join(target,name+'.json'),'utf8'))
  const approved=read('supply','approval')
  for(const [artifact,name] of [['definitions','definition'],['views','view']])
    assert.deepEqual(staged(artifact)[approved.id],read('supply/'+approved.hash,name))
  assert.throws(()=>cli('stage',tmp,target))
})
