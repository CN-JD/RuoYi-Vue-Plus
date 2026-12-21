import {checks} from './visitor-checks.mjs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

export const plan=[
  ['P01',1,'A','direct'],['P02',1,'A','ai'],
  ['P01',2,'B','ai'],['P02',2,'B','direct']
];
const cards={A:['访客登记','访客姓名','来访日期'],B:['外出登记','员工姓名','外出日期']};
const buckets=['think','operate','redo','assist','model','build','blocked','verify','special'];

export function blank([person,round,task,path]){
  return {kind:'m81-human-v1',person,round,task,path,attempt:randomUUID(),retryOf:null,
    build:null,skill:null,priorExposure:null,load:null,startedAt:null,status:'pending',reason:null,
    confirmed:null,T1:null,T2:null,errors:null,requestsForHelp:null,helperSeconds:null,
    intervals:[],checks:Object.entries(checks).map(([id,expected])=>({id,expected,result:null,evidence:null}))};
}

function prepare(root){
  mkdirSync(root);
  const data={forms:plan.map(blank),cards:{}};
  for(const [key,[title,name,date]] of Object.entries(cards)){
    const dir=join(root,key);
    mkdirSync(dir);
    const parts=[
      '# '+key+' · '+title+'\n\n请从空白创建“'+title+'”。员工要登记'+name+'、'+date+'和事由，审批后才算通过。请先确认需要补充的规则。',
      '# 澄清答复\n\n依次设置'+name+'（单行文本）、'+date+'（日期）、事由（多行文本）。前两项必填，事由选填。由 pilot_signer 审批，允许退回，退回须填意见。使用 pilot_writer 试跑，核对实际办理人后发布。',
      '# 改稿\n\n请只把事由改为必填，保留已有字段与审批规则，发布第二版。等主持人确认第二版在途单已提交，再切回第一版。'
    ];
    data.cards[key]=parts.map(text=>text.slice(2));
    parts.forEach((text,i)=>writeFileSync(join(dir,(i+1)+'.md'),text+'\n'));
  }
  for(const entry of data.forms){
    writeFileSync(join(root,entry.person+'-'+entry.round+'.json'),JSON.stringify(entry,null,2)+'\n');
  }
  const template=readFileSync(new URL('./m81-timer.html',import.meta.url),'utf8');
  writeFileSync(join(root,'timer.html'),template.replace('__M81_DATA__',JSON.stringify(data)));
}

const number=n=>Number.isFinite(n)&&n>=0;
export function score(row){
  assert.equal(row.kind,'m81-human-v1','仅接受真人记录');
  assert(plan.some(([p,r,t,path])=>p===row.person&&r===row.round&&t===row.task&&path===row.path),'分组错误');
  assert.match(row.attempt,/^[a-f0-9-]{36}$/);
  assert.equal(row.status,'passed','未完成');
  assert(Number.isFinite(Date.parse(row.startedAt))&&/Z$/.test(row.startedAt),'缺少 UTC 开始时间');
  assert.equal(row.retryOf,null,'重试需逐次计入，转人工复核');
  assert.equal(row.priorExposure,false,'已接触同题，重新配对');
  assert(['new','regular','expert'].includes(row.skill)&&row.load?.trim(),'缺少熟练度或运行环境');
  assert.match(row.build,/^[a-f0-9]{64}$/i);
  for(const n of [row.errors,row.requestsForHelp]) assert(Number.isInteger(n)&&n>=0,'缺少错误或求助次数');
  assert(number(row.helperSeconds),'缺少协助人秒');
  assert(number(row.confirmed)&&number(row.T1)&&number(row.T2)&&row.confirmed<=row.T1&&row.T1<row.T2,'时间点无效');
  const counts=Object.fromEntries(buckets.map(k=>[k,0]));
  let previous=0,previewExtra=0;
  for(const {from,to,category} of row.intervals){
    assert(from===previous&&number(to)&&to>from&&buckets.includes(category),'区间必须连续且无重叠');
    counts[category]+=to-from;
    if(category==='special') previewExtra+=Math.max(0,Math.min(to,row.T1)-from);
    previous=to;
  }
  assert.equal(previous,row.T2,'未覆盖完整时间线');
  assert(counts.operate>0&&counts.verify>0,'缺少操作或验收');
  if(row.path==='direct') assert.equal(counts.model+counts.special,0,'直接配置混入模型步骤');
  else assert(counts.model>0,'缺少模型等待');
  assert.deepEqual(row.checks.map(c=>[c.id,c.expected]),Object.entries(checks),'验收卡不一致');
  assert(row.checks.every(c=>c.result==='pass'&&c.evidence?.trim()),'缺少逐项验收证据');
  return {person:row.person,task:row.task,path:row.path,round:row.round,elapsed:row.T2,
    common:row.T2-counts.special,preview:row.T1-previewExtra,afterPreview:row.T2-row.T1-counts.special+previewExtra,
    personSeconds:counts.think+counts.operate+counts.redo+counts.assist+row.helperSeconds,
    helperSeconds:row.helperSeconds,errors:row.errors,requestsForHelp:row.requestsForHelp,counts};
}

export function summarizeHuman(rows){
  assert.equal(rows.length,4,'需四个独立尝试，含中断或重试时逐次复核');
  const runs=rows.map(score);
  assert.equal(new Set(rows.map(x=>x.build)).size,1,'构建不一致');
  assert.equal(new Set(rows.map(x=>x.attempt)).size,4,'重复尝试');
  assert.equal(new Set(rows.map(x=>x.person+x.round)).size,4,'分组缺失');
  const paired=['P01','P02'].map(person=>{
    const [one,two]=[1,2].map(round=>rows.find(x=>x.person===person&&x.round===round));
    assert(Date.parse(one.startedAt)+one.T2*1000<=Date.parse(two.startedAt),'同一人执行顺序错误或时间重叠');
    const select=path=>runs.find(x=>x.person===person&&x.path===path);
    const ai=select('ai'),direct=select('direct');
    return {person,secondsDelta:ai.common-direct.common,personSecondsDelta:ai.personSeconds-direct.personSeconds};
  });
  const byTask=['A','B'].map(task=>{
    const select=path=>runs.find(x=>x.task===task&&x.path===path);
    const ai=select('ai'),direct=select('direct');
    return {task,secondsDelta:ai.common-direct.common,personSecondsDelta:ai.personSeconds-direct.personSeconds};
  });
  return {runs,paired,byTask};
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const [, ,mode,root]=process.argv;
  if(mode==='prepare') prepare(root);
  else if(mode==='report'){
    const rows=readdirSync(root).filter(x=>x.endsWith('.json')).map(x=>JSON.parse(readFileSync(join(root,x),'utf8').replace(/^\uFEFF/,'')));
    console.log(JSON.stringify(summarizeHuman(rows),null,2));
  }else throw Error('prepare <new directory> | report <directory>');
}
