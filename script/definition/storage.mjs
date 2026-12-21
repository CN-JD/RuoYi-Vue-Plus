import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import Ajv from 'ajv'
import { check, read } from './check.mjs'

const sql = { type: 'string', pattern: '^[a-z][a-z0-9_]*$' }
const text = { type: 'string', minLength: 1 }
const object = (properties, required = Object.keys(properties)) =>
  ({ type: 'object', properties, required, additionalProperties: false })
const map = additionalProperties => ({
  type: 'object', propertyNames: { pattern: '^[A-Za-z_][A-Za-z0-9_-]*$' }, additionalProperties
})
const validate = new Ajv({ allErrors: true, strict: true, ownProperties: true }).compile(object({
  applicationId: text,
  entities: map(object({ table: sql, columns: map(sql), managed: { type: 'array', items: sql, uniqueItems: true } },
    ['table', 'columns'])),
  collections: map(object({ foreignKey: sql })),
  external: map(object({ resource: sql, access: { enum: ['native', 'derived', 'appendOnly'] }, owner: text }))
}))
const entries = Object.entries
const get = (o, k) => Object.hasOwn(o ?? {}, k) ? o[k] : undefined

// Physical names are deployment metadata, never supplied by the form.
export function checkStorage(raw, contract, physical) {
  const errors = check(raw, contract)
  if (errors.length) return errors
  const d = JSON.parse(raw)
  const s = read(physical, validate, 'storage', errors)
  if (!s) return errors
  const fail = (code, path, message) => errors.push({ file: 'storage', code, path, message })
  const root = d.application.root
  const collections = d.entities[root].collections ?? {}
  if (s.applicationId !== d.application.id) fail('APPLICATION', '/applicationId', 'wrong storage owner')
  const occupied = new Set()
  function claim(set, key, path) {
    if (set.has(key)) fail('COLLISION', path, 'resource or column already owned: ' + key)
    set.add(key)
  }
  for (const [name, ext] of entries(s.external)) claim(occupied, ext.resource, '/external/' + name + '/resource')
  const parents = new Map()
  for (const [name, c] of entries(collections)) {
    const p = '/collections/' + name
    if (!get(s.collections, name)) fail('UNMAPPED', p, 'missing foreign key')
    if (parents.has(c.entity) || c.entity === root) fail('OWNERSHIP', p, 'exclusive child requires one parent')
    parents.set(c.entity, name)
  }
  for (const key of Object.keys(s.collections))
    if (!get(collections, key)) fail('ORPHAN', '/collections/' + key, 'no owned collection')
  for (const [key, model] of entries(d.entities)) {
    const path = '/entities/' + key
    const entity = get(s.entities, key)
    if (!entity) {
      fail('UNMAPPED', path, 'missing table')
      continue
    }
    if (key !== root && (!parents.has(key) || model.collections))
      fail('OWNERSHIP', path, 'expected a direct owned child')
    claim(occupied, entity.table, path + '/table')
    const columns = new Set(entity.managed)
    const collection = parents.get(key)
    const link = get(s.collections, collection)
    if (link) claim(columns, link.foreignKey, '/collections/' + collection + '/foreignKey')
    for (const [field, spec] of entries(model.fields)) {
      const column = get(entity.columns, field)
      if (!spec.transient && !column) fail('UNMAPPED', path + '/columns/' + field, 'persistent field requires column')
      if (spec.source === 'authorization' && !spec.transient)
        fail('BOUNDARY', path + '/columns/' + field, 'authorization is computed per request')
      if (spec.transient && spec.source !== 'authorization')
        fail('BOUNDARY', path + '/columns/' + field, 'persistent value cannot be discarded')
      if (spec.source === 'snapshot' && !get(collections, collection)?.catalog)
        fail('BOUNDARY', path + '/columns/' + field, 'snapshot needs a catalog')
    }
    for (const [field, column] of entries(entity.columns)) {
      const p = path + '/columns/' + field
      const spec = get(model.fields, field)
      if (!spec || spec.transient) fail('ORPHAN', p, 'not a persistent field')
      claim(columns, column, p)
    }
  }
  for (const key of Object.keys(s.entities))
    if (!get(d.entities, key)) fail('ORPHAN', '/entities/' + key, 'no entity')
  return errors
}

// Compare logical fields and physical ownership independently. Never generate or execute DDL.
export function impact(previous, current) {
  const changes = []
  function compare(path, before, after, review) {
    if (isDeepStrictEqual(before, after)) return
    const kind = before === undefined ? 'add' : after === undefined ? 'remove' : 'change'
    changes.push({ path, kind, before, after, review: [...new Set(review)] })
  }
  const union = (a, b) => new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])
  const [a, x] = previous
  const [b, y] = current
  if (a.application.id !== b.application.id) throw Error('different applications')
  compare('/application/root', a.application.root, b.application.root, ['ownership', 'migration'])
  for (const key of union(a.entities, b.entities)) {
    const old = get(a.entities, key), next = get(b.entities, key)
    const left = get(x.entities, key), right = get(y.entities, key)
    const p = '/entities/' + key
    for (const attr of ['table', 'managed'])
      compare('/storage' + p + '/' + attr, left?.[attr], right?.[attr], ['migration', 'adapter'])
    for (const attr of ['key', 'collections'])
      compare(p + '/' + attr, old?.[attr], next?.[attr], ['ownership', 'migration', 'adapter'])
    for (const name of union(old?.fields, next?.fields)) {
      const f = get(old?.fields, name), g = get(next?.fields, name)
      const review = ['readModel', 'views']
      if ([f,g].some(v => v && !v.transient)) review.push('column', 'migration', 'adapter')
      if ([f,g].some(v => v?.source === 'input')) review.push('input', 'validation', 'openapi')
      if ([f,g].some(v => v?.source === 'snapshot')) review.push('catalog', 'snapshot')
      if (f?.source !== g?.source) review.push('sourceContract')
      const tighter = f && g && (f.type !== g.type || g.maxLength < (f.maxLength ?? Infinity)
        || g.min > (f.min ?? -Infinity) || g.max < (f.max ?? Infinity) || (!f.required && g.required))
      const needsBackfill = g && !g.nullable && (!f || f.nullable)
      if (!g || (!g.transient && (needsBackfill || tighter))) review.push('historicalData')
      compare(p + '/fields/' + name, f, g, review)
      compare('/storage' + p + '/columns/' + name, get(left?.columns, name), get(right?.columns, name),
        ['migration', 'adapter', 'historicalData'])
    }
  }
  for (const k of ['collections', 'external'])
    compare('/storage/' + k, x[k], y[k], ['ownership', 'adapter', 'migration'])
  compare('/queries', a.queries, b.queries, ['dataSource', 'snapshot', 'access'])
  return changes
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2)
    if (![3,5].includes(args.length)) throw Error('storage.mjs application contract storage [oldApplication oldStorage]')
    const [raw, trusted, storage, prior, oldStorage] = args.map(file => readFileSync(file, 'utf8'))
    const errors = checkStorage(raw, trusted, storage)
    const changes = prior ? impact([prior, oldStorage].map(text => JSON.parse(text)), [raw, storage].map(text => JSON.parse(text))) : []
    console.log(JSON.stringify({ errors, changes }, null, 2))
    if (errors.length) process.exitCode = 1
  } catch (e) {
    console.error(e.message)
    process.exitCode = 2
  }
}
