import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {registry} from './registry.mjs';
import {render} from '../openapi/render.mjs';

const read = path => readFileSync(path,'utf8').replaceAll('\r\n','\n');
export const hash = text => createHash('sha256').update(text).digest('hex');

export function migrations(files, registered, frozen, get) {
  assert.deepEqual(files.filter(f => /^V.*\.sql$/i.test(f)).sort(), registered, 'Unregistered or missing migration');
  assert.deepEqual(registered.slice(0,Object.keys(frozen).length), Object.keys(frozen), 'Released SQL order changed');
  for (const [name, sum] of Object.entries(frozen)) {
    assert.equal(hash(get(name)), sum, 'Released SQL changed ' + name);
  }
}

export function boundary(path, source, feature, modules) {
  const pkg = 'org.dromara.' + (feature.module ?? 'system') + '.' + feature.key.toLowerCase();
  const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,'');
  assert.ok(code.includes('package ' + pkg + '.'), 'Package mismatch ' + path);
  if (path.endsWith('Controller.java')) {
    assert.doesNotMatch(code, /\.(mapper|service\.impl)\./, 'Controller bypasses service ' + path);
  }
  for (const other of modules) {
    if (feature.key === other.key) continue;
    const prefix = 'org.dromara.' + (other.module ?? 'system') + '.' + other.key.toLowerCase() + '.';
    for (const line of code.split('\n').filter(line => line.includes(prefix))) {
      assert.ok(feature.dependsOn.includes(other.key) && line.includes(prefix + 'service.I'),
        'Undeclared or internal dependency ' + path + ' -> ' + other.key);
    }
  }
}

export function client(feature, adapter, page, permissions) {
  const {key,readOnly,removable,module = 'system'} = feature;
  assert.match(adapter, /from\s*['"]\.\/generated\/api['"]/, 'Missing generated API ' + key);
  assert.ok(page.includes('@/api/' + module + '/' + key + "'") || page.includes('@/api/' + module + '/' + key + '"'), 'Missing adapter ' + key);
  const imports = (adapter + '\n' + page).replace(/import\s*\{\s*isHandledRequestError\s*\}\s*from\s*['"]@\/utils\/request['"]/g,'');
  assert.ok(!/['"](?:@\/utils\/request|axios)['"]/.test(imports), 'Direct request ' + key);
  assert.doesNotMatch(page, /\/generated\//, 'Page bypasses adapter ' + key);
  const buttons = new Set();
  for (const [,value] of page.matchAll(/v-hasPermi\s*=\s*"([^"]+)"/g)) {
    for (const grant of value.match(/(?:system|erp):\w+:\w+/g) ?? []) buttons.add(grant);
  }
  if (feature.template === 'document') {
    for (const action of feature.actions) {
      const grant = module + ':' + key + ':' + action;
      assert.ok(permissions.has(grant),'Missing document grant ' + grant);
      assert.ok(adapter.includes(action + feature.model),'Missing adapter action ' + action);
    }
  }
  for (const grant of buttons) assert.ok(permissions.has(grant), 'Unknown permission ' + grant);
  for (const action of ['add','edit','remove']) {
    const grant = module + ':' + key + ':' + action;
    const expected = !readOnly && (action !== 'remove' || removable);
    assert.equal(permissions.has(grant),expected,'Controller grant ' + grant);
    if (feature.template === 'document' && action === 'edit') {
      assert.ok(page.includes('allowedActions'), 'Server actions required');
      continue;
    }
    assert.equal(buttons.has(grant),expected,'Page grant ' + grant);
  }
}

export function review(ui) {
  const sql = 'script/sql/update';
  const frozen = JSON.parse(read('script/baseline/released-sql.json'));
  migrations(readdirSync(sql), registry.migrations, frozen, name => read(join(sql,name)));
  const grants = new Set();
  for (const feature of registry.modules) {
    const module = feature.module ?? 'system';
    const dir = 'ruoyi-modules/ruoyi-' + module + '/src/main/java/org/dromara/' + module + '/' + feature.key.toLowerCase();
    for (const relative of readdirSync(dir,{recursive:true}).filter(p => p.endsWith('.java'))) {
      const path = join(dir,relative);
      const source = read(path);
      boundary(path,source,feature,registry.modules);
      if (path.endsWith('Controller.java')) {
        for (const match of source.matchAll(/@SaCheckPermission\(\s*"((?:system|erp):\w+:\w+)"/g)) grants.add(match[1]);
      }
    }
  }
  for (const feature of registry.modules) {
    const key = feature.key;
    const module = feature.module ?? 'system';
    const dir = join(ui,'src/api',module,key);
    client(feature,read(join(dir,'index.ts')),read(join(ui,'src/views',module,key,'index.vue')),grants);
    const base = join('openapi',module,key);
    const spec = read(join(base,'openapi.json'));
    if (feature.template === 'document') {
      const prefix = module + ':' + key + ':';
      const migration = [feature.migration,...(feature.patches ?? [])].map(name => read(join(sql,name))).join('\n');
      const menu = new Set([...migration.matchAll(/'((?:system|erp):\w+:\w+)'/g)]
        .map(match => match[1]).filter(grant => grant.startsWith(prefix)));
      const expected = new Set(['list','query','history','add','edit',...feature.actions].map(action => prefix + action));
      assert.deepEqual(new Set([...grants].filter(grant => grant.startsWith(prefix))),expected,'Document controller permissions ' + key);
      assert.deepEqual(menu,new Set([...expected,prefix + 'audit']),'Document menu permissions ' + key);
      const operations = JSON.parse(spec).paths;
      for (const [path, methods] of Object.entries(operations)) {
        for (const [verb,op] of Object.entries(methods)) {
          if (verb === 'get') continue;
          // Stateless extraction is the sole non-writing POST on a document.
          if (verb === 'post' && path === '/erp/requisition/assistant/preview' && op.operationId === 'previewRequisition') continue;
          assert.ok(op.parameters?.some(p => p.in === 'header' && p.name === 'Idempotency-Key' && p.required),
            'Missing idempotency header ' + op.operationId);
        }
      }
    }
    const hashes = {'openapi.json':hash(spec)};
    for (const [name,source] of Object.entries(render(JSON.parse(spec)))) {
      assert.ok(read(join(dir,'generated',name)) === source,'Client drift ' + key + '/' + name);
      hashes[name] = hash(source);
    }
    assert.deepEqual(JSON.parse(read(join(base,'sha256.json'))),hashes,'Contract hash mismatch ' + key);
  }
}
