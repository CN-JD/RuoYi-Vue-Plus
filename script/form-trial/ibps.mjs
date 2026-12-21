// Method probe only. Supply a trusted local checkout. No IBPS source is redistributed.
import { chromium } from '../e2e/node_modules/@playwright/test/index.mjs'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { project, readExample } from '../definition/view.mjs'

const root = process.argv[2]
assert.ok(root, 'Pass the local ibps-admin-ui directory')
const read = file => readFileSync(join(root,file),'utf8').replaceAll('\r','')
const base = 'src/business/platform/form/formrender/dynamic-form/'
function method(file,name) {
  const source = read(base+file+'.vue')
  const start = source.indexOf('\n    '+name+'(')
  const end = source.indexOf('\n    },',start)
  assert.ok(start>=0 && end>start, name)
  return source.slice(start,end+6)
}
const methods = [
  method('dynamic-form-table','defaultSummaryMethod'),
  method('dynamic-form-table','handleMove'),
  method('dynamic-form','compareByType'),
  method('dynamic-form','getFormData')
]
const browser = await chromium.launch(existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe') ? {channel:'msedge'} : {})
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', e=>errors.push(e.message))
  await page.setContent('<div id="app"></div>')
  for (const path of ['vue/dist/vue.js','element-ui/lib/index.js'])
    await page.addScriptTag({path:join(root,'node_modules',path)})
  await page.addScriptTag({content:'window.probeMethods={'+methods.join(',')+'}'})
  const tables = ['requisition','equipment-loan'].map(name=>Object.keys(project(readExample(name)).form.tables)[0])
  const result = await page.evaluate(async ([items,devices])=>{
    const vm = new Vue({
      data:()=>({
        dataModel:[{id:'9223372036854775700',itemCode:'A4',quantity:2},{id:'9223372036854775701',itemCode:'PEN',quantity:1}],
        allColumns:[{name:'quantity',field_type:'inputNumber'}],sumText:'合计',
        responseOpinionFields:{opinion:true},responseLabelFields:{heading:true},
        formDef:{code:'trial'},models:{}
      }),
      methods:{...window.probeMethods,getSelection(_,i){return [this.dataModel[i]]}},
      template:'<el-table :data="dataModel" show-summary :summary-method="defaultSummaryMethod"><el-table-column prop="itemCode"/><el-table-column prop="quantity"/></el-table>'
    })
    vm.$utils={isEmpty:a=>!a.length,toBoolean:(_,d)=>d,isNum:Number.isFinite}
    vm.$mount('#app')
    vm.handleMove({position:'row'},1,'up')
    await vm.$nextTick()
    const cells = sel=>Array.from(document.querySelectorAll(sel),el=>el.textContent.trim())
    const total = data=>vm.defaultSummaryMethod({data,columns:[{}, {property:'quantity'}]})[1]
    const returned = total([{quantity:2},{quantity:1}])
    const over = n=>vm.compareByType(returned+n,5,'greater',{field_type:'number'})
    vm.models={purpose:'会议',[devices]:[{deviceCode:'D1',quantity:5}],status:'APPROVED',movements:[],
      heading:'title',opinion:'ok','x$table_label_trial':'label'}
    const keys = Object.keys(vm.getFormData()).sort()
    vm.models={[items]:vm.dataModel}
    return {vue:Vue.version,element:ELEMENT.version,body:cells('.el-table__body td'),
      footer:cells('.el-table__footer td'),firstId:vm.getFormData()[items][0].id,
      returned,overTwo:over(2),overThree:over(3),keys}
  },tables)
  assert.deepEqual(errors,[])
  assert.deepEqual(result.body,['PEN','1','A4','2'])
  assert.deepEqual(result.footer,['合计','3'])
  assert.equal(result.firstId,'9223372036854775701')
  assert.deepEqual([result.returned,result.overTwo,result.overThree],[3,false,true])
  assert.deepEqual(result.keys,['devices','movements','purpose','status'])
  console.log(JSON.stringify(result,null,2))
} finally { await browser.close() }
