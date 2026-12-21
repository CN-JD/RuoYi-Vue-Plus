import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {plan,inspect} from './impact.mjs';
import {hash,migrations,client,boundary} from './rules.mjs';
import {keys,modules} from './registry.mjs';

test('Java, Vue and contracts select direct modules plus audit without unrelated consumers', () => {
  const paths = ['backend/ruoyi-modules/ruoyi-system/src/main/java/org/dromara/system/usergroup/service/A.java',
    'ui/src/views/system/category/index.vue','backend/openapi/system/serial/openapi.json'];
  for (const [i,key] of ['userGroup','category','serial'].entries()) {
    const result = plan([paths[i]]);
    assert.deepEqual(result.direct,[key]);
    assert.deepEqual(result.selected,keys.filter(k=>modules.find(m=>m.key===k).template!=='document' || modules.find(m=>m.key===k).dependsOn.includes(key)));
    assert.ok(result.reasons.some(([,reason]) => reason === 'consumer requisition'));
    assert.equal(result.full,false);
  }
});

test('shared changes, templates, unknown paths and empty sets cannot skip coverage', () => {
  assert.deepEqual(plan(['ui/src/api/system/dataChange/index.ts']).selected,keys);
  assert.equal(plan(['backend/ruoyi-modules/ruoyi-gen/a']).templates,true);
  assert.equal(plan(['ui/src/views/system/serial/a','backend/pom.xml']).full,true);
  assert.equal(plan([]).full,true);
  assert.equal(plan(['backend/script/e2e/cluster.spec.mjs']).browsers,'matrix');
});

test('five pilot tasks route to applicable skills and verification levels', () => {
  const scenarios = [
    ['ui/src/views/system/userGroup/index.vue',['ruoyi-vue','ruoyi-permissions'],'e2e'],
    ['backend/openapi/system/serial/openapi.json',['ruoyi-api'],'e2e'],
    ['backend/ruoyi-modules/ruoyi-system/src/main/java/org/dromara/system/category/controller/CategoryController.java',['ruoyi-java','ruoyi-api'],'e2e'],
    ['ui/src/api/system/dataChange/index.ts',['ruoyi-vue','ruoyi-api'],'e2e'],
    ['backend/script/sql/update/V1.sql',['ruoyi-sql'],'e2e'],
    ['ui/src/views/erp/requisition/index.vue',['ruoyi-document','ruoyi-state','ruoyi-concurrency','ruoyi-idempotency'],'matrix'],
    ['backend/ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp/support/DocumentRequests.java',['ruoyi-java','ruoyi-idempotency'],'matrix'],
    ['backend/ruoyi-api/src/main/java/org/dromara/system/api/ChangeRecorder.java',['ruoyi-api','ruoyi-document'],'matrix'],
    ['backend/docs/agent/examples/requisition.definition.json',['ruoyi-document'],'matrix'],
    ['backend/script/definition/registration.mjs',['ruoyi-document'],'matrix'],
    ['backend/script/ci/pair.ps1',['ruoyi-regression'],'matrix']
  ];
  for (const [path,expected,coverage] of scenarios) {
    const result = plan([path]);
    for (const skill of expected) assert.ok(result.skills.includes(skill),path + ' needs ' + skill);
    assert.equal(result.browsers,coverage);
  }
});

test('base comparison includes committed, staged, modified and untracked files with spaces', t => {
  const root = mkdtempSync(join(tmpdir(),'impact-'));
  t.after(() => rmSync(root,{force:true,recursive:true}));
  const git = (...args) => execFileSync('git',['-c','user.name=CI','-c','user.email=test@example.invalid',
    '-c','commit.gpgsign=false',...args],{cwd:root,stdio:'pipe'});
  const write = (path,value='base') => writeFileSync(join(root,path),value);
  git('init','-q');
  write('a'); write('b'); git('add','a','b'); git('commit','-qm','base'); git('tag','base');
  git('mv','a','a file'); git('commit','-qm','rename');
  write('b','edited'); write('staged'); git('add','staged'); write('新文件');
  assert.deepEqual(inspect(root,'base').files,['a','a file','b','staged','新文件']);
  assert.deepEqual(inspect(root).files,['b','staged','新文件']);
  assert.throws(() => inspect(root,'invalid-ref'));
});

test('released migrations are immutable and every versioned file must be registered', () => {
  const name = 'V1.sql';
  const frozen = {[name]:hash('old')};
  migrations([name],[name],frozen,() => 'old');
  assert.throws(() => migrations([name],[name],frozen,() => 'changed'),/Released SQL/);
  assert.throws(() => migrations([name,'V2.sql'],[name],frozen,() => 'old'),/Unregistered/);
  assert.throws(() => migrations([],[],frozen,() => ''),/order changed/);
});

test('controller cannot import a mapper and dependencies must use declared service interfaces', () => {
  const feature = modules.find(m => m.key === 'serial');
  const check = dep => boundary('RuleController.java','package org.dromara.system.serial.controller;\nimport org.dromara.system.' + dep + ';',feature,modules);
  check('datachange.service.IDataChangeService');
  assert.throws(() => check('serial.mapper.SerialRuleMapper'),/bypasses/);
  assert.throws(() => check('category.service.ICategoryService'),/Undeclared/);
});

test('reject manual transport or unauthorized actions on audit page', () => {
  const check = extra => client(modules.find(m => m.key === 'dataChange'),"export {list} from './generated/api'",
    "import {list} from '@/api/system/dataChange';" + extra,new Set(['system:dataChange:list']));
  check('');
  assert.throws(() => check("import request from '@/utils/request'"),/Direct request/);
  assert.throws(() => check('v-hasPermi="[\'system:dataChange:add\']"'),/Unknown permission/);
});
