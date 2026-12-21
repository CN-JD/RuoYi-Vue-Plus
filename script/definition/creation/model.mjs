import { read } from '../check.mjs'

export function parse(raw) {
  const errors=[]
  const result=read(raw,()=>true,'model',errors)
  if(errors.length) throw Error(JSON.stringify(errors))
  return result
}

// OpenAI-compatible local inference only. No production data, tools or deployment authority.
export async function infer(prompt,schema) {
  const endpoint=new URL(process.env.M5_ENDPOINT ?? 'http://127.0.0.1:7863/v1/chat/completions')
  if(endpoint.hostname!=='127.0.0.1'||endpoint.protocol!=='http:'||endpoint.pathname!=='/v1/chat/completions')
    throw Error('Local inference endpoint required')
  const local=!!process.env.M5_GGUF
  const model=process.env.M5_MODEL ?? (local?'local-gguf':'cn:hy4flash-free')
  const start=Date.now()
  const request={model,temperature:0,seed:42,stream:false,max_tokens:1200,
      messages:[{role:'user',content:prompt+'\n只输出一个 JSON 对象。/no_think'}],
      ...(local||process.env.M5_SCHEMA==='1'?{response_format:{type:'json_schema',json_schema:{name:'proposal',strict:true,schema}}}:{})}
  let body
  if(local) body=await (await import('./local.mjs')).completeLocal(request)
  else {
    const res=await fetch(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(180000),
      headers:{'Content-Type':'application/json',...(process.env.M5_KEY?{Authorization:'Bearer '+process.env.M5_KEY}:{})},
      body:JSON.stringify(request)})
    if(!res.ok) throw Error('Model HTTP '+res.status)
    body=await res.json()
  }
  const raw=body.choices[0].message.content.trim().replace(/^<think>\s*<\/think>\s*/,'').replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'')
  return {model,ms:Date.now()-start,usage:body.usage,output:parse(raw)}
}
