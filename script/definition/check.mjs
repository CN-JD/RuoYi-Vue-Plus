import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import Ajv from 'ajv'
import jsonc from 'jsonc-parser'
import schema from './schema.mjs'
import { inspect } from './semantics.mjs'

const options = { allErrors: true, ownProperties: true, strict: true }
const ajv = new Ajv(options)
const structure = ajv.compile(schema)
const profile = ajv.compile({
  type: 'object', required: ['applicationId', 'root', 'sources'], additionalProperties: false,
  properties: {
    profile: { const: 'document' },
    applicationId: { type: 'string', minLength: 1 },
    root: { type: 'string', minLength: 1 },
    outcomes: { type: 'object', additionalProperties: {
      type: 'array', minItems: 1, uniqueItems: true, items: { type: 'string', minLength: 1 }
    } },
    collections: { type: 'object', additionalProperties: { type: 'string', minLength: 1 } },
    sources: { type: 'object', minProperties: 1, additionalProperties: {
      type: 'object', minProperties: 1, additionalProperties: { type: 'string', minLength: 1 }
    } }
  }
})
const escape = key => key.replaceAll('~', '~0').replaceAll('/', '~1')

export function read(raw, validate, file, errors) {
  const report = (code, path, message) => errors.push({ file, code, path, message })
  const syntax = []
  const tree = jsonc.parseTree(raw, syntax, { disallowComments: true })
  if (syntax.length) {
    for (const { error, offset } of syntax) report('JSON', '', jsonc.printParseErrorCode(error) + ' at offset ' + offset)
    return
  }

  // Compare decoded keys before JSON.parse discards earlier members.
  function visit(node, path) {
    if (node.type === 'object') {
      const keys = new Set()
      for (const { children: [key, child] } of node.children) {
        const next = path + '/' + escape(key.value)
        if (keys.has(key.value)) report('DUPLICATE', next, 'duplicate key at offset ' + key.offset)
        keys.add(key.value)
        visit(child, next)
      }
    } else if (node.type === 'array') {
      node.children.forEach((child, i) => visit(child, path + '/' + i))
    }
  }
  visit(tree, '')
  if (errors.length) return
  let data
  try { data = JSON.parse(raw) } catch (e) { report('JSON', '', e.message); return }
  if (validate(data)) return data
  for (const { keyword, instancePath, params, message } of validate.errors) {
    const key = params.missingProperty ?? params.additionalProperty ?? params.propertyName
    report('SCHEMA', instancePath + (key === undefined ? '' : '/' + escape(key)), keyword + ' ' + message)
  }
}

export function check(raw, trusted) {
  const errors = []
  const definition = read(raw, structure, 'definition', errors)
  if (!definition) return errors
  const contract = read(trusted, profile, 'contract', errors)
  // Keep trusted field ownership independent of the candidate application.
  if (contract?.profile === 'document') {
    const {root, sources, collections} = contract
    function protect(entity, defaults) {
      const fields = Object.hasOwn(sources, entity) ? sources[entity] : {}
      for (const [name, value] of Object.entries(defaults)) {
        if (Object.hasOwn(fields, name) && fields[name] !== value)
          errors.push({file:'contract', code:'PROTECTED', path:'/sources/'+escape(entity)+'/'+name, message:'expected '+value})
      }
      Object.defineProperty(sources, entity, {value:{...fields,...defaults}, enumerable:true, configurable:true})
    }
    protect(root, {id:'generated', status:'transition', version:'revision', allowedActions:'authorization'})
    for (const line of Object.values(collections ?? {})) protect(line, {id:'generated'})
  }
  if (contract) inspect(definition, contract, (code, path, message) =>
    errors.push({ file: 'definition', code, path, message }))
  return errors
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  try {
    if (args.length !== 2) throw Error('Usage: node check.mjs <application.json> <contract.json>')
    const errors = check(...args.map(file => readFileSync(file, 'utf8')))
    if (errors.length) {
      console.error(JSON.stringify(errors, null, 2))
      process.exitCode = 1
    } else console.log('OK', args[0])
  } catch (e) {
    console.error(e.message)
    process.exitCode = 2
  }
}
