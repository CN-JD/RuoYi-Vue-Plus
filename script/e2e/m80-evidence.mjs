import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {measure,summarize} from './m80-results.mjs';

const root=process.env.M80_EVIDENCE;
if(!root) throw Error('Set M80_EVIDENCE to the completed batch directory');
const read=name=>readFileSync(join(root,'1-direct',name),'utf8').trim();
const run=JSON.parse(read('run.json'));
const original=read('events.jsonl').split(/\r?\n/).map(line=>JSON.parse(line));

test('原始批次四轮均通过且可重复复算',()=>{
  const result=summarize(root);
  assert.equal(result.runs.length,4);
  assert.equal(Object.keys(result.checks).length,28);
  assert.deepEqual(result,summarize(root));
});
test('漏掉完整的旧确认检查',()=>{
  assert.throws(()=>measure(original.filter(e=>e.action!=='stale1'),run),/missing event/);
});
test('缺少 T1 时间点',()=>{
  assert.throws(()=>measure(original.filter(e=>e.action!=='T1'),run),/missing event/);
});
test('编号相同但篡改期望',()=>{
  const changed=structuredClone(original);
  changed.find(e=>e.action==='publish').expected='允许发布';
  assert.throws(()=>measure(changed,run),/expectation/);
});
test('不允许用另一个检查凑齐总数',()=>{
  const changed=structuredClone(original);
  changed.find(e=>e.action==='publish').action='draft';
  assert.throws(()=>measure(changed,run),/unexpected/);
});
test('失败后拼入一次成功重跑仍不产生完整结论',()=>{
  const failed={...original[3],result:'fail',expected:'timeout'};
  assert.throws(()=>measure([...original.slice(0,3),failed,...original],run),/unexpected/);
});
test('不接受时间倒退、缺少毫秒值、混入其他构建或轮次',()=>{
  for(const bad of [{ms:-1},{ms:undefined},{build:'other'},{round:2}]){
    const changed=structuredClone(original);
    Object.assign(changed[3],bad);
    assert.throws(()=>measure(changed,run));
  }
});
