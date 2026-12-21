import { build } from 'vite'
import vue from '@vitejs/plugin-vue'
import { resolve } from 'node:path'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import assert from 'node:assert/strict'
import { chromium } from '../e2e/node_modules/@playwright/test/index.mjs'
import { cases, expected, compile } from './plans.mjs'

const engines = ['document','formcreate','formily','jsonrender']
const selected = process.argv.slice(2)
assert.ok(selected.every(k=>engines.includes(k)))
const records = JSON.parse(readFileSync('evidence-ai.json','utf8')).flatMap(r=>r.results)
const sources = []
const views = cases.map(([name],i)=>{
  const result = records.find(r=>r.i===i && r.correct && r.name===name)
  if (result) assert.deepEqual(result.plan,expected[i])
  sources.push(result ? 'model-replay' : 'fixture')
  return compile(name,result?.plan ?? expected[i])
})
const invalid = [
  { ...expected[0], script:'doSomething' },
  { ...expected[0], fields:['status','reason','items'] },
  { ...expected[0], columns:['quantity','quantity'] },
  { ...expected[2], fields:['purpose','movements'] },
  { ...expected[0], labels:{status:'已通过'} },
  { ...expected[0], labels:{reason:'<input>'} }
]
invalid.forEach((v,i)=>assert.throws(()=>compile(i===3 ? 'equipment-loan':'requisition',v)))
const runs = Number(process.env.TRIAL_RUNS || 3)
const browser = await chromium.launch(existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe') ? {channel:'msedge'} : {})
assert.ok(Number.isInteger(runs) && runs>0)
const report = { browser:browser.version(), runs, sources, rejected:invalid.length, engines:{} }
const save = () => writeFileSync('local-report.json', JSON.stringify(report,null,2)+'\n')
const log = (id, label, e) => console.log(id,label,String(e).slice(0,260))
async function test(engine) {
  const output = report.engines[engine] = { tests:{}, errors:[], timings:{} }
  const page = await browser.newPage({viewport:{width:1280,height:900}})
  page.setDefaultTimeout(2500)
  page.on('pageerror', e=>output.errors.push(e.message.slice(0,180)))
  page.on('console', m=>{if (m.type()==='error' && output.errors.length<5) output.errors.push(m.text().slice(0,180))})
  try {
    const bundle = await build({
      configFile:false,plugins:[vue()],logLevel:'error',
      resolve:{alias:{'@engine':resolve('engines/'+engine+'.mjs'),'@ui':resolve('../../../plus-ui/src/components/DocumentView')},
        dedupe:['vue','element-plus']},
      define:{'process.env.NODE_ENV':'"production"'},
      build:{write:false,cssCodeSplit:false,minify:'oxc',lib:{entry:resolve('app.mjs'),name:'Trial',formats:['iife']}}
    })
    const files = (Array.isArray(bundle)?bundle[0]:bundle).output
    await page.setContent('<div id="app" style="max-width:880px"></div>')
    for (const file of files) {
      if (file.type==='chunk') {
        output.jsGzip = gzipSync(file.code).length
        await page.addScriptTag({content:file.code})
      } else if (file.fileName.endsWith('.css')) await page.addStyleTag({content:file.source})
    }
    if (!await page.evaluate(()=>!!window.show)) throw Error(output.errors.join(',') || 'no entry')
    const show = (i,n=2,edit=true,fresh=false) => page.evaluate(args=>window.show(...args),[views[i],n,edit,fresh])
    const read = () => page.evaluate(()=>window.save())
    const rows = page.locator('tr.el-table__row')
    const button = name=>page.getByRole('button',{name,exact:true})
    const input = page.locator('input[maxlength="200"]').first()
    async function check(key, fn) {
      try { await fn(); output.tests[key]=true }
      catch(e) { output.tests[key]=false; log(engine,key,e) }
    }
    for(let i=0;i<views.length;i++) await check('layout'+i,async()=>{
      await show(i)
      const text = await page.locator('#app').innerText()
      const v=views[i], t=Object.values(v.form.tables)[0]
      const labels = v.form.fields.map(k=>v.fields[k]?.label ?? t.label)
      let index=-1
      for(const label of labels) {
        const next=text.indexOf(label,index+1)
        assert.ok(next>index, label+' absent or misplaced: '+text.slice(0,110))
        index=next
      }
      const heads = await page.locator('section th').allTextContents()
      assert.deepEqual(heads.map(s=>s.trim()).slice(0,t.columns.length),t.columns.map(k=>t.fields[k].label))
      await input.fill('二次修改')
      await input.blur()
      assert.equal((await read())[i<2?'reason':'purpose'],'二次修改')
      if (i<2) assert.equal((await read()).applyDate,'2026-12-19')
    })
    for (const i of [0,2]) await check('preserveDraft'+i,async()=>{
      await show(i)
      await input.fill('尚未保存'); await input.blur()
      const amount=rows.first().locator('.el-input-number input')
      await amount.fill('7'); await amount.blur()
      const before=await read()
      const key=i===0?'reason':'purpose'
      assert.equal(before[key],'尚未保存')
      assert.equal(before[i===0?'items':'devices'][0].quantity,7)
      const changed=compile(cases[i][0],{...expected[i+1],labels:{[key]:'使用说明'}})
      await page.evaluate(v=>window.show(v,0,true,false,true),changed)
      assert.ok((await page.locator('#app').innerText()).includes('使用说明'))
      assert.equal(await input.inputValue(),'尚未保存')
      assert.deepEqual(await read(),before)
    })
    await check('reorderAndEdit',async()=>{
      await show(0)
      assert.ok((await rows.first().innerText()).includes('80g'))
      await button('上移').last().click()
      await button('删除').last().click()
      const amount=rows.first().locator('.el-input-number input')
      await amount.fill('9'); await amount.blur()
      assert.deepEqual((await read()).items,[{id:'9223372036854775701',itemCode:'P1',quantity:9}])
    })
    await check('newAndCatalog',async()=>{
      await show(0,0,true,true)
      await input.fill('新申请'); await input.blur()
      await rows.first().locator('.el-select').click()
      await page.getByRole('option',{name:/新版纸0/}).click()
      assert.ok((await rows.first().innerText()).includes('90g'))
      const data=await read()
      assert.equal(data.reason,'新申请')
      assert.deepEqual(data.items,[{itemCode:'P0',quantity:1}])
    })
    await check('required',async()=>{
      await show(2)
      await input.fill('  '); await input.blur()
      await assert.rejects(read(),/借用用途/)
    })
    await check('loanAdd',async()=>{
      await show(2)
      assert.equal(await button('上移').count(),0)
      await button('新增行').click()
      const code=rows.last().getByPlaceholder('填写设备代码')
      await code.fill('T1')
      const qty=rows.last().locator('.el-input-number input')
      await qty.fill('1')
      await qty.blur()
      assert.deepEqual((await read()).devices.at(-1),{deviceCode:'T1',quantity:1})
    })
    await check('readonly',async()=>{
      await show(0,2,false)
      assert.equal(await page.locator('#app input:enabled:not([readonly]),section button').count(),0)
      assert.ok((await rows.first().innerText()).includes('旧纸0'))
      assert.ok((await page.locator('#app').innerText()).includes('培训') || await page.locator('input').evaluateAll(ns=>ns.some(n=>n.value==='培训')))
    })
    for(const n of [1,50,100]) {
      const times=[]
      for(let i=0;i<runs;i++) {
        const elapsed=await show(0,n)
        assert.equal(await rows.count(),n)
        assert.equal((await read()).items.length,n)
        times.push(Math.round(elapsed))
      }
      output.timings[n]=times
    }
  } catch(e) {output.fatal=String(e).slice(0,400)}
  finally { await page.close(); save(); console.log(engine, JSON.stringify(output).slice(0,1050)) }
}
try { for(const name of selected.length ? selected : engines) await test(name) }
finally { await browser.close() }
if(Object.values(report.engines).some(e=>e.fatal || e.errors.length || Object.values(e.tests).includes(false))) process.exitCode=1
