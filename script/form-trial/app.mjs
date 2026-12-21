import { createApp, h, reactive, nextTick } from 'vue'
import ElementPlus from 'element-plus'
import 'element-plus/dist/index.css'
import DocumentLines from '@ui/DocumentLines.vue'
import { makeDraft, projectSave } from '@ui/model.ts'
import { mount } from '@engine'

let app, pending
const row = (n,i) => ({
  id:String(9223372036854775700n+BigInt(i)),
  ...(n === 'items' ? {itemCode:'P'+i,itemName:'旧纸'+i,unit:'包',specification:'80g'} : {deviceCode:'D'+i}),
  quantity:i+1
})
window.show = async (view, count, editable=true, fresh=false, reuse=false) => {
  app?.unmount()
  const name = Object.keys(view.form.tables)[0]
  const data = { reason:'培训', applyDate:'2026-12-19', purpose:'会议', status:'DRAFT', version:2, applicantName:'甲' }
  const catalogs = {supplies: [0,1,2].map(i=>({...row('items',i),itemName:'新版纸'+i,specification:'90g'}))}
  if (reuse && !pending?.tables[name]) throw Error('Wrong draft')
  const draft = reuse ? pending : reactive(makeDraft(view, fresh ? undefined : data, {[name]:Array.from({length:count},(_,i)=>row(name,i))}))
  pending = draft
  const lines = key => h(DocumentLines,{table:view.form.tables[key],editable,modelValue:draft.tables[key],
    options:catalogs[view.form.tables[key].catalog?.query] ?? []})
  const start = performance.now()
  const binding = mount({ view, draft, lines, editable, catalogs })
  app = createApp({render:binding.render})
  app.use(ElementPlus)
  binding.install?.(app)
  app.mount('#app')
  window.save = () => projectSave(view,draft,catalogs)
  await nextTick()
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
  return performance.now()-start
}
