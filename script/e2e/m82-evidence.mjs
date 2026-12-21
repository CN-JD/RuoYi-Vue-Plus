import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {analyze,expenseReport} from './m82-results.mjs';
import {summarize} from './m80-results.mjs';

const root=process.env.M82_EVIDENCE;
if(!root)throw Error('Set M82_EVIDENCE to a complete M8.2 batch');
const read=(slot,file)=>readFileSync(join(root,slot,file),'utf8').trim();
function fixture(slot){
  return {
    run:JSON.parse(read(slot,'run.json')),
    rows:read(slot,'measurement.jsonl').split(/\r?\n/).map(line=>JSON.parse(line))
  };
}
test('四轮可重复复算，自动数据保留真人缺测',()=>{
  const report=expenseReport(root);
  assert.deepEqual(report,expenseReport(root));
  assert.equal(report.runs.length,4);
  assert(report.runs.every(r=>r.humanMs===null));
  assert.throws(()=>summarize(root,true),/wrong batch/);
});
for(const [name,mutate] of [
  ['漏测空部门',rows=>rows.splice(rows.findIndex(r=>r.phase==='reject:请填写部门'),1)],
  ['错误的边界处理',rows=>rows.filter(r=>r.phase==='approved')[1].extra=true],
  ['混用新版和旧版',rows=>rows.filter(r=>r.phase==='approved')[4].version=1],
  ['遗漏审批配置',rows=>rows.find(r=>r.phase==='route-ready').manual.pop()],
  ['漏记手工字段动作',rows=>rows.find(r=>r.phase==='fields-ready').edits.pop()],
  ['错误的审计数量',rows=>rows.at(-1).audit='6'],
  ['非单调时间',rows=>rows.at(-1).ms=-1],
  ['混入其他构建',rows=>rows[1].build='other'],
  ['未记录失败重试',rows=>rows.splice(3,0,{phase:'failure'})]
]){
  test('拒绝'+name,()=>{
    const {rows,run}=fixture('1-direct');
    analyze(rows,run);
    mutate(rows);
    assert.throws(()=>analyze(rows,run));
  });
}
test('拒绝隐藏模型缺项，补配后仍保留原始差异',()=>{
  const {rows,run}=fixture('1-ai');
  analyze(rows,run);
  const start=rows.find(r=>r.phase==='field-start');
  const edits=rows.find(r=>r.phase==='fields-ready');
  start.proposed=[{label:'金额明细',type:'amountLines',required:true}];
  start.missing=[];
  edits.edits=[];
  assert.throws(()=>analyze(rows,run));
  start.missing=['费用日期','部门','项目名称','事由'];
  edits.edits=start.missing.flatMap(label=>['add:'+label,'up:'+label,'required:'+label]);
  assert.equal(analyze(rows,run).missing.length,4);
});
