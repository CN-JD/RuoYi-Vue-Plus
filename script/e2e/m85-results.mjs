import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {summarize} from './m80-results.mjs';
import {expenseReport} from './m82-results.mjs';

// Recompute each frozen batch independently. Durations are milliseconds, never person-hours.
function compare(dir,n){
  const root=join(dir,'batch1');
  const report=n===82?expenseReport(root):summarize(root,n===81);
  assert.deepEqual(report,JSON.parse(readFileSync(join(dir,'results.json'),'utf8')),'archived results differ: '+n);
  return [1,2].map(round=>{
    const [direct,ai]=['direct','ai'].map(path=>report.runs.find(r=>r.slot===round+'-'+path));
    assert.equal(direct.variant,ai.variant);
    const timing=r=>{
      assert.equal(r.humanMs,null);
      assert.equal(r.totalMs,r.previewMs+r.acceptanceMs);
      return {preview:r.previewMs,acceptance:r.acceptanceMs,total:r.totalMs,startup:r.startupMs,
        includingStartup:r.startupMs+(r.elapsedMs??r.totalMs)};
    };
    const d=timing(direct),a=timing(ai);
    return {sample:n===80?'visitor':n===81?'rehearsal-'+ai.variant:'expense',round,
      direct:d,ai:a,delta:Object.fromEntries(Object.keys(d).map(k=>[k,a[k]-d[k]])),
      inference:ai.inferenceMs,fieldCorrections:n===82?ai.edits.length:null};
  });
}

// M8.3/4 have runner logs, not the event schema used for paired measurements.
export function changes(standard,repair){
  const rows=Array.from(standard.matchAll(/title: '([^']+)',\s+code: 'app[a-f0-9]{10}',\s+publishMs: (\d+),\s+verifyMs: (\d+),\s+rollbackMs: (\d+),\s+approved: (\d+)/g),
    ([,sample,p,v,r,count])=>({sample,publish:+p,verify:+v,rollback:+r,approved:+count}));
  assert.deepEqual(rows.map(x=>[x.sample,x.approved]),[['访客登记',4],['费用报销',5],['采购申请',4]]);
  const events=[...repair.matchAll(/\{ phase: '([^']+)', ms: (\d+)/g)];
  assert.deepEqual(events.map(m=>m[1]),['V1','publish','guard','rollback','verified']);
  const [base,publish,guard,rollback,end]=events.map(m=>Number(m[2]));
  assert(base>0&&base<publish&&publish<guard&&guard<rollback&&rollback<end);
  assert.match(repair,/phase: 'verified', ms: \d+, closed: 5, events: 22, held: 0/);
  rows.push({sample:'设备报修',publish:publish-base,verify:guard-publish+end-rollback,
    rollback:rollback-guard,closed:5,events:22,held:0});
  for(const r of rows)for(const k of ['publish','verify','rollback'])assert(Number.isSafeInteger(r[k])&&r[k]>0);
  return rows;
}

export function review(root){
  const dir=n=>join(root,'m'+n+'-20261221');
  const log=(n,name)=>readFileSync(join(dir(n),name+'.log'),'utf8').replaceAll('\r','');
  function passed(n,name,pattern){
    const text=log(n,name);
    assert.match(text,/\n\s*1 passed \([^)]+\)\s*$/);
    assert.doesNotMatch(text,/\d+ (failed|skipped|flaky|interrupted)\b/);
    assert.match(text,pattern);
    return text;
  }
  const pairs=[80,81,82].flatMap(n=>compare(dir(n),n));
  for(const name of ['probe','control'])passed(83,name,/unbound \[ 200, 200 \] APPROVED\s+2/);
  for(const [n,name] of [[83,'repair3'],[84,'legacy2']]){
    const run=passed(n,name,/two-waiters \{ table: 'erp_repair_device'/);
    assert.match(run,/rollback x2, conflict, retry, replay, history \[ 'open', 'claim', 'finish', 'rework', 'finish', 'accept' \]/);
  }
  passed(84,'probe',/short: 200, accepted: true/);
  assert.match(log(84,'stale'),/revoked reviewer still has an active session: 访客登记[\s\S]+Expected: not 200[\s\S]+1 failed/);
  const upgrade=log(84,'upgrade2').match(/012 to 013 in (\d+) ms including MySQL client startup\. 1:1:111:VERIFY:3:open,claim,finish:ok:0/);
  assert(upgrade,'missing legacy migration check');
  const cluster=log(84,'cluster2');
  assert.match(cluster,/30 passed [^\n]+\nMatched all 30 serial browser cases\nMySQL ERP checks passed for chromium\nMySQL membership and audit checks passed for chromium/);
  return {unit:'ms',humanParticipants:0,humanEffort:null,payback:null,pairs,
    changeRuns:changes(passed(84,'changes2',/三类申请换版/),passed(84,'repair2',/报修跨版/)),
    migrationMs:Number(upgrade[1]),checks:{unboundApprovals:2,repairRollbackAndReplay:true,
      staleSessionReproduced:true,clusterPassed:30}};
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  console.log(JSON.stringify(review(process.argv[2]??'../target'),null,2));
}
