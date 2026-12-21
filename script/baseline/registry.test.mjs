import assert from 'node:assert/strict';
import {test} from 'node:test';
import {keys, registry} from './registry.mjs';
import {copyFileSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, mkdtempSync, rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('all five reference modules remain registered', () => {
  for (const key of ['serial','category','userGroup','dataChange','requisition']) assert.ok(keys.includes(key), key);
});

test('registered tables and menus have a migration', () => {
  const sql = registry.migrations.map(name => readFileSync('script/sql/update/' + name, 'utf8')).join('\n');
  for (const {table, key, module = 'system'} of registry.modules) {
    assert.match(sql, new RegExp('create\\s+table\\s+(?:if not exists\\s+)?[^a-z]*' + table + '\\b', 'i'));
    assert.ok(sql.includes("'" + module + "/" + key + "/index'"), key);
  }
});

test('project skills have matching metadata, task links and reachable references', () => {
  const index = readFileSync('AI-BASELINE.md','utf8');
  for (const name of readdirSync('.codex/skills').filter(n => n.startsWith('ruoyi-'))) {
    const dir = join('.codex/skills', name);
    const skill = readFileSync(join(dir, 'SKILL.md'), 'utf8').replaceAll('\r','');
    assert.ok(index.includes('.codex/skills/' + name + '/SKILL.md'), name);
    assert.ok(skill.startsWith('---\nname: ' + name + '\ndescription: '), name);
    assert.ok(readFileSync(join(dir,'agents/openai.yaml'),'utf8').includes('$' + name), name);
    for (const [,ref] of skill.matchAll(/\]\(([^)#]+\.md)(?:#[^)]*)?\)/g)) {
      assert.ok(statSync(join(dir,ref)).isFile(),ref);
    }
  }
});

test('incompatible frontend version fails before generation', t => {
  const ui = mkdtempSync(join(tmpdir(),'baseline-version-'));
  t.after(() => rmSync(ui, {recursive:true,force:true}));
  writeFileSync(join(ui,'.ai-baseline-version'),'0.0.0');
  assert.throws(() => execFileSync(process.execPath,['script/baseline/check.mjs',ui],{stdio:'pipe'}), /version mismatch/);
});

test('registration rejects duplicate identifiers, reserved scopes and out-of-order migrations', t => {
  const root = mkdtempSync(join(tmpdir(),'registry-'));
  t.after(() => rmSync(root, {recursive:true,force:true}));
  for (const file of ['check.mjs','registry.mjs']) copyFileSync('script/baseline/' + file, join(root,file));

  // Reuse the real files for the first module. Reject the second before reading any new path.
  const first = {...registry.modules[0], dependsOn:[]};
  writeFileSync(join(root,'.ai-baseline-version'),registry.version);
  for (const [dir, file] of [['views','index.vue'], ['api','index.ts']]) {
    const folder = join(root,'src',dir,'system',first.key);
    mkdirSync(folder,{recursive:true});
    writeFileSync(join(folder,file),'');
  }
  const run = data => {
    writeFileSync(join(root,'modules.json'),JSON.stringify(data));
    execFileSync(process.execPath,[join(root,'check.mjs'),root,'all'],{stdio:'pipe'});
  };
  run({...registry, modules:[first]});
  assert.throws(() => run({...registry, modules:[{...first,dependsOn:['missing']}]}), /Invalid dependency/);
  assert.throws(() => run({...registry, modules:[first,first]}), /Duplicate or reserved/);
  assert.throws(() => run({...registry, modules:[{...first,key:'all'}]}), /Duplicate or reserved/);
  assert.throws(() => run({...registry, migrations:[...registry.migrations].reverse()}), /unordered migration/);
});
test('fresh install has one shared document layer before independently selectable modules', () => {
  const paths = registry.install;
  assert.equal(new Set(paths).size, paths.length);
  const shared = paths.indexOf('install/document.sql');
  assert.ok(shared >= 0);
  const sql = paths.map(path => readFileSync('script/sql/' + path, 'utf8'));
  for (const table of ['erp_document_history','erp_idempotency','erp_document_release']) {
    assert.ok(sql[shared].includes('CREATE TABLE ' + table + ' ('));
    assert.equal(sql.filter(text => text.includes('CREATE TABLE ' + table + ' (')).length, 1);
  }
  for (const item of registry.modules.filter(m => m.template === 'document')) {
    const index = paths.indexOf(item.install ?? 'update/' + item.migration);
    assert.ok(index > shared, item.key);
    assert.ok(sql[index].includes('CREATE TABLE ' + item.table + ' ('));
    assert.ok(!sql[shared].includes(item.table), item.key);
  }
});
