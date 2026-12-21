import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {batch} from './m80-results.mjs';

const required=[['费用日期','date'],['部门','text'],['项目名称','text'],['事由','textarea'],['金额明细','amountLines']];
const rejections=['未声明','仅接受','明细数组','金额格式','请填写费用日期','请填写部门','请填写项目名称','请填写事由'];
const decisions=[
  ['999.99',false,1],['1000.00',false,1],['1000.01',true,1],
  ['1000.01',true,1],['1000.01',false,2],['1000.01',true,1]
];

export function analyze(rows,run){
  assert.equal(run.variant,'M82');
  const ai=run.slot.endsWith('-ai');
  const phases=['T0',...(ai?['generation-start','generation-end']:[]),'field-start','fields-ready',
    'route-start','route-ready','trial-skip','trial-review','T1','published-v1',
    ...rejections.map(msg=>'reject:'+msg),'returned','published-v2','resubmitted','rollback',
    ...decisions.map(()=>'approved'),'T2'];
  assert.deepEqual(rows.map(row=>row.phase),phases,'missing or altered acceptance events');
  let last=-1;
  for(const row of rows){
    assert.equal(row.sample,'M82');
    assert.equal(row.operator,'automation');
    assert.equal(row.build,run.build);
    assert.equal(row.attempt,run.attempt);
    assert.equal(row.round+'-'+(row.ai?'ai':'direct'),run.slot);
    assert.equal(row.ai,ai);
    assert(Number.isFinite(Date.parse(row.at))&&Number.isSafeInteger(row.ms)&&row.ms>=last,'invalid clock');
    last=row.ms;
  }
  const event=phase=>rows.find(row=>row.phase===phase);
  const diff=(a,b)=>event(b).ms-event(a).ms;
  assert(diff('T0','T1')>0&&diff('T1','T2')>0);
  if(ai)assert.equal(event('generation-end').status,200);
  const {proposed,missing}=event('field-start');
  const {edits}=event('fields-ready');
  if(!ai)assert.deepEqual(proposed,[]);
  assert.deepEqual(missing,required.filter(([name])=>!proposed.some(f=>f.label===name)).map(f=>f[0]));
  const draft=structuredClone(proposed);
  for(const edit of edits){
    const [op,label]=edit.split(':');
    const type=required.find(([name])=>name===label)?.[1];
    const index=draft.findIndex(f=>f.label===label&&f.type===type);
    if(op==='remove')assert.equal(draft.pop().label,label);
    else if(op==='add'){assert(type);draft.push({label,type,required:type==='amountLines'})}
    else if(op==='required'){assert(index>=0&&!draft[index].required);draft[index].required=true}
    else if(op==='up'){assert(index>0);draft.splice(index-1,0,...draft.splice(index,1))}
    else assert.fail('unknown manual edit');
  }
  assert.deepEqual(draft,required.map(([label,type])=>({label,type,required:true})),'incomplete correction log');
  assert.deepEqual(event('route-ready').manual,['部门初审','财务复核','pilot_cosigner','>1000']);
  assert.equal(event('route-ready').firstReviewer,ai?'人工澄清':'人工选人');
  assert.deepEqual(rows.filter(r=>r.phase==='approved').map(r=>[r.sum,r.extra,r.version]),decisions);
  assert.equal(event('T2').audit,'1\t15\t3\n2\t2\t0');
  return {slot:run.slot,previewMs:diff('T0','T1'),acceptanceMs:diff('T1','T2'),totalMs:diff('T0','T2'),
    generationMs:ai?diff('generation-start','generation-end'):null,fieldsMs:diff('field-start','fields-ready'),
    routeMs:diff('route-start','route-ready'),proposed,missing:ai?missing:null,edits,humanMs:null};
}

export function expenseReport(root){
  return {mode:'M82-automation',humanParticipants:0,required,rejections,decisions,...batch(root,['create'],analyze)};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  console.log(JSON.stringify(expenseReport(process.argv[2]),null,2));
}
