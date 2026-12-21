import assert from 'node:assert/strict'
import Ajv from 'ajv'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {project,readExample,verifyRequisition} from '../view.mjs'
import {checkStorage} from '../storage.mjs'
import {review,build,compile} from '../release.mjs'
import {askSchema,draftPrompt,scenarios,routePrompt} from './prompt.mjs'

export const format = value=>JSON.stringify(value,null,2)+'\n'
export const digest = value=>createHash('sha256').update(format(value)).digest('hex')
const ajv=new Ajv({strict:true,ownProperties:true})
export function validate(schema,value){
  if(!ajv.validate(schema,value))throw Error(ajv.errorsText())
}
export function clarification(name,requirement,output) {
  assert.ok(Object.hasOwn(scenarios,name))
  validate(askSchema,output)
  assert.ok(requirement.trim() && output.questions.length && output.questions.length<=8)
  return {name,requirement,...output}
}
export function answered(context) {
  const {name,requirement,questions,risks,answers}=context
  clarification(name,requirement,{questions,risks})
  const focus = name==='requisition' ? [/摘要/,/按钮/,/意见/] : [/借出/,/归还/,/并发/]
  assert.ok(focus.every(topic=>questions.some(q=>topic.test(q))), 'incomplete clarification')
  assert.ok(Array.isArray(answers)&&answers.length===questions.length&&answers.every(a=>typeof a==='string'&&a.trim()),'unanswered')
  return context
}
export function design(context,proposal) {
  return designFrom(context,proposal)
}
function designFrom(context,proposal,source) {
  const {name,requirement,answers}=answered(context)
  const {routes,...formProposal}=proposal
  validate(draftPrompt(name,requirement,answers).schema,formProposal)
  validate(routePrompt(context).schema,routes)
  const base=source ?? readExample(name), definition=structuredClone(base)
  const form=definition.views.form, table=Object.values(form.tables)[0]
  const {actions,inputs}=definition.lifecycle
  for(const [key,target] of Object.entries(routes)) actions[key].to=target
  function order(actual,keys){
    assert.deepEqual([...actual].sort(),[...keys].sort(),'missing or repeated keys')
    return [...actual]
  }
  form.fields=order(proposal.fields,form.fields)
  form.summary=order(proposal.summary,form.summary)
  table.columns=order(proposal.columns,table.columns)
  const workflow=order(proposal.workflow,Object.keys(actions))
  assert.match(proposal.approveLabel,/^[\p{L}\p{N}]{1,24}$/u)
  actions.approve.label=proposal.approveLabel
  if(proposal.opinion==='required'){
    assert.ok(inputs[actions.approve.input].fields.opinion,'unbound opinion field')
    actions.approve.requireNonBlank=['opinion']
  } else if(actions.approve.requireNonBlank?.includes('opinion')) {
    throw Error('Cannot remove a reviewed opinion requirement')
  }
  const version=context.candidateVersion ?? '0.2.0'
  assert.match(version,/^\d+\.\d+\.\d+$/)
  definition.application.definitionVersion=version
  const file=part=>readFileSync(new URL('../../../docs/agent/examples/'+name+'.'+part+'.json',import.meta.url),'utf8')
  const errors=checkStorage(format(definition),file('contract'),file('storage'))
  assert.deepEqual(errors,[])
  const view=project(definition)
  if(name==='requisition') verifyRequisition(view,definition.lifecycle)
  const flow=workflow.map(key=>{
    const a=actions[key]
    return {key,label:a.label,from:a.from??[],to:a.to,guard:a.guard??null,input:inputs[a.input],required:a.requireNonBlank??[]}
  })
  assert.ok(proposal.tests.length>=2 && proposal.tests.some(t=>t.action==='approve'),'test coverage')
  const blockers=[]
  const tests=proposal.tests.map(t=>{
    assert.ok(t.scenario.trim()&&t.expected.trim())
    const action=actions[t.action]
    const denied=/空白|自审|越权|超还|旧版本/.test(t.scenario)
    const target=denied?'$same':action.to
    const states=t.expected.match(/\b[A-Z][A-Z_]+\b/g)??[]
    if (states.some(s=>!Object.hasOwn(definition.lifecycle.states,s)) ||
        denied && (!/不变|不新增/.test(t.expected)||states.length) ||
        !denied && typeof target==='string' && target!=='$same' && states.some(s=>s!==target))
      blockers.push('测试预期与动作不符：'+t.scenario)
    return {...t,sourceStates:action.from??[],target}
  })
  if(name==='requisition' && !['空白','自审'].every(k=>proposal.tests.some(t=>t.action==='approve'&&t.scenario.includes(k))))
    blockers.push('补充批准意见空白和自审的拒绝用例')
  if(name==='requisition' && !proposal.tests.some(t=>t.action==='approve'&&t.expected.includes('APPROVED')))
    blockers.push('缺少批准成功用例')
  let changes=[]
  try{ changes=review(base,definition) }catch(e){blockers.push(e.message)}
  if(name==='equipment-loan') blockers.push('历史实验定义 example.equipmentLoan 未绑定运行时。正式 erp.loan 的存储、权限与动作须独立评审。')
  return {context,proposal,definition,view,flow,tests,changes,blockers}
}

// Exact match is required before an existing, reviewed production adapter can be reused.
export function inspect(context,proposal,ui){
  const archive=context.name==='requisition'?build(ui):null
  // Explicit next-version proposals inherit constraints outside the designer's scope.
  const report=archive && context.candidateVersion
    ? designFrom(context,proposal,Object.values(archive.versions).at(-1))
    : design(context,proposal)
  if(archive){
    const {versions,views,lock}=archive
    const id=Object.keys(versions).find(k=>digest(versions[k])===digest(report.definition))
    if(!id||digest(views[id])!==digest(report.view)) {
      report.blockers.push('未匹配已审归档，需先在 M4 追加并审查新版本')
      const latest=Object.values(versions).at(-1)
      try {
        const delta=review(latest,report.definition)
        const changes=Object.fromEntries(delta.filter(d=>d.path!=='/application/definitionVersion').map(d=>[d.path,d.after]))
        const candidate={version:report.definition.application.definitionVersion,changes}
        const replay=compile(latest,[candidate])
        assert.deepEqual(replay.versions[2],report.definition)
        report.candidate=candidate
      } catch(e) {
        report.blockers.push('不能追加为兼容版本：'+e.message)
      }
    }
    else {
      report.id=Number(id)
      report.release=digest(lock)
    }
  }
  return {...report,hash:digest(report)}
}

export function approve(report,hash,reviewer){
  assert.ok(!report.blockers.length && report.release,'blocked')
  assert.equal(hash,report.hash,'stale review')
  assert.ok(reviewer?.trim(),'reviewer required')
  return {hash,reviewer,scope:'isolated-rehearsal',release:report.release,id:report.id,at:new Date().toISOString()}
}
export function verifyApproval(report,approval){
  const expected=approve(report,approval.hash,approval.reviewer)
  assert.equal(expected.release,approval.release)
  assert.equal(expected.scope,approval.scope)
  assert.equal(expected.id,approval.id)
}
