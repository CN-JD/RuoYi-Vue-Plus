import {createServer} from 'node:http';
import {readFileSync,writeFileSync,appendFileSync,mkdirSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {groups,cases} from './cases.mjs';
import {randomUUID} from 'node:crypto';

mkdirSync('target',{recursive:true});
const env=process.env;
const config=readFileSync('../../ruoyi-admin/src/main/resources/application-dev.yml','utf8').split(/^  extraction:\s*$/m).at(-1);
const get=name=>env['AI_EXTRACTION_'+name.toUpperCase()] || config.match(new RegExp('^    '+name+': *([^\\r\\n]+)','m'))?.[1].trim().replace(/^['"]|['"]$/g,'');
const endpoint=new URL(get('endpoint'));
const key=get('key');
if(endpoint.hostname!=='127.0.0.1'||endpoint.protocol!=='http:'||endpoint.pathname!=='/v1/chat/completions') throw Error('Requires local development gateway');
const model=get('model');
const mode=['tools','single','replay','smoke','budget'].find(k=>process.argv.includes('--'+k))??'';
const singles=[0,1,2,3,4,5,6,7,80,90];
const batches=mode==='single'?singles.map(i=>[cases[i]]):mode==='replay'?Array(35).fill(groups[0]):
  mode==='budget'?[2,3,4,7].map(i=>groups[i]):mode==='smoke'?groups.slice(0,1):groups;
const lines=mode==='tools'?[cases[0].input.text,'请给我三支黑笔和两个蓝色文件夹','领两台显示器']:batches.map(batch=>JSON.stringify(batch.map(x=>x.input)));
writeFileSync('target/inputs'+mode+'.jsonl',lines.join('\n'));
const engines={Spring:[],Scope:['-Pscope'],Alibaba:['-Palibaba']};
let queue=Promise.resolve();
async function run(engine){
  const metrics='target/'+engine+mode+'.usage';
  writeFileSync(metrics,'');
  const token=randomUUID();
  const relay=createServer(async(req,res)=>{
    if(req.method!=='POST'||req.headers.authorization!=='Bearer '+token) return res.writeHead(403).end();
    let content='';
    req.setEncoding('utf8');
    for await(const chunk of req)content+=chunk;
    const body=JSON.parse(content);
    if(body.stream||body.model!==model||!req.url.endsWith('/chat/completions'))return res.writeHead(400).end();
    if(mode==='replay'){
      const message={role:'assistant',content:JSON.stringify({rows:[cases[0].expected]})};
      return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({
        id:'chatcmpl-trial',object:'chat.completion',created:1780000000,model,
        choices:[{index:0,message,finish_reason:'stop'}],usage:{prompt_tokens:1,completion_tokens:1,total_tokens:2}
      }));
    }
    queue=queue.then(async()=>{
      try {
        const response=await fetch(endpoint,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},
          body:content,signal:AbortSignal.timeout(20000)});
        const data=await response.text();
        const row={status:response.status,path:req.url,temp:body.temperature,limit:body.max_tokens??body.max_completion_tokens,
          roles:body.messages.map(m=>m.role),usage:response.ok?JSON.parse(data).usage?.total_tokens:null,
          finish:response.ok?JSON.parse(data).choices[0]?.finish_reason:null};
        appendFileSync(metrics,JSON.stringify(row)+'\n');
        res.writeHead(response.status,{'Content-Type':'application/json'}).end(data);
      }catch{res.writeHead(400).end();}
    });
    await queue;
  });
  await new Promise(resolve=>relay.listen(0,'127.0.0.1',resolve));
  const log='target/'+engine+mode+'.log';
  writeFileSync(log,'');
  const args=['-B','-ntp',...engines[engine],'test'];
  if(process.argv.includes('--offline'))args.unshift('-o');
  const child=spawn(env.LAB_MVN||'mvn',args,{shell:process.platform==='win32',windowsHide:true,
    env:{...env,LAB_MODE:mode,LAB_KEY:token,LAB_MODEL:model,LAB_URL:'http://127.0.0.1:'+relay.address().port+'/v1'}});
  for(const stream of [child.stderr,child.stdout])stream.on('data',c=>appendFileSync(log,c));
  const status=await new Promise(resolve=>child.on('exit',resolve));
  relay.close();
  console.log(engine,status);
  if(status)process.exitCode=1;
}
for(const engine of Object.keys(engines)) if(!env.LAB_ONLY||env.LAB_ONLY===engine)await run(engine);
