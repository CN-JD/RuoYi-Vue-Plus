import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import test from 'node:test';
import {assess,reconcile,review} from './m90-results.mjs';
import {json} from './m90-source.mjs';

const root=process.env.M90_ROOT;
assert(root,'Set M90_ROOT to a completed replay batch');
const lines=path=>readFileSync(join(root,path),'utf8').trim().split(/\r?\n/).map(s=>JSON.parse(s));
const batch=review(root,process.env.M90_SEAL);
const success=batch.runs.find(r=>r.status==='passed');
assert(success,'No completed replay');
const plan=lines('attempts.jsonl').find(p=>p.attempt===success.attempt);
const dir=join('runs',plan.attempt);
const run=json(join(root,dir,'run.json'));
const events=lines(join(dir,'events.jsonl'));
const files=json(join(root,'baseline.json')).repos['RuoYi-Vue-Plus'].files;
const card=json(join(root,'objects',files.find(f=>f.path==='script/e2e/m90-card.json').hash));

test('original evidence and clocks reconcile',()=>{
  assert.deepEqual(assess(plan,run,events,card),success);
  assert.equal(success.replayMs,success.previewMs+success.previewToTrialMs+success.trialToAcceptanceMs);
  assert.equal(batch.firstDeliveryMs,null);
});
test('dropping a failed attempt invalidates the ledger',()=>{
  const failure={...plan,attempt:'a'.repeat(32),status:'failed'};
  const ids=[plan.attempt,failure.attempt];
  reconcile([plan,failure],[run,failure],ids);
  assert.throws(()=>reconcile([plan,failure],[run],[plan.attempt]),/directory/);
  assert.throws(()=>reconcile([plan,failure],[run],ids),/ledger/);
});
test('changed history seal',()=>assert.throws(()=>review(root,'0'.repeat(64)),/history/));
for(const [name,mutate] of Object.entries({
  'missing rollback assertion':(r,e)=>e.splice(e.findIndex(a=>a.id==='R03'),1),
  'duplicate assertion':(r,e)=>{e[3]=e[2]},
  'another build':(r,e)=>{e[1].build='B'.repeat(64)},
  'another attempt':(r,e)=>{e[1].attempt='b'.repeat(32)},
  'unmeasured human effort as zero':r=>{r.humanMinutes=0},
  'fabricated first delivery':r=>{r.firstDeliveryMs=0},
  'inflated elapsed time':r=>{r.elapsedMs+=60000},
  'wrong actor':(r,e)=>{e[1].actor='writer'},
  'backwards clock':(r,e)=>{e[5].ms=0},
  'skipped test':r=>{r.stats.skipped=1},
  'incorrect rollback state':(r,e)=>{e.find(a=>a.id==='R07').observed.state='DONE'}
}))test('reject '+name,()=>{
  const copy=structuredClone({run,events});
  mutate(copy.run,copy.events);
  assert.throws(()=>assess(plan,copy.run,copy.events,card),assert.AssertionError);
});
