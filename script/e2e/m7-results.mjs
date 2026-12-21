import assert from 'node:assert/strict';
import {existsSync,readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=process.argv[2] ?? fileURLToPath(new URL('../../../target/',import.meta.url));
const folder=n=>join(root,'m7'+n+'-20261221');
const read=(dir,name)=>readFileSync(join(dir,name),'utf8').trim();
function report(dir,count=1){
  const {stats,errors}=JSON.parse(read(dir,'playwright.json'));
  assert.equal(errors.length,0,dir);
  assert.deepEqual([stats.expected,stats.skipped,stats.flaky,stats.unexpected],[count,0,0,0],dir);
}
function load(n,id){
  const matches=readdirSync(folder(n)).filter(x=>x.replace(/^(visitor|purchase|changes)-/,'').startsWith(id));
  assert.equal(matches.length,1,id);
  const dir=join(folder(n),matches[0]);
  report(dir);
  return {dir,rows:read(dir,'measurement.jsonl').split(/\r?\n/).map(line=>JSON.parse(line))};
}
function run(n,id,ai){
  const {dir,rows}=load(n,id);
  const [start,preview,end]=['T0','T1','T2'].map(phase=>{
    const matches=rows.filter(x=>x.phase===phase);
    assert.equal(matches.length,1,id);
    return matches[0].ms;
  });
  assert(start<preview && preview<end,id);
  assert.equal(existsSync(join(dir,'model.log')),ai,id);
  if(n>=2) assert(rows.every(row=>row.ai===ai),id);
  const calls=[];
  if(ai){
    const logs=read(dir,'model.log').split(/\r?\n/);
    assert.equal(logs.pop(),'Model stopped');
    const records=logs.map(line=>JSON.parse(line));
    assert.deepEqual(records.map(r=>r.operation),n===1?['create','revise']:['create']);
    for(const r of records){assert(Number.isInteger(r.ms)&&r.ms>0);calls.push(r.ms)}
  }
  return {id,previewMs:preview-start,acceptanceMs:end-preview,totalMs:end-start,callsMs:calls};
}
// Locked cohorts from M7.0–3. Supplementary reruns have different assertions.
const pairs=[
  ['访客登记',0,1,'4cbf9eba','6e000f14'],['访客登记',0,1,'0ab1400d','daffb143'],
  ['费用报销',2,2,'19dd940f','d735f4c1'],['费用报销',2,2,'1cec59c3','75c2ad45'],
  ['采购申请',3,3,'1c7bc6d7','a214ab2d'],['采购申请',3,3,'bb2cea3a','8e5ae46c']
].map(([title,m,n,a,b])=>{
  const manual=run(m,a,false),ai=run(n,b,true);
  return {title,manual,ai,previewDeltaMs:ai.previewMs-manual.previewMs,totalDeltaMs:ai.totalMs-manual.totalMs};
});
const changes=['081a6439','8ffaec8d'].map(id=>{
  const {rows}=load(4,id);
  assert.deepEqual(rows.map(r=>[r.title,r.approved]),[['访客登记',4],['费用报销',5],['采购申请',4]]);
  return {id,rows};
});
report(folder(4),30);
console.log(JSON.stringify({pairs,changes},null,2));
