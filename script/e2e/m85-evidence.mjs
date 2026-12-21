import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {changes,review} from './m85-results.mjs';

const root=process.env.M85_ROOT??'../target';
const read=name=>readFileSync(join(root,'m84-20261221',name+'.log'),'utf8');
const standard=read('changes2'),repair=read('repair2');
test('冻结批次按样本复算，不将两道预演题计为同题复测',()=>{
  const report=review(root);
  assert.deepEqual(report,review(root));
  assert.deepEqual(report.pairs.map(x=>x.sample),['visitor','visitor','rehearsal-A','rehearsal-B','expense','expense']);
  assert.deepEqual(report.pairs.map(x=>x.delta.total),[9722,19414,24177,18385,21407,22091]);
  assert.equal(report.pairs[0].delta.includingStartup,-7863);
  assert.equal(report.humanEffort,null);
  assert.equal(report.payback,null);
});
test('复验扣除成功回退区间，保留阻断和恢复登记',()=>{
  const rows=changes(standard,repair);
  assert.deepEqual(rows.at(-1),{sample:'设备报修',publish:152,verify:3480,rollback:35,closed:5,events:22,held:0});
});
for(const [name,from,to] of [
  ['少一组常规变更','访客登记','未知'],
  ['回退用时缺失','rollbackMs','missing'],
  ['重复回退事件',"phase: 'guard'","phase: 'rollback'"],
  ['时间倒流',"phase: 'guard', ms: 8717","phase: 'guard', ms: 1"],
  ['存在未释放设备','held: 0','held: 1'],
  ['历史记录缺项','events: 22','events: 21']
])test('拒绝'+name,()=>assert.throws(()=>changes(standard.replace(from,to),repair.replace(from,to))));
