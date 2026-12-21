const entries = Object.entries
const has = (map, key) => Object.hasOwn(map ?? {}, key)
const get = (map, key) => has(map, key) ? map[key] : undefined
const segment = key => key.replaceAll('~', '~0').replaceAll('/', '~1')

export function inspect(d, contract, fail) {
  const { entities, queries, lifecycle, execution, access, views, audit } = d
  const { states, actions, inputs } = lifecycle
  function ref(map, key, path) {
    if (!has(map, key)) fail('REFERENCE', path, 'unknown reference: ' + key)
    return get(map, key)
  }
  function refs(map, names, path) {
    names?.forEach((key, i) => ref(map, key, path + '/' + i))
  }
  const root = ref(entities, d.application.root, '/application/root')
  if (!root) return
  const { fields, collections = {} } = root

  if (d.application.id !== contract.applicationId)
    fail('APPLICATION', '/application/id', 'expected ' + contract.applicationId)
  if (d.application.root !== contract.root)
    fail('PROTECTED', '/application/root', 'expected ' + contract.root)
  for (const [key, entity] of entries(contract.collections ?? {})) {
    if (get(collections, key)?.entity !== entity)
      fail('PROTECTED', '/entities/' + segment(contract.root) + '/collections/' + segment(key) + '/entity', 'expected ' + entity)
  }
  for (const [entity, sources] of entries(contract.sources)) {
    const model = get(entities, entity)
    for (const [name, source] of entries(sources)) {
      if (get(model?.fields, name)?.source !== source)
        fail('PROTECTED', '/entities/' + segment(entity) + '/fields/' + segment(name) + '/source', 'expected ' + source)
    }
  }

  function constraints(field, path) {
    if (field.min > field.max) fail('RANGE', path + '/max', 'max is below min')
    if (field.initial < field.min || field.initial > field.max)
      fail('RANGE', path + '/initial', 'default outside bounds')
    if (field.type !== 'integer' && ('min' in field || 'max' in field))
      fail('TYPE', path + '/type', 'numeric bounds require integer')
    if (field.type !== 'string' && ('maxLength' in field || 'nonBlank' in field))
      fail('TYPE', path + '/type', 'text constraints require string')
  }
  function expect(map, key, path, source, type) {
    const field = ref(map, key, path)
    if (field && (field.source !== source || field.type !== type))
      fail('BINDING', path, 'expected ' + source + ' / ' + type)
  }
  for (const [name, model] of entries(entities)) {
    const base = '/entities/' + name
    expect(model.fields, model.key, base + '/key', 'generated', 'id')
    for (const [key, field] of entries(model.fields)) {
      constraints(field, base + '/fields/' + key)
      if (field.source === 'serial' && !execution.serial) fail('REQUIRED', '/execution/serial', 'missing serial rule')
    }
    for (const [key, c] of entries(model.collections ?? {})) {
      const path = base + '/collections/' + key
      if (has(model.fields, key)) fail('DUPLICATE', path, 'name already used by field')
      if (c.minItems > c.maxItems) fail('RANGE', path + '/maxItems', 'maxItems below minItems')
      const child = ref(entities, c.entity, path + '/entity')
      if (!child) continue
      refs(child.fields, c.uniqueBy, path + '/uniqueBy')
      if (c.orderBy) expect(child.fields, c.orderBy, path + '/orderBy', 'position', 'integer')
      if (c.catalog) {
        const q = ref(queries, c.catalog.query, path + '/catalog/query')
        ref(child.fields, c.catalog.key, path + '/catalog/key')
        if (q && (q.scope !== 'catalog' || !q.columns?.includes(c.catalog.key)))
          fail('CATALOG', path + '/catalog/key', 'catalog must expose key')
        for (const [k, f] of entries(child.fields))
          if (q && f.source === 'snapshot' && !q.columns?.includes(k))
            fail('CATALOG', path + '/catalog/query', 'missing snapshot column ' + k)
      }
    }
  }

  const visiting = new Set(), done = new Set()
  function rule(test, path) {
    const [[op, value]] = entries(test)
    const p = path + '/' + op
    if (op === 'all' || op === 'any') value.forEach((t, i) => rule(t, p + '/' + i))
    if (op === 'not') rule(value, p)
    if (op === 'state') ref(states, value, p)
    if (op === 'actorMatches' || op === 'positiveDepartmentMatches') ref(fields, value, p)
    if (op === 'role' || op === 'policy') {
      const group = op === 'role' ? 'roles' : 'policies'
      if (ref(access[group], value, p)) namedRule(group, value, p)
    }
  }
  function namedRule(group, key, path) {
    const id = '/access/' + group + '/' + key
    if (visiting.has(id)) return fail('CYCLE', path, 'circular rule ' + id)
    if (done.has(id)) return
    visiting.add(id)
    rule(access[group][key], id)
    visiting.delete(id)
    done.add(id)
  }
  for (const group of ['roles', 'policies'])
    for (const key of Object.keys(access[group])) namedRule(group, key)

  ref(access.policies, execution.existingRecordScope, '/execution/existingRecordScope')
  expect(fields, execution.revision.field, '/execution/revision/field', 'revision', 'integer')
  expect(fields, lifecycle.stateField, '/lifecycle/stateField', 'transition', 'state')
  refs(fields, execution.receipt, '/execution/receipt')
  const operations = new Set()
  function operation(name, path) {
    if (operations.has(name)) fail('DUPLICATE', path, 'operation already bound: ' + name)
    operations.add(name)
  }
  for (const [name, query] of entries(queries)) {
    const p = '/queries/' + name
    operation(query.operation, p + '/operation')
    if (query.scope !== 'catalog') ref(access.policies, query.scope, p + '/scope')
    for (const [k, f] of entries(query.filters ?? {})) ref(fields, f.field, p + '/filters/' + k + '/field')
    query.sort?.forEach((s, i) => ref(fields, s.field, p + '/sort/' + i + '/field'))
    if (query.page?.size > query.page?.maxSize) fail('RANGE', p + '/page/size', 'page size exceeds maxSize')
  }
  for (const name of Object.keys(execution.handlers.byInput))
    ref(inputs, name, '/execution/handlers/byInput/' + name)
  for (const [name, input] of entries(inputs)) {
    for (const [key, field] of entries(input.fields ?? {})) {
      const path = '/lifecycle/inputs/' + name + '/fields/' + key
      constraints(field, path)
      if (has(fields, key) && fields[key].source !== 'input')
        fail('PROTECTED', path, 'command field shadows system field')
    }
  }

  const edges = new Map(Object.keys(states).map(s => [s, []]))
  const reachable = new Set()
  for (const key of Object.keys(contract.outcomes ?? {}))
    ref(actions, key, '/lifecycle/actions/' + segment(key))
  for (const [key, action] of entries(actions)) {
    const p = '/lifecycle/actions/' + key
    operation(action.operation, p + '/operation')
    const input = ref(inputs, action.input, p + '/input')
    if (input && !has(execution.handlers.byInput, action.input))
      fail('HANDLER', p + '/input', 'no handler bound for ' + action.input)
    if (action.guard) rule(action.guard, p + '/guard')
    action.requireNonBlank?.forEach((k, i) => {
      const path = p + '/requireNonBlank/' + i
      const field = ref(input?.fields, k, path)
      if (field && field.type !== 'string') fail('TYPE', path, 'non-blank constraint requires string')
    })
    for (const [k, value] of entries(action.set ?? {})) {
      const field = ref(fields, k, p + '/set/' + k)
      if (field && (field.source !== 'effect' || (value === null ? !field.nullable :
        field.type !== (value === 'actor.id' ? 'id' : 'datetime'))))
        fail('EFFECT', p + '/set/' + k, 'invalid target or assignment')
    }
    const branches = action.to.byOutcome
    const outputs = get(contract.outcomes, key)
    const targets = branches ? Object.values(branches) : [action.to]
    if (branches || outputs) {
      const base = p + '/to/byOutcome'
      for (const name of outputs ?? [])
        if (!has(branches, name)) fail('OUTCOME', base + '/' + segment(name), 'missing handler outcome')
      for (const [name, state] of entries(branches ?? {})) {
        const path = base + '/' + name
        if (!outputs?.includes(name)) fail('OUTCOME', path, 'undeclared handler outcome')
        ref(states, state, path)
      }
    } else if (action.to !== '$same') ref(states, action.to, p + '/to')
    if (action.create) {
      if (action.from) fail('CREATE', p + '/from', 'creation cannot have a prior state')
      if (branches || action.to === '$same') fail('CREATE', p + '/to', 'creation needs one fixed initial state')
      else if (has(states, action.to)) reachable.add(action.to)
    } else {
      if (!action.guard) fail('REQUIRED', p + '/guard', 'existing record needs a guard')
      if (!action.from) fail('REQUIRED', p + '/from', 'missing prior states')
      refs(states, action.from, p + '/from')
      for (const from of action.from ?? [])
        for (const target of targets)
          if (has(states, target)) edges.get(from)?.push(target)
    }
  }
  // Set iteration includes newly added targets. Self transitions never seed reachability.
  for (const state of reachable) for (const to of edges.get(state)) reachable.add(to)
  for (const state of edges.keys())
    if (!reachable.has(state)) fail('UNREACHABLE', '/lifecycle/states/' + state, 'no path from creation')

  const { list, form, detail, dialogs } = views
  const query = ref(queries, list.query, '/views/list/query')
  for (const key of Object.keys(list.stateTags ?? {})) ref(states, key, '/views/list/stateTags/' + key)
  refs(query?.filters, list.filters, '/views/list/filters')
  refs(fields, list.columns, '/views/list/columns')
  expect(fields, list.rowActions, '/views/list/rowActions', 'authorization', 'actionSet')
  if (list.inspect !== 'detail') fail('REFERENCE', '/views/list/inspect', 'expected detail view')
  for (const [key, path, create] of [
    [list.createAction, '/views/list/createAction', true],
    [form.create, '/views/form/create', true], [form.update, '/views/form/update', false]
  ]) {
    const action = ref(actions, key, path)
    if (action && (!!action.create !== create || !get(inputs, action.input)?.project))
      fail('BINDING', path, 'wrong form action')
  }
  ref(queries, form.load, '/views/form/load')
  if (detail.optionalTimeline) ref(queries, detail.optionalTimeline, '/views/detail/optionalTimeline')
  refs(fields, form.summary, '/views/form/summary')
  refs({ ...fields, ...collections }, form.fields, '/views/form/fields')
  form.trim?.forEach((k, i) => expect(fields, k, '/views/form/trim/' + i, 'input', 'string'))
  function rowFields(key, path) {
    const c = ref(collections, key, path)
    return get(entities, c?.entity)?.fields
  }
  for (const [key, table] of entries(form.tables ?? {})) {
    const p = '/views/form/tables/' + key
    const row = rowFields(key, p)
    refs(row, table.columns, p + '/columns')
    refs(row, table.optionLabel, p + '/optionLabel')
    if (table.initialRows > get(collections, key)?.maxItems) fail('RANGE', p + '/initialRows', 'too many rows')
  }
  for (const key of Object.keys(dialogs.byInput ?? {})) ref(inputs, key, '/views/dialogs/byInput/' + key)
  for (const [key, dialog] of entries(dialogs.byAction ?? {})) {
    const path = '/views/dialogs/byAction/' + key
    const action = ref(actions, key, path)
    if (action) ref(get(inputs, action.input)?.fields, dialog.prompt, path + '/prompt')
  }
  ref(fields, audit.changes.businessKey, '/audit/changes/businessKey')
  refs(fields, audit.changes.fields, '/audit/changes/fields')
  for (const [key, row] of entries(audit.changes.rows ?? {})) {
    const path = '/audit/changes/rows/' + key
    refs(rowFields(key, path), row.fields, path + '/fields')
  }
  const assistant = d.extensions?.assistant
  if (assistant) {
    ref(actions, assistant.context, '/extensions/assistant/context')
    operation(assistant.availability, '/extensions/assistant/availability')
    operation(assistant.preview, '/extensions/assistant/preview')
  }
}
