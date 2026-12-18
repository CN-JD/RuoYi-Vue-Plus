import assert from 'node:assert/strict';
import {readFileSync, statSync} from 'node:fs';
import {join} from 'node:path';
import {registry} from './registry.mjs';

const [, , ui, ...reserved] = process.argv;
assert.match(registry.version, /^\d+\.\d+\.\d+$/);
assert.equal(readFileSync(join(ui, '.ai-baseline-version'), 'utf8').trim(), registry.version, 'UI baseline version mismatch');
assert.ok(registry.modules.length && registry.migrations.length);
const seen = new Set(reserved);
const system = 'ruoyi-modules/ruoyi-system/src/';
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
for (const {key, model, table, template, route, shared, dependsOn, paged, readOnly, removable} of registry.modules) {
  assert.match(key, /^[a-z][a-zA-Z0-9]*$/);
  assert.match(model, /^[A-Z][a-zA-Z0-9]*$/);
  assert.match(table, /^sys_[a-z0-9_]+$/);
  assert.match(route, /^\/system\/(?:[a-zA-Z0-9]+\/)*[a-zA-Z0-9]+$/);
  assert.ok(['crud','tree'].includes(template));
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
  const pkg = '/java/org/dromara/system/' + key.toLowerCase() + '/';
  file(system + 'test' + pkg + model + 'Test.java');
  file(system + 'main' + pkg + 'controller/' + model + 'Controller.java');
  for (const path of ['views/system/' + key + '/index.vue', 'api/system/' + key + '/index.ts']) {
    file(join(ui, 'src', path));
  }
}
console.log('Baseline', registry.version, registry.modules.map(item => item.key).join(', '));
