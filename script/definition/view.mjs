import { readFileSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'

const entries = Object.entries
function requireView(condition, path) {
  if (!condition) throw Error('Invalid document view: ' + path)
}

// Positive projection only. Do not pass through arbitrary metadata, policies or native bindings.
function field(key, spec) {
  requireView(spec && spec.type !== 'actionSet', 'fields/' + key)
  const { type, label, required, nonBlank, maxLength, min, max, immutable, initial } = spec
  const editable = spec.source === 'input'
  if (editable) requireView(['string', 'integer', 'date'].includes(type), 'editor/' + key)
  return { key, label: label ?? key, type, editable, immutable, required, nonBlank, maxLength, min, max,
    initial: editable ? initial : undefined, position: spec.source === 'position' }
}

function displayed(entity, keys, editableKeys) {
  for (const [key, f] of entries(entity.fields)) {
    if (f.source === 'input') requireView(editableKeys.includes(key), 'missing input/' + key)
  }
  return Object.fromEntries([...new Set(keys)].map(k => [k, field(k, entity.fields[k])]))
}

export function project(d) {
  const { list, form, detail } = d.views
  const root = d.entities[d.application.root]
  const query = d.queries[list.query]
  const filters = (list.filters ?? []).map(key => {
    const f = query.filters[key]
    return { key, field: f.field, trim: !!f.trim }
  })
  const tables = Object.create(null)
  for (const [key, layout] of entries(form.tables ?? {})) {
    const link = root.collections?.[key]
    requireView(form.fields.includes(key) && link?.ownership === 'exclusive' && link.write === 'replaceAll',
      'form/tables/' + key)
    const child = d.entities[link.entity]
    const { columns, optionLabel = [], controls, initialRows } = layout
    requireView(controls.every(c => ['append','remove','moveUp'].includes(c)), 'controls/' + key)
    const catalog = link.catalog
    const snapshots = entries(child.fields).filter(([,v]) => v.source === 'snapshot').map(([k]) => k)
    if (catalog) {
      const q = d.queries[catalog.query]
      requireView(q.scope === 'catalog' && child.fields[catalog.key]?.source === 'input'
        && [...optionLabel, ...snapshots, catalog.key].every(k => q.columns.includes(k)), 'catalog/' + key)
    } else requireView(!snapshots.length && !optionLabel.length, 'catalog/' + key)
    requireView((link.uniqueBy ?? []).every(k => columns.includes(k)), 'uniqueBy/' + key)
    tables[key] = {
      label: link.label ?? key, key: child.key, min: link.minItems, max: link.maxItems,
      uniqueBy: link.uniqueBy ?? [], columns, controls, initialRows,
      fields: displayed(child, columns, columns),
      catalog: catalog && { query: catalog.query, key: catalog.key, labels: optionLabel.length ? optionLabel : [catalog.key], snapshots }
    }
  }
  for (const key of Object.keys(root.collections ?? {}))
    requireView(Object.hasOwn(tables, key), 'missing collection/' + key)
  const scalar = form.fields.filter(k => !Object.hasOwn(tables, k))
  const keys = [...scalar, ...form.summary, ...list.columns, ...filters.map(f => f.field)]
  const fields = displayed(root, keys, scalar)
  for (const key of form.trim ?? []) requireView(scalar.includes(key), 'form/trim/' + key)
  const labels = Object.fromEntries(entries(d.lifecycle.actions).map(([k,a]) => [k,a.label]))
  const actions = Object.fromEntries(entries(d.lifecycle.actions).map(([key,action]) => {
    const input = d.lifecycle.inputs[action.input]
    const aggregate = input.project === 'aggregateInputs'
    requireView(aggregate === [form.create,form.update].includes(key), 'action/input/' + key)
    const fields = Object.fromEntries(entries(input.fields ?? {}).map(([name,f]) => [name, {
      type:f.type, label:f.label ?? name, required:!!(f.required || action.requireNonBlank?.includes(name)),
      maxLength:f.maxLength, min:f.min, max:f.max
    }]))
    return [key, { from:action.from ?? [], aggregate, fields }]
  }))
  requireView(list.createAction === form.create, 'list/createAction')
  return {
    id: d.application.id, title: d.application.label, key: root.key, fields,
    states: d.lifecycle.states, stateTags: list.stateTags ?? {}, labels, actions,
    list: { columns: list.columns, filters, pageSize: query.page?.size ?? 10, maxSize: query.page?.maxSize ?? 100,
      rowActions: list.rowActions },
    form: { fields: form.fields, summary: form.summary, trim: form.trim ?? [], tables,
      create: form.create, update: form.update, saveLabel: form.saveLabel ?? '保存' },
    timeline: detail.optionalTimeline, assistant: !!d.extensions?.assistant
  }
}

const examples = new URL('../../docs/agent/examples/', import.meta.url)
// Keep transport-specific names here. Shared renderers know neither endpoint paths nor DTOs.
export function verifyRequisition(view, lifecycle = readExample('requisition').lifecycle) {
  const api = JSON.parse(readFileSync(new URL('../../openapi/erp/requisition/openapi.json', import.meta.url), 'utf8'))
  const schemas = api.components.schemas
  function exact(keys, dto) {
    const expected = Object.keys(schemas[dto].properties).sort()
    requireView(isDeepStrictEqual([...keys].sort(), expected), 'OpenAPI/' + dto)
  }
  function inputKeys(fields) {
    return Object.values(fields).filter(f => f.editable).map(f => f.key)
  }
  const { items } = view.form.tables
  const bound = new Set()
  for (const [path,methods] of entries(api.paths)) {
    for (const [method,endpoint] of entries(methods)) {
      const dto = endpoint.requestBody?.content?.['application/json']?.schema?.$ref?.split('/').at(-1)
      if (!['RequisitionActionBo','RequisitionSaveBo'].includes(dto)) continue
      const aggregate = dto === 'RequisitionSaveBo'
      const key = aggregate ? (method === 'post' ? view.form.create : view.form.update) : path.split('/').at(-1)
      requireView(!bound.has(key) && view.actions[key]?.aggregate === aggregate &&
        lifecycle.actions[key]?.operation === endpoint.operationId, 'operation/' + key)
      bound.add(key)
    }
  }
  requireView(bound.size === Object.keys(view.actions).length, 'unbound action')
  for (const [key,action] of entries(view.actions)) {
    if (!action.aggregate) {
      exact(['version', ...Object.keys(action.fields)], 'RequisitionActionBo')
      requireView(action.fields.opinion?.type === 'string' && action.fields.opinion.maxLength === 200, 'decision/' + key)
    }
  }
  requireView(view.key === 'id' && view.form.create === 'add' && view.form.update === 'edit'
    && view.list.rowActions === 'allowedActions' && items?.key === 'id'
    && items.catalog?.query === 'supplies' && items.catalog.key === 'itemCode'
    && (!view.timeline || view.timeline === 'history'), 'requisition adapter')
  exact([...inputKeys(view.fields), ...Object.keys(view.form.tables), 'version'], 'RequisitionSaveBo')
  exact([...inputKeys(items.fields), items.key], 'RequisitionItemBo')
  for (const [fields, dto] of [[view.fields, 'RequisitionSaveBo'], [items.fields, 'RequisitionItemBo']]) {
    for (const key of inputKeys(fields)) {
      const spec = fields[key]
      const apiField = schemas[dto].properties[key]
      const expectedType = apiField.format === 'date' ? 'date' : apiField.type
      requireView(spec.type === expectedType && (!schemas[dto].required?.includes(key) || spec.required),
        dto + '/fields/' + key)
    }
  }
  for (const key of [...items.catalog.labels, ...items.catalog.snapshots])
    requireView(Object.hasOwn(schemas.SupplyVo.properties, key) && Object.hasOwn(schemas.RequisitionItemVo.properties, key),
      'catalog/' + key)
  for (const key of Object.keys(view.fields)) requireView(Object.hasOwn(schemas.RequisitionVo.properties, key), 'RequisitionVo/' + key)
  for (const key of Object.keys(items.fields)) requireView(Object.hasOwn(schemas.RequisitionItemVo.properties, key), 'RequisitionItemVo/' + key)
  const parameters = api.paths['/erp/requisition/list'].get.parameters.filter(p => p.in === 'query').map(p => p.name)
  for (const { key } of view.list.filters)
    requireView(parameters.includes(key) && !['pageNum','pageSize'].includes(key), 'list/filters/' + key)
}

export function readExample(name) {
  return JSON.parse(readFileSync(new URL(name + '.application.json', examples), 'utf8'))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, ui = fileURLToPath(new URL('../../../plus-ui/', import.meta.url))] = process.argv.slice(2)
  if (!['--write','--check'].includes(mode)) throw Error('view.mjs --write|--check [uiRoot]')
  const path = join(resolve(ui), 'src/views/erp/requisition/view.json')
  const data = readExample('requisition')
  if (mode === '--write') {
    const { checkStorage } = await import('./storage.mjs')
    const errors = checkStorage(...['application','contract','storage'].map(k =>
      readFileSync(new URL('requisition.' + k + '.json', examples), 'utf8')))
    if (errors.length) throw Error(JSON.stringify(errors))
  }
  const view = project(data)
  verifyRequisition(view, data.lifecycle)
  const serialized = JSON.stringify(view, null, 2) + '\n'
  if (mode === '--write') writeFileSync(path, serialized)
  else if (!isDeepStrictEqual(JSON.parse(readFileSync(path, 'utf8')), JSON.parse(serialized)))
    throw Error('View is stale. Run node script/definition/view.mjs --write ' + ui)
  console.log('Document view', mode, path)
}
