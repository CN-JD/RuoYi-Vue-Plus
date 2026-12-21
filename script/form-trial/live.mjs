import { readFileSync, writeFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { cases, expected, compile, prompt } from './plans.mjs'

// Follow the project's local extraction gateway convention. No user records or credentials in reports.
const config = readFileSync('../../ruoyi-admin/src/main/resources/application-dev.yml','utf8').split(/^  extraction:\s*$/m).at(-1)
const get = k => process.env['AI_EXTRACTION_'+k.toUpperCase()] || config.match(new RegExp('^    '+k+': *([^\\r\\n]+)','m'))?.[1].trim().replace(/^['"]|['"]$/g,'')
const endpoint = new URL(get('endpoint'))
if (endpoint.hostname !== '127.0.0.1' || endpoint.protocol !== 'http:' || endpoint.pathname !== '/v1/chat/completions') throw Error('Local gateway required')
const model = get('model')
const results = []
for (const [i,[name]] of cases.entries()) {
  const start = Date.now()
  const row = { i, name }
  results.push(row)
  try {
    let response
    row.attempts = []
    for (let n=0; n<3; n++) {
      if (n) await new Promise(resolve => setTimeout(resolve, n*5000))
      response = await fetch(endpoint,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Authorization:'Bearer '+get('key')},
      body: JSON.stringify({ model, messages:[{role:'user',content:prompt(i)}],temperature:0,stream:false,max_tokens:800 }),
      signal:AbortSignal.timeout(30000)})
      row.attempts.push(response.status)
      if (![429,502,503,504].includes(response.status)) break
      await response.body.cancel()
    }
    row.status = response.status
    if (!response.ok) continue
    const data = await response.json()
    row.tokens = data.usage?.total_tokens
    const raw = data.choices[0].message.content.trim()
    row.bareJSON = !raw.startsWith('```')
    const plan = JSON.parse(raw.replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''))
    compile(name, plan)
    row.plan = plan
    row.correct = isDeepStrictEqual(expected[i],plan)
  } catch (e) {
    row.error = e.cause?.code ?? e.name
    if (!row.status) break
  } finally {
    row.ms = Date.now()-start
    console.log(i, row.status, row.correct, row.error)
    writeFileSync('local-live.json',JSON.stringify({ model, results },null,2))
  }
}
