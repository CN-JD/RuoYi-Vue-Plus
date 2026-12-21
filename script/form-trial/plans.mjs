import { project, readExample } from '../definition/view.mjs'
import { isDeepStrictEqual } from 'node:util'

export const cases = [
  ['requisition','生成物品领用申请，依次放申请日期、领用事由、领用明细，沿用明细列顺序。'],
  ['requisition','修改领用申请，让事由排在日期前，明细最后，数量移到物品代码后，其他列的相对顺序不变。'],
  ['equipment-loan','创建设备借用表，先用途再设备，先设备代码后数量。'],
  ['equipment-loan','修改借用表，用途在前，设备在后，把数量移到设备代码前面。']
]
export const expected = [
  { fields:['applyDate','reason','items'], columns:['lineNo','itemCode','specification','unit','quantity'] },
  { fields:['reason','applyDate','items'], columns:['lineNo','itemCode','quantity','specification','unit'] },
  { fields:['purpose','devices'], columns:['deviceCode','quantity'] },
  { fields:['purpose','devices'], columns:['quantity','deviceCode'] }
]

export function compile(name, plan) {
  const d = readExample(name)
  const form = d.views.form
  const table = Object.values(form.tables)[0]
  const rename = plan && Object.hasOwn(plan, 'labels')
  if (!plan || !isDeepStrictEqual(Object.keys(plan).sort(), rename ? ['columns','fields','labels'] : ['columns','fields'])) throw Error('shape')
  for (const [k, original] of [['fields',form.fields], ['columns',table.columns]]) {
    if (!Array.isArray(plan[k]) || !isDeepStrictEqual([...plan[k]].sort(), [...original].sort())) throw Error(k)
  }
  form.fields = plan.fields
  table.columns = plan.columns
  const view = project(d)
  if (rename) {
    if (Object.getPrototypeOf(plan.labels) !== Object.prototype) throw Error('labels')
    for (const [key,label] of Object.entries(plan.labels)) {
      if (!form.fields.includes(key) || !view.fields[key]?.editable || typeof label !== 'string' ||
        !/^[\p{L}\p{N}]{1,24}$/u.test(label)) throw Error('label')
      view.fields[key].label = label
    }
  }
  return view
}

export function prompt(i) {
  const [name, instruction] = cases[i]
  const view = project(readExample(name))
  const table = Object.values(view.form.tables)[0]
  const available = { fields: view.form.fields, columns: table.columns }
  const labels = Object.fromEntries([...Object.values(view.fields), ...Object.values(table.fields)].map(f => [f.key, f.label]))
  return '根据给定字段目录输出表单布局。只返回JSON对象，键仅为fields和columns，数组各自使用原有全部英文键恰好一次，只改变顺序。不要输出代码或解释。' +
    JSON.stringify({available,labels}) + instruction
}
