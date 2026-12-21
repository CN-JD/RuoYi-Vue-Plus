import {keys, modules} from '../baseline/registry.mjs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createRequire} from 'node:module';
import {appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {contract, render} from './render.mjs';
import {sync} from './sync.mjs';

const ts = createRequire(resolve(process.argv[2] || '../plus-ui', 'package.json'))('typescript');
const source = JSON.parse(readFileSync('ruoyi-modules/ruoyi-system/target/openapi.json'));

function sandbox(t) {
  const root = mkdtempSync(join(tmpdir(), 'pilot-api-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const run = (action, doc = source) => sync(action, doc, root, keys, root);
  run('generate');
  return {root, run};
}

test('repeatable across parameter order and Windows line endings', t => {
  const {root, run} = sandbox(t);
  const copy = structuredClone(source);
  copy.paths['/system/serial/list'].get.parameters.reverse();
  const file = join(root, 'src/api/system/serial/generated/types.ts');
  writeFileSync(file, readFileSync(file, 'utf8').replaceAll('\n', '\r\n'));
  assert.deepEqual(run('generate', copy), []);
  assert.deepEqual(run('verify'), []);
});

test('diff reports changed constraints, removed routes and fields without updating baseline', t => {
  const {run} = sandbox(t);
  const copy = structuredClone(source);
  copy.components.schemas.SerialRuleBo.properties.width.maximum = 10;
  delete copy.paths['/system/serial/preview'];
  delete copy.components.schemas.SerialRuleVo.properties.lastPeriod;
  assert.throws(() => run('diff', copy), error =>
    ['width.maximum  15 -> 10', '/system/serial/preview', 'lastPeriod'].every(s => error.message.includes(s)));
  assert.deepEqual(run('verify'), []);
  run('generate', copy);
  assert.deepEqual(run('verify', copy), []);
});

test('manual edits with intact header block the whole batch and leave candidates', t => {
  const {root, run} = sandbox(t);
  const copy = structuredClone(source);
  copy.paths['/system/serial/list'].get.operationId = 'renamed';
  const file = join(root, 'src/api/system/dataChange/generated/api.ts');
  appendFileSync(file, '// custom');
  assert.throws(() => run('generate', copy), /CONFLICT/);
  assert.match(readFileSync(file, 'utf8'), /custom$/);
  assert.doesNotMatch(readFileSync(join(root, 'src/api/system/serial/generated/api.ts'), 'utf8'), /renamed/);
  assert.match(readFileSync(join(root, 'ruoyi-modules/ruoyi-system/target/openapi-report/serial/api.ts'), 'utf8'), /renamed/);
});

test('unmanaged files and baseline edits are protected', t => {
  const {root, run} = sandbox(t);
  appendFileSync(join(root, 'openapi/system/category/openapi.json'), ' ');
  rmSync(join(root, 'openapi/system/serial/sha256.json'));
  assert.throws(() => run('generate'), /CONFLICT .*serial.*api.ts[\s\S]+CONFLICT .*category.*openapi.json/);
});

test('unsupported schema and missing references fail closed', () => {
  const doc = contract(source, 'category');
  doc.components.schemas.CategoryBo.properties.name = {oneOf: []};
  assert.throws(() => render(doc), /Unsupported/);
  delete doc.components.schemas.CategoryBo;
  assert.throws(() => contract(doc, 'category'), /Missing schema/);
});

test('wire types retain nullability, enums and long precision', () => {
  const types = key => render(contract(source, key))['types.ts'];
  assert.match(types('category'), /parentCode\?: string \| null;/);
  assert.match(types('serial'), /cycle: 'DAY' \| 'MONTH' \| 'NONE' \| 'YEAR';/);
  assert.match(types('serial'), /initialValue: number;/);
  assert.match(types('userGroup'), /userIds: \(number \| string\)\[\];/);
});

for (const {key, model: name, paged, readOnly, removable, module = "system", template, actions} of modules) {
  test(key + ' request mapping', () => {
    const api = {};
    const code = render(contract(source, key))['api.ts'];
    const js = ts.transpileModule(code, {compilerOptions: {module: ts.ModuleKind.CommonJS}}).outputText;
    const mock = module => {
      assert.equal(module, '@/utils/request');
      return {__esModule: true, default: options => options};
    };
    new Function('exports', 'require', js)(api, mock);
    const url = '/' + module + '/' + key;
    const params = {pageNum: 2};
    const data = {code: 'DEMO'};
    const list = contract(source,key).paths[url+'/list'].get.operationId;
    assert.deepEqual(api[list](params), {url: url + '/list', method: 'get', ...(paged ? {params} : {})});
    if (template === 'document') {
      if (key === 'requisition') {
        const signal = new AbortController().signal;
        assert.deepEqual(api.previewRequisition(data,signal),{url:url+'/assistant/preview',method:'post',headers:{repeatSubmit:false},data,signal});
      }
      const headers = {'Idempotency-Key':'key',repeatSubmit:false};
      assert.deepEqual(api['add'+name]('key',data),{url,method:'post',headers,data});
      assert.deepEqual(api['edit'+name]('42','key',data),{url:url+'/42',method:'put',headers,data});
      for (const action of actions) {
        assert.deepEqual(api[action+name]('42','key',data),{url:url+'/42/'+action,method:'post',headers,data});
      }
      return;
    }
    if (readOnly) return assert.deepEqual(Object.keys(api), ['list' + name]);
    assert.deepEqual(api['add' + name](data), {url, method: 'post', data});
    assert.deepEqual(api['edit' + name](data), {url, method: 'put', data});
    if (key === 'serial') {
      assert.deepEqual(api.previewSerialRule(data), {url: url + '/preview', method: 'post', data});
    }
    assert.equal(Boolean(api['remove' + name]), removable);
    if (removable) {
      assert.deepEqual(api['remove' + name]('a/b #'), {url: url + '/a%2Fb%20%23', method: 'delete'});
    }
  });
}
