import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {ask,askSchema,draftPrompt,scenarios,routePrompt} from './prompt.mjs'
import {infer,parse} from './model.mjs'
import {answered,clarification,format,inspect,approve,verifyApproval} from './design.mjs'

const [mode,dir,arg,extra]=process.argv.slice(2)
const path=name=>join(dir,name+'.json')
const read=name=>parse(readFileSync(path(name),'utf8'))
const write=(name,value)=>writeFileSync(path(name),format(value),{flag:'wx'})
const ui=process.env.PILOT_UI_ROOT ?? fileURLToPath(new URL('../../../../plus-ui/',import.meta.url))
const reviewed=()=>inspect(read('context'),read('proposal'),ui)
if(mode==='ask'){
  assert.ok(Object.hasOwn(scenarios,arg))
  const requirement=extra?readFileSync(extra,'utf8').trim():scenarios[arg]
  const result=await infer(ask(arg,requirement),askSchema)
  const context=clarification(arg,requirement,result.output)
  mkdirSync(dir)
  write('ask',result)
  write('context',{...context,answers:context.questions.map(()=> '')})
  console.log(format(context))
}else if(mode==='draft'){
  const ctx=answered(read('context'))
  const {prompt,schema}=draftPrompt(ctx.name,ctx.requirement,ctx.answers)
  const result=await infer(prompt,schema)
  write('draft',result)
  console.log(format(result.output))
}else if(mode==='flow'){
  const ctx=answered(read('context'))
  const {schema,prompt}=routePrompt(ctx)
  const result=await infer(prompt,schema)
  write('flow-result',result)
  console.log(format(result.output))
}else if(mode==='revise'){
  const ctx=answered(read('context'))
  const previous=read('draft').output
  const feedback=readFileSync(arg,'utf8').trim()
  const {schema}=draftPrompt(ctx.name,ctx.requirement,ctx.answers)
  const result=await infer('按评审意见修改以下JSON草稿，保留键名和未提及的内容，完整输出。'+
    JSON.stringify(previous)+'。必须逐条落实：'+feedback,schema)
  write('revision',{previous,feedback,...result})
  console.log(format(result.output))
}else if(mode==='compose'){
  assert.ok(['draft','revision'].includes(arg),'select draft or revision')
  const proposal={...read(arg).output,routes:read('flow-result').output}
  write('proposal',proposal)
  console.log('Edit proposal.json, then review')
}else if(mode==='review'){
  const report=reviewed()
  const folder=join(dir,report.hash)
  mkdirSync(folder,{recursive:true})
  for(const key of ['definition','view','flow','tests','changes','blockers','context','proposal'])
    writeFileSync(join(folder,key+'.json'),format(report[key]))
  if(report.candidate) writeFileSync(join(folder,'candidate.json'),format(report.candidate))
  console.log(format({hash:report.hash,release:report.release,changes:report.changes,blockers:report.blockers,tests:report.tests}))
  if(report.blockers.length) process.exitCode=2
}else if(mode==='approve'){
  write('approval',approve(reviewed(),arg,extra))
}else if(mode==='stage'){
  const current=reviewed()
  verifyApproval(current,read('approval'))
  const tool=fileURLToPath(new URL('../release.mjs',import.meta.url))
  execFileSync(process.execPath,[tool,'--stage',ui,current.release,resolve(arg)],{stdio:'inherit'})
  const archive=parse(readFileSync(join(arg,'definitions.json'),'utf8'))
  assert.deepEqual(archive[current.id],current.definition)
  assert.deepEqual(parse(readFileSync(join(arg,'views.json'),'utf8'))[current.id],parse(format(current.view)))
  console.log('Staged',current.hash)
}else throw Error('ask | draft | flow | revise | compose | review | approve | stage')
