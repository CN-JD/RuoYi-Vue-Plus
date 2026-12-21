import assert from 'node:assert/strict'
import {read as parse} from './check.mjs'
import {checkStorage} from './storage.mjs'

const json=value=>JSON.stringify(value,null,2)+'\n'
const registryPath='script/baseline/modules.json'
const models='ruoyi-modules/ruoyi-erp/src/main/resources/models/'
const examples='docs/agent/examples/'

function source(read,path) {
  const errors=[]
  const value=parse(read(path),()=>true,path,errors)
  assert.deepEqual(errors,[],path+': '+JSON.stringify(errors))
  return value
}

// Expand only the supported single-collection document adapter. Physical exceptions
// belong to the reviewed source, never to request data or the independent contract.
export function expand(feature,definition,contract) {
  const {storage,...d}=structuredClone(definition)
  assert.ok(storage && typeof storage==='object')
  const {table,detailTable,foreignKey,managed={},columns={},external,...unknown}=storage
  assert.deepEqual(unknown,{})
  const {key}=feature
  assert.equal(d.application.id,'erp.'+key)
  const root=d.application.root
  const links=Object.entries(d.entities[root].collections)
  assert.equal(links.length,1,'Native adapter required for multiple collections')
  const [[collection]]=links
  for(const section of [managed,columns,...Object.values(columns)])
    assert.ok(section && typeof section==='object' && !Array.isArray(section),'Invalid storage overrides')
  for(const k of [...Object.keys(managed),...Object.keys(columns)])
    assert.ok(Object.hasOwn(d.entities,k),'Unknown storage entity '+k)
  const entities={}
  for(const [name,model] of Object.entries(d.entities)) {
    const overrides=columns[name] ?? {}
    const fields=Object.entries(model.fields).filter(([,field])=>!field.transient)
    const mapping=Object.fromEntries(fields.map(([field])=>[field,field.replace(/[A-Z]/g,c=>'_'+c.toLowerCase())]))
    for(const [field,column] of Object.entries(overrides)) {
      assert.ok(Object.hasOwn(mapping,field),'Unknown or transient column '+field)
      mapping[field]=column
    }
    entities[name]={table:name===root?table:detailTable,columns:mapping}
    if(managed[name]) entities[name].managed=managed[name]
  }
  const physical={applicationId:d.application.id,entities,collections:{[collection]:{foreignKey}},external}
  assert.ok(!Object.hasOwn(d.access,'permissionPrefix'),'Permission prefix is derived')
  d.access={permissionPrefix:'erp:'+key+':',...d.access}
  const {form,list,detail}=d.views
  assert.equal(list.query,'list')
  assert.equal(new Set([list.query,form.load,detail.optionalTimeline]).size,3,'Overlapping query permissions')
  for(const [name,q] of Object.entries(d.queries)) {
    const permission=name===form.load?'query':name===detail.optionalTimeline?'history':
      name===list.query || q.scope==='catalog'?'list':undefined
    assert.ok(permission && !Object.hasOwn(q,'permission'),'Unsupported or conflicting query permission '+name)
    d.queries[name]={permission,...q}
  }
  assert.deepEqual(checkStorage(json(d),contract,json(physical)),[])
  assert.equal(form.create,'add')
  assert.equal(form.update,'edit')
  const actions=Object.keys(d.lifecycle.actions).filter(a=>a!==form.create && a!==form.update)
  for(const action of actions) assert.ok(!['audit','list','query','history','remove'].includes(action),'Reserved permission '+action)
  const module={key,module:'erp',model:feature.model,table,template:'document',route:'/erp/'+key,
    shared:false,dependsOn:feature.dependsOn,paged:true,readOnly:false,removable:false,detailTable,foreignKey,actions}
  return {module,d,physical}
}

export function registration(read,exists,selected) {
  const input=source(read,'script/baseline/modules.source.json')
  assert.deepEqual(Object.keys(input).sort(),['migrations','modules','version'])
  assert.equal(new Set(input.modules.map(m=>m.key)).size,input.modules.length,'Duplicate module')
  const migrations=[],install=[],owners=new Map(),files={}
  for(const item of input.migrations) {
    const {file,owner,install:replacement,...unknown}=typeof item==='string'?{file:item}:item
    assert.deepEqual(unknown,{})
    assert.match(file,/^V\d{8}_\d{3}__[a-z0-9_]+\.sql$/)
    assert.ok(exists('script/sql/update/'+file) && file.slice(0,13)>(migrations.at(-1)??'').slice(0,13),'Missing or unordered migration '+file)
    migrations.push(file)
    const paths=replacement??['update/'+file]
    assert.ok(Array.isArray(paths))
    for(const path of paths) {
      assert.match(path,/^(install|update)\/[A-Za-z0-9_]+\.sql$/)
      assert.ok(exists('script/sql/'+path) && !install.includes(path),'Missing or duplicate install '+path)
      install.push(path)
    }
    if(owner!==undefined) {
      assert.ok(typeof owner==='string' && owner && paths.length,'Missing module install '+owner)
      const initial=owners.get(owner)
      if(initial) {
        assert.equal(replacement,undefined,'Module patches use the same SQL on both paths')
        initial.patches??=[]
        initial.patches.push(file)
      } else owners.set(owner,{migration:file,...(replacement?{install:paths.at(-1)}:{})})
    }
  }
  const selectedModules=input.modules.filter(f=>!selected || f.key===selected)
  if(selected) assert.equal(selectedModules.length,1,'Unknown module')
  const modules=selectedModules.map(feature=>{
    if(feature.template!=='document') return feature
    const {key,model,template,dependsOn,...unknown}=feature
    assert.deepEqual(unknown,{})
    assert.match(key,/^[a-z][A-Za-z0-9_]*$/)
    assert.ok(owners.has(key),'Missing migration for '+key)
    assert.notEqual(exists(models+key+'.definition.json'),exists(examples+key+'.definition.json'),'Expected one definition for '+key)
    const prefix=(exists(models+key+'.definition.json')?models:examples)+key+'.'
    const {module,d,physical}=expand(feature,source(read,prefix+'definition.json'),read(prefix+'contract.json'))
    files[prefix+'application.json']=json(d)
    files[prefix+'storage.json']=json(physical)
    Object.assign(module,owners.get(key))
    owners.delete(key)
    return module
  })
  for(const owner of owners.keys())
    assert.ok(selected && input.modules.some(f=>f.key===owner && f.template==='document'),'Unknown migration owner')
  const registry={version:input.version,migrations,install,modules}
  if(!selected) files[registryPath]=json(registry)
  return {registry,files}
}
