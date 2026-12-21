import {readFileSync,writeFileSync} from 'node:fs';
import {groups,cases} from './cases.mjs';
import {isDeepStrictEqual as equal} from 'node:util';
const lines=path=>readFileSync('target/'+path,'utf8').trim().split('\n').map(JSON.parse);
const report={};
for(const engine of ['Spring','Scope','Alibaba']){
  const [boot,single,...results]=lines(engine+'.jsonl');
  const usage=lines(engine+'.usage');
  if(results.length!==10 || usage.length<11 || usage.some(u=>u.status!==200)) throw Error('Incomplete '+engine);
  const times=results.map(r=>r.ms).sort((a,b)=>a-b);
  const data={...boot,single,requests:usage.length,tokens:usage.reduce((n,u)=>n+u.usage,0),
    batchMedianMs:(times[4]+times[5])/2,batchMaxMs:times.at(-1),over10s:times.filter(t=>t>10000).length,
    correct:0,valid:0,ask:0,formatErrors:0,errors:[]};
  for(const [i,batch] of results.entries()){
    let rows=[];
    try {
      const json=JSON.parse(batch.result);
      if(Object.keys(json).length!==1||!Array.isArray(json.rows)||json.rows.length!==10)throw Error();
      rows=json.rows;
    } catch { data.formatErrors++; }
    groups[i+1].forEach(({expected,input,group},j)=>{
      if(equal(expected,rows[j])){
        data.correct++;
        data[expected==='ASK'?'ask':'valid']++;
      }else data.errors.push({id:10*i+j+1,group,input,expected,actual:rows[j]??null});
    });
  }
  data.empty=results.filter(r=>!r.result).length;
  data.durationsMs=results.map(r=>r.ms);
  data.logicalBatches=results.map(r=>r.result);
  data.requestUsage=usage;
  for(const mode of ['replay','tools','single','budget']){
    const [, ...runs]=lines(engine+mode+'.jsonl');
    const expected=mode==='budget'?[2,3,4,7].map(i=>({rows:groups[i].map(row=>row.expected)})):
      mode==='tools'?[{P001:2,P002:1},{P002:3,P003:2},{}]:
      (mode==='replay'?Array(35).fill(0):[0,1,2,3,4,5,6,7,80,90]).map(i=>({rows:[cases[i].expected]}));
    if (runs.length!==expected.length || runs.some(r=>r.result.startsWith('ERROR ')))
      throw Error('Incomplete '+engine+' '+mode);
    const ms=runs.slice(mode==='replay'?5:0).map(x=>x.ms).sort((a,b)=>a-b);
    const stats={n:runs.length,planned:expected.length,median:ms.length%2?ms[ms.length>>1]:(ms[ms.length/2-1]+ms[ms.length/2])/2,
      p95:ms[Math.ceil(ms.length*0.95)-1],correct:0};
    if (mode==='budget') stats.correctRows=0;
    for(const [i,run] of runs.entries()){
      try{
        const parsed=JSON.parse(run.result);
        if(equal(parsed,expected[i])&&(mode!=='tools'||run.toolCalls===1))stats.correct++;
        if(mode==='budget' && parsed.rows?.length===10)
          stats.correctRows+=expected[i].rows.filter((answer,j)=>equal(answer,parsed.rows[j])).length;
      }catch{}
    }
    if(mode!=='replay'){
      stats.runs=runs;
      stats.requests=lines(engine+mode+'.usage');
      if(stats.requests.some(r=>r.status!==200 || r.limit!==(mode==='budget'?3200:1600)))
        throw Error('Unexpected gateway response or token limit for '+engine+' '+mode);
    }
    data[mode]=stats;
  }
  report[engine]=data;
  console.log(engine,data.correct,data.valid,data.ask,data.batchMedianMs,data.tokens);
}
writeFileSync('scores.json',JSON.stringify(report,null,2)+'\n');
