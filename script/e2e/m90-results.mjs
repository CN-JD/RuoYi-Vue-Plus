import assert from 'node:assert/strict';
import {existsSync,readFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {digest,json,loadBaseline} from './m90-source.mjs';

const lines=path=>readFileSync(path,'utf8').replace(/^\uFEFF/,'').trim().split(/\r?\n/).map(line=>JSON.parse(line));
const stamp=path=>digest(readFileSync(path)).toUpperCase();
const positive=x=>Number.isSafeInteger(x)&&x>0;

export function reconcile(plans,receipts,dirs){
  assert(plans.length>0);
  const ids=plans.map(p=>p.attempt);
  assert(ids.every(id=>/^[a-f0-9]{32}$/.test(id)));
  assert.equal(new Set(ids).size,ids.length,'duplicate attempt');
  assert.deepEqual([...ids].sort(),dirs.sort(),'missing or unregistered attempt directory');
  assert.deepEqual(receipts.map(r=>r.attempt).sort(),[...ids].sort(),'incomplete attempt ledger');
}

export function assess(plan,run,events,card){
  assert.equal(run.attempt,plan.attempt);
  assert.equal(run.baseline,plan.baseline);
  assert.equal(plan.sample,card.sample);
  assert.equal(run.humanMinutes,null,'unmeasured effort must remain null');
  const begin=Date.parse(plan.started),end=Date.parse(run.finished);
  assert(end>=begin&&positive(run.elapsedMs),'invalid attempt clock');
  assert(Math.abs(end-begin-run.elapsedMs)<1000,'elapsed time disagrees with wall clock');
  assert.equal(run.firstDeliveryMs??null,null,'unknown historical effort');
  assert(['failed','passed'].includes(run.status),'unfinished attempt');
  const passed=run.status==='passed';
  if(passed){
    assert.equal(run.stage,'complete');
    const {expected,unexpected,skipped,flaky}=run.stats;
    assert.deepEqual([expected,unexpected,skipped,flaky],[1,0,0,0],'incomplete Playwright run');
    const segments=[run.restoreMs,run.buildMs,run.browserMs];
    assert(segments.every(positive)&&segments.reduce((s,x)=>s+x,0)<=run.elapsedMs);
    assert.equal(events.length,card.checks.length,'missing or extra assertions');
  }else assert(['restore','build','browser','source-check'].includes(run.stage));
  let previous=-1,previousAt=begin;
  for(const [i,e] of events.entries()){
    assert.equal(e.attempt,plan.attempt,'mixed attempts');
    assert.equal(e.build,run.build,'mixed builds');
    assert.equal(e.sample,card.sample);
    assert.equal(e.operator,'automation');
    assert.equal(e.result,'pass');
    assert.deepEqual([e.id,e.actor,e.expected],card.checks[i],'check order, actor or expectation changed');
    assert(Number.isSafeInteger(e.ms)&&e.ms>=0&&e.ms>=previous&&e.ms<=run.elapsedMs,'invalid clock');
    assert(Date.parse(e.at)>=begin&&Date.parse(e.at)<=end,'event outside attempt');
    const at=Date.parse(e.at);
    assert(at>=previousAt,'events out of order');
    if(previous>=0)assert(Math.abs(at-previousAt-(e.ms-previous))<1000,'event clocks disagree');
    previousAt=at;
    previous=e.ms;
  }
  const summary={attempt:run.attempt,status:run.status,stage:run.stage,elapsedMs:run.elapsedMs,
    humanMinutes:null,recorded:events.length,build:run.build??null};
  if(!passed)return summary;
  const byId=Object.fromEntries(events.map(e=>[e.id,e]));
  assert.deepEqual(byId.T1.observed,{requests:0,reviewer:'pilot_signer'});
  assert.equal(byId.R02.observed.requests,2);
  assert.equal(byId.R04.observed.approved,1);
  assert(['A','B'].includes(byId.R04.observed.winner));
  assert.equal(byId.R07.observed.state,'VERIFY\t5');
  assert.deepEqual(byId.T2.observed.actions,['open','claim','finish','rework','finish','accept']);
  const preview=byId.preview.ms-byId.T0.ms,trial=byId.T1.ms-byId.preview.ms,acceptance=byId.T2.ms-byId.T1.ms;
  const total=byId.T2.ms-byId.T0.ms;
  assert(preview>0&&trial>0&&acceptance>0&&total<=run.browserMs);
  return {...summary,restoreMs:run.restoreMs,buildMs:run.buildMs,browserMs:run.browserMs,
    previewMs:preview,previewToTrialMs:trial,trialToAcceptanceMs:acceptance,replayMs:total,
    winner:byId.R04.observed.winner};
}

export function review(root,expectedSeal){
  const baseline=readFileSync(join(root,'baseline.sha256'),'utf8').trim();
  const manifest=loadBaseline(root,baseline);
  const files=manifest.repos['RuoYi-Vue-Plus'].files;
  const fileHash=p=>files.find(f=>f.path===p).hash;
  const cardHash=fileHash('script/e2e/m90-card.json');
  for(const repo of Object.values(manifest.repos))for(const f of repo.files){
    assert.match(f.hash,/^[0-9a-f]{64}$/);
    if(!f.external)assert.equal(digest(readFileSync(join(root,'objects',f.hash))),f.hash,'missing or corrupt snapshot');
  }
  const card=json(join(root,'objects',cardHash));
  assert.equal(manifest.card,fileHash('docs/agent/m9-cases.md'));
  assert.equal(manifest.tasks.length,21);
  const plans=lines(join(root,'attempts.jsonl')),receipts=lines(join(root,'completions.jsonl'));
  reconcile(plans,receipts,readdirSync(join(root,'runs')));
  const seal=digest(JSON.stringify({baseline,plans,receipts}));
  if(expectedSeal)assert.equal(seal,expectedSeal,'attempt history changed');
  const counts=Object.fromEntries(Object.entries(manifest.repos).map(([name,r])=>[name,{
    head:r.head,files:r.files.length,external:r.files.filter(f=>f.external).length,removed:r.removed.length}]));
  const runs=plans.map(plan=>{
    assert.equal(plan.baseline,baseline);
    const file=name=>join(root,'runs',plan.attempt,name);
    const receipt=receipts.find(r=>r.attempt===plan.attempt);
    assert.equal(receipt.receipt,stamp(file('run.json')));
    const run=json(file('run.json'));
    assert.equal(receipt.status,run.status);
    if(run.status==='passed'||run.build){
      assert.equal(stamp(file('build.json')),run.build);
      const env=json(file('build.json'));
      assert.equal(env.baseline,baseline);
      assert.equal(env.seed,fileHash('script/e2e/roles.sql').toUpperCase());
      assert.deepEqual([env.nodes,env.model,env.browser],[2,false,'msedge']);
      if(run.status==='passed'){
        assert.match(env.jar,/^[A-F0-9]{64}$/);
        for(const key of ['jdk','node','edge','mysql','redis'])assert.match(env[key],/\d+\.\d+/);
        assert.equal(env.jar,run.fixture);
        assert.deepEqual(json(file('restore.json')),{baseline,counts});
        assert.deepEqual(json(file('verify.json')),{baseline,counts});
      }
    }
    const raw=file('events.jsonl');
    if(existsSync(raw)||run.events)assert.equal(stamp(raw),run.events);
    return assess(plan,run,existsSync(raw)?lines(raw):[],card);
  });
  return {baseline,seal,counts,taskIds:manifest.tasks.map(t=>t.split('|')[1].trim()),sample:card.sample,
    humanMinutes:null,firstDeliveryMs:null,attemptMs:runs.reduce((s,r)=>s+r.elapsedMs,0),
    failures:runs.filter(r=>r.status==='failed').length,runs};
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const result=review(process.argv[2],process.argv[3]);
  console.log(JSON.stringify(result,null,2));
  if(!result.runs.some(r=>r.status==='passed'))process.exitCode=1;
}
