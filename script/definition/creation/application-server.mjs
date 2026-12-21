import { createServer } from 'node:http';
import { propose } from './application.mjs';

const { M71_KEY:key, M71_PORT:port, M5_GGUF, M5_WLLAMA }=process.env;
if (!key || !port || !M5_GGUF || !M5_WLLAMA) throw Error('Configure M71_KEY, M71_PORT, M5_GGUF and M5_WLLAMA');
let busy=false, completed=0;
const server=createServer(async(req,res)=>{
  const fail=status=>res.writeHead(status).end();
  if(req.method!=='POST'||req.url!=='/proposal'||req.headers.authorization!=='Bearer '+key) return fail(403);
  if(busy) return fail(429);
  busy=true;
  try {
    let body='';
    req.setEncoding('utf8');
    for await(const chunk of req){
      body+=chunk;
      if(body.length>12000) return fail(413);
    }
    const {text,labels}=JSON.parse(body);
    const {output,ms,usage}=await propose(text,labels);
    console.log(JSON.stringify({operation:labels.length?'revise':'create',ms,usage}));
    res.writeHead(200,{'Content-Type':'application/json',Connection:'close'}).end(JSON.stringify(output));
    if(++completed===Number(process.env.M71_STOP_AFTER)) server.close(()=>console.log('Model stopped'));
  } catch {
    fail(502);
  } finally { busy=false; }
});
server.listen(Number(port),'127.0.0.1');
