import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {checks,special} from './visitor-checks.mjs';

const digest=file=>createHash('sha256').update(readFileSync(file)).digest('hex').toUpperCase();
const read=file=>readFileSync(file,'utf8').replace(/^\uFEFF/,'').trim();
const json=file=>JSON.parse(read(file));
const lines=file=>read(file).split(/\r?\n/);
const slots=['1-direct','1-ai','2-ai','2-direct'];
const order='required name trial draft publish missing1 changed1 stale1 date submit0 submit1 self opinion returned approve0 missing2 changed2 stale2 reason submit2 rollback submit3 approve1 approve2 approve3 history versions audit'.split(' ');

export function measure(events,run){
  const ai=run.slot.endsWith('-ai');
  const sequence=['login','T0','requirements-confirmed',...order];
  sequence.splice(sequence.indexOf('draft'),0,'T1');
  if(ai){
    sequence.splice(sequence.indexOf('required'),0,'prompt','generate');
    sequence.splice(sequence.indexOf('self'),0,'proposal');
    sequence.splice(sequence.indexOf('missing2'),0,'revise','offline');
  }
  sequence.push('T2');
  const markers=new Set(['login','T0','requirements-confirmed','T1','T2']);
  const expected=sequence.flatMap(id=>markers.has(id)?[[id,'pass']]:[[id,'start'],[id,'pass']]);
  assert.deepEqual([...order].sort(),Object.keys(checks).sort(),'unregistered common check');
  let previous=-1;
  const times={},durations={};
  for(const [i,event] of events.entries()){
    const {action,result,ms}=event;
    assert.equal(event.sample,'visitor');
    assert.equal(event.variant,run.variant,'wrong task card');
    assert.equal(event.operator,'automation');
    assert.equal(event.attempt,run.attempt);
    assert.equal(event.build,run.build);
    assert.equal(event.round+'-'+event.path,run.slot);
    assert(Number.isFinite(Date.parse(event.at)) && Number.isSafeInteger(ms) && ms>=previous,'invalid time '+action);
    previous=ms;
    assert.deepEqual([action,result],expected[i],'unexpected or missing event at '+i+' expected '+expected[i]);
    assert.equal(event.expected,checks[action]??special[action],'expectation '+action);
    if(result==='start') durations[action]=-ms;
    else if(!markers.has(action)) durations[action]+=ms;
    times[action]=ms;
  }
  assert.equal(events.length,expected.length,'incomplete events');
  assert(times.T2>times.T1 && times.T1>times.T0,'invalid T0/T1/T2');
  const extra=Object.fromEntries(Object.keys(special).filter(id=>ai).map(id=>[id,durations[id]]));
  const excluded=Object.values(extra).reduce((a,b)=>a+b,0);
  const previewMs=times.T1-times.T0-(extra.prompt??0);
  const elapsedMs=times.T2-times.T0;
  return {slot:run.slot,previewMs,acceptanceMs:elapsedMs-excluded-previewMs,totalMs:elapsedMs-excluded,
    elapsedMs,specialMs:extra,generationUiMs:ai?[durations.generate,durations.revise]:[],humanMs:null};
}

export function batch(root,operations,analyze){
  const build=digest(join(root,'build.json'));
  const config=json(join(root,'build.json'));
  assert.equal(digest(join(root,'end-build.json')),build,'build changed');
  for(const name of ['source.json','end-source.json']) assert.equal(digest(join(root,name)),config.source,'source changed');
  assert(config.jar && config.model && config.seed && config.edge,'incomplete build identity');
  const attempts=new Set();
  let last=0;
  const runs=slots.map(slot=>{
    const dir=join(root,slot);
    const run=json(join(dir,'run.json'));

    assert.equal(run.slot,slot);
    assert.equal(run.status,'passed',slot);
    assert.equal(run.build,build);
    assert.match(run.attempt,/^[a-f0-9]{32}$/);
    assert(!attempts.has(run.attempt),'duplicate run');
    attempts.add(run.attempt);
    assert(Date.parse(run.started)>=last && Date.parse(run.finished)>Date.parse(run.started),'order '+slot);
    last=Date.parse(run.finished);
    const s=run.stats;
    assert.deepEqual([s.expected,s.flaky,s.skipped,s.unexpected],[1,0,0,0]);
    const marks=lines(join(dir,'measurement.jsonl')).map(line=>JSON.parse(line));
    const result=analyze(marks,run,dir);
    result.startupMs=Date.parse(marks[0].at)-Date.parse(run.started);
    assert(result.startupMs>=0 && last>=Date.parse(marks.at(-1).at),'run clock');
    const model=join(dir,'model.log');
    assert.equal(existsSync(model),slot.endsWith('-ai'));
    if(existsSync(model)){
      const log=lines(model);
      assert.equal(log.pop(),'Model stopped');
      const calls=log.map(line=>JSON.parse(line));
      assert.deepEqual(calls.map(c=>c.operation),operations);
      result.inferenceMs=calls.map(c=>{assert(Number.isSafeInteger(c.ms)&&c.ms>0);return c.ms});
    }
    return result;
  });
  return {build,runs};
}

export function summarize(root,rehearsal=false){
  const {build,runs}=batch(root,['create','revise'],(marks,run,dir)=>{
    const {slot}=run;
    assert.equal(run.variant,rehearsal?(slot.startsWith('1-')?'A':'B'):undefined,'wrong batch mode or task card');
    const events=lines(join(dir,'events.jsonl')).map(line=>JSON.parse(line));
    const result=measure(events,run);
    if(rehearsal) result.variant=run.variant;

    const phases=slot.endsWith('-ai')?['T0','T1','model-off','T2']:['T0','T1','T2'];
    assert.deepEqual(marks.map(row=>row.phase),phases);
    for(const phase of ['T0','T1','T2']){
      const event=events.find(e=>e.action===phase);
      const mark=marks.find(e=>e.phase===phase);
      assert(Math.abs(Date.parse(event.at)-Date.parse(mark.at))<=100,'marker mismatch '+phase);
      assert(Math.abs((event.ms-events[1].ms)-(mark.ms-marks[0].ms))<=100,'duration mismatch '+phase);
    }
    assert.equal(marks.at(-1).releases,'1,2,1');
    assert.equal(marks.at(-1).denial,403);
    return result;
  });
  return {build,checks,special,runs,...(rehearsal?{mode:'m81-rehearsal',humanParticipants:0}:{})};
}

if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  console.log(JSON.stringify(summarize(process.argv[2],process.argv[3]==='--rehearsal'),null,2));
}
