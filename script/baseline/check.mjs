import assert from 'node:assert/strict';
import {readFileSync, statSync} from 'node:fs';
import {join} from 'node:path';
import {registry} from './registry.mjs';

const [, , ui, ...reserved] = process.argv;
assert.match(registry.version, /^\d+\.\d+\.\d+$/);
assert.equal(readFileSync(join(ui, '.ai-baseline-version'), 'utf8').trim(), registry.version, 'UI baseline version mismatch');
assert.ok(registry.modules.length && registry.migrations.length);
const seen = new Set(reserved);

function file(path) {
  assert.ok(statSync(path).isFile(), path);
}
let previous = '';
for (const migration of registry.migrations) {
  assert.match(migration, /^V\d{8}_\d{3}__[a-z0-9_]+\.sql$/);
  const version = migration.slice(0, 13);
  assert.ok(version > previous, 'Duplicate or unordered migration ' + migration);
  previous = version;
  file('script/sql/update/' + migration);
}
for (const {key, model, table, template, route, shared, module = "system", detailTable, migration, foreignKey, actions, dependsOn, paged, readOnly, removable} of registry.modules) {
  assert.match(key, /^[a-z][a-zA-Z0-9]*$/);
  assert.match(model, /^[A-Z][a-zA-Z0-9]*$/);
  assert.ok(['system','erp'].includes(module));
  const system = 'ruoyi-modules/ruoyi-' + module + '/src/';
  assert.match(table, module === 'system' ? /^sys_[a-z0-9_]+$/ : /^erp_[a-z0-9_]+$/);
  if (template === 'document') {
    assert.equal(module,'erp');
    assert.match(detailTable,/^erp_[a-z0-9_]+$/);
    assert.ok(registry.migrations.includes(migration));
    assert.match(foreignKey,/^[a-z_][a-z0-9_]+$/);
    assert.ok(Array.isArray(actions) && actions.length && new Set(actions).size === actions.length);
    for (const action of actions) {
      assert.match(action,/^[a-z][A-Za-z0-9]*$/);
      assert.ok(!['add','edit','list','history','query','audit','remove'].includes(action));
    }
    assert.ok(paged && !readOnly && !removable);
    file('script/sql/update/' + migration);
  }
  assert.ok(route.startsWith('/' + module + '/'));
  assert.match(route, /^\/(system|erp)\/(?:[a-zA-Z0-9]+\/)*[a-zA-Z0-9]+$/);
  assert.ok(['crud','tree','document'].includes(template));
  for (const flag of [shared, paged, readOnly, removable]) assert.equal(typeof flag, 'boolean', key);
  assert.ok(!(readOnly && removable), key);
  assert.ok(Array.isArray(dependsOn) && new Set(dependsOn).size === dependsOn.length, key);
  for (const dep of dependsOn) {
    assert.ok(dep !== key && registry.modules.some(item => item.key === dep), 'Invalid dependency ' + key + ' -> ' + dep);
  }
  for (const value of [key, 'model:' + model, table, route]) {
    assert.ok(!seen.has(value.toLowerCase()), 'Duplicate or reserved ' + value);
    seen.add(value.toLowerCase());
  }
  const pkg = '/java/org/dromara/' + module + '/' + key.toLowerCase() + '/';
  file('ruoyi-modules/ruoyi-system/src/' + 'test' + pkg + model + 'Test.java');
  file(system + 'main' + pkg + 'controller/' + model + 'Controller.java');
  for (const path of ['views/' + module + '/' + key + '/index.vue', 'api/' + module + '/' + key + '/index.ts']) {
    file(join(ui, 'src', path));
  }
}
console.log('Baseline', registry.version, registry.modules.map(item => item.key).join(', '));
