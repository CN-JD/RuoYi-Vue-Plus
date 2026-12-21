// Optional local runner. Playwright intercepts both module URLs, no HTTP server is opened.
import { resolve, join } from 'node:path'
import { chromium } from '../../e2e/node_modules/@playwright/test/index.mjs'

export async function completeLocal(request){
  const esm=resolve(process.env.M5_WLLAMA,'node_modules/@wllama/wllama/esm')
  const browser=await chromium.launch({channel:'msedge'})
  try {
    const page=await browser.newPage()
    const origin='http://127.0.0.1:17933'
    const headers={'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp'}
    await page.route('**/*',route=>{
      const url=route.request().url()
      if(url===origin+'/') return route.fulfill({headers,contentType:'text/html',body:'<input type=file>'})
      if(url===origin+'/m.js') return route.fulfill({headers,contentType:'application/javascript',path:join(esm,'index.js')})
      if(url===origin+'/w.wasm') return route.fulfill({headers,contentType:'application/wasm',path:join(esm,'wasm/wllama.wasm')})
      return route.abort()
    })
    await page.goto(origin)
    await page.locator('input').setInputFiles(resolve(process.env.M5_GGUF))
    return await page.evaluate(async options=>{
      const {Wllama}=await import('/m.js')
      const engine=new Wllama({default:location.origin+'/w.wasm'})
      await engine.loadModel([document.querySelector('input').files[0]],{n_gpu_layers:0,n_ctx:3072,n_threads:6,n_batch:128})
      return engine.createChatCompletion({...options,chat_template_kwargs:{enable_thinking:false}})
    },request)
  } finally {await browser.close()}
}
