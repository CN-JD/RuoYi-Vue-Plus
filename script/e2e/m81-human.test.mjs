import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blank,plan,score,summarizeHuman} from './m81-human.mjs';

// Synthetic data stays in memory and never enters a real operator folder.
function fixture(){
  return plan.map(slot=>{
    const row=blank(slot);
    Object.assign(row,{build:'a'.repeat(64),skill:'new',priorExposure:false,load:'fixture',status:'passed',
      startedAt:'2026-01-0'+row.round+'T00:00:00Z',confirmed:1,T1:4,T2:10,errors:0,requestsForHelp:1,helperSeconds:2});
    const types=['think','operate',row.path==='ai'?'model':'operate',row.path==='ai'?'special':'operate','redo','assist','verify'];
    row.intervals=types.map((category,i)=>({category,from:i,to:i===6?10:i+1}));
    row.checks.forEach(c=>Object.assign(c,{result:'pass',evidence:'test'}));
    return row;
  });
}
test('拒绝空白表和自动预演',()=>{
  assert.throws(()=>summarizeHuman(plan.map(blank)),/未完成/);
  assert.throws(()=>score({operator:'automation',sample:'visitor'}),/仅接受真人/);
});
test('同人配对，等待计入总历时，返工不重复加计',()=>{
  const result=summarizeHuman(fixture().reverse());
  assert.equal(result.runs.length,4);
  assert.deepEqual(result.paired.map(r=>[r.secondsDelta,r.personSecondsDelta]),[[-1,-2],[-1,-2]]);
  assert.deepEqual(result.byTask.map(r=>[r.secondsDelta,r.personSecondsDelta]),[[-1,-2],[-1,-2]]);
  for(const r of result.runs) assert.equal(r.preview+r.afterPreview,r.common);
});
for(const [title,mutate] of [
  ['缺席',r=>r.pop()],['任务错配',r=>r[0].task='B'],['路径错配',r=>r[2].path='direct'],
  ['时间重叠',r=>r[0].intervals[1].from=0],['时间遗漏',r=>r[0].intervals.pop()],
  ['错误顺序',r=>r[2].startedAt=r[0].startedAt],['构建混用',r=>r[0].build='b'.repeat(64)],
  ['复用尝试',r=>r[0].attempt=r[1].attempt],['漏验收',r=>r[1].checks.pop()],
  ['无证据',r=>r[1].checks[0].evidence=null],['篡改期望',r=>r[1].checks[0].expected='changed'],
  ['遗失失败重试',r=>r[1].retryOf='earlier'],['提前见题',r=>r[1].priorExposure=true],
  ['未测协助',r=>r[0].helperSeconds=null],['模型等待漏记',r=>r[1].intervals[2].category='operate']
]) test('拒绝'+title,()=>{const rows=fixture();mutate(rows);assert.throws(()=>summarizeHuman(rows))});
