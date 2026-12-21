// JSON Schema draft-07. Helpers only build data, no Ajv-specific validation keywords.
const text = { type: 'string', minLength: 1, pattern: '\\S' }
const integer = { type: 'integer' }
const positive = { ...integer, minimum: 1 }
const bool = { type: 'boolean' }
const one = (...values) => ({ enum: values })
const array = items => ({ type: 'array', minItems: 1, items, uniqueItems: true })
const names = array(text)
const object = (properties, required = Object.keys(properties)) =>
  ({ type: 'object', properties, required, additionalProperties: false })
const map = value => ({
  type: 'object', minProperties: 1, propertyNames: { pattern: '^[A-Za-z_][A-Za-z0-9_-]*$' },
  additionalProperties: value
})

const field = {
  type: one('id', 'string', 'date', 'datetime', 'integer', 'state', 'actionSet'),
  label: text, required: bool, nonBlank: bool, maxLength: positive, min: integer, max: integer,
  initial: { anyOf: [integer, text] }, nullable: bool, immutable: bool, unique: bool,
  transient: bool, capture: one('create'), missing: text
}
const entity = object({
  key: text,
  fields: map(object({
    ...field, source: one('generated', 'serial', 'actor.id', 'actor.username', 'actor.department',
      'input', 'transition', 'revision', 'effect', 'authorization', 'position', 'snapshot')
  }, ['type', 'source'])),
  collections: map(object({
    label: text, entity: text, ownership: one('exclusive'), minItems: { ...integer, minimum: 0 },
    maxItems: positive, uniqueBy: names, orderBy: text, write: one('replaceAll'),
    rowKey: object({ new: one('omit'), retained: one('echoOwnedPositiveId') }),
    catalog: object({ query: text, key: text, capture: one('newRow') })
  }, ['entity', 'ownership', 'minItems', 'maxItems', 'write', 'rowKey']))
}, ['key', 'fields'])
const query = object({
  permission: text, scope: text, operation: text, provider: text, columns: names,
  requiresCategory: object({ kind: text, code: text }),
  filters: map(object({ field: text, match: one('contains', 'equal'), trim: bool }, ['field', 'match'])),
  page: object({ first: positive, size: positive, maxSize: positive }),
  sort: array(object({ field: text, direction: one('asc', 'desc') }))
}, ['permission', 'scope', 'operation'])

const condition = { $ref: '#/definitions/condition' }
const predicates = {
  all: array(condition), any: array(condition), not: condition, role: text, policy: text,
  state: text, actorMatches: text, positiveDepartmentMatches: text, principal: text,
  permission: text, anyPermission: names, activeGroup: text
}
const input = { oneOf: [
  object({ project: one('aggregateInputs') }),
  object({ fields: map(object(field, ['type'])) })
] }
const action = object({
  label: text, operation: text, input: text, create: one(true), from: names,
  to: { oneOf: [text, object({ byOutcome: map(text) })] },
  guard: condition, checkGuardBeforeReplay: bool, requireNonBlank: names,
  set: map(one('actor.id', 'server.now', null))
}, ['label', 'operation', 'input', 'to'])
const execution = object({
  actor: text, actionPermission: one('actionKey'), existingRecordScope: text,
  serial: object({ rule: text, transaction: one('independent'), when: one('create') }),
  revision: object({ field: text, initial: positive, increment: positive, onCreate: one('omit'),
    onUpdate: one('required'), check: one('expectedVersionAndState') }),
  idempotency: object({ handler: text, header: text, pattern: text, key: names, operationPrefix: text,
    compare: names, replay: one('firstReceipt') }),
  transaction: object({ unit: one('oneAction'), lockOrder: names, atomic: names }),
  handlers: object({ byInput: map(text) }), receipt: names
}, ['actor', 'actionPermission', 'existingRecordScope', 'revision', 'idempotency', 'transaction', 'handlers', 'receipt'])
const audit = object({
  history: object({ documentType: text, frequency: one('perVersion'), order: one('versionAsc'), columns: names }),
  changes: object({ handler: text, module: text, businessKey: text, mode: one('changedOnly'),
    fields: names, rows: map(object({ fields: names })) }, ['handler', 'module', 'businessKey', 'mode', 'fields'])
})
const views = object({
  list: object({ query: text, filters: names, columns: names, createAction: text, rowActions: text, inspect: text,
    stateTags: map(one('success', 'info', 'warning', 'danger', 'primary')) },
    ['query', 'columns', 'createAction', 'rowActions', 'inspect']),
  form: object({ create: text, update: text, load: text, saveLabel: text, summary: names, fields: names, trim: names,
    tables: map(object({ columns: names, optionLabel: names, initialRows: positive, controls: names },
      ['columns', 'initialRows', 'controls'])) }, ['create', 'update', 'load', 'summary', 'fields']),
  detail: object({ layout: one('form'), readOnly: one(true), optionalTimeline: text }, ['layout', 'readOnly']),
  dialogs: object({ byInput: map(one('confirm')), byAction: map(object({ prompt: text, trim: bool })) }, [])
})

export default {
  $schema: 'http://json-schema.org/draft-07/schema#',
  definitions: { condition: { ...object(predicates, []), minProperties: 1, maxProperties: 1 } },
  ...object({
    formatVersion: one('0.2'),
    application: object({ id: text, definitionVersion: text, label: text, root: text, scope: text }),
    entities: map(entity), queries: map(query),
    access: object({ permissionPrefix: text, roles: map(condition), policies: map(condition) }),
    lifecycle: object({ stateField: text, states: map(text), inputs: map(input), actions: map(action) }),
    execution, audit, views,
    extensions: {
      type: 'object', additionalProperties: { type: 'object' },
      properties: { assistant: object({ optional: one(true), context: text, permissions: names,
        availability: text, preview: text, correlation: text, apply: one('localDraftOnly') }) }
    }
  }, ['formatVersion', 'application', 'entities', 'queries', 'access', 'lifecycle', 'execution', 'audit', 'views'])
}
