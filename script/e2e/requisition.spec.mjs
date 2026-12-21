import { execFileSync } from 'node:child_process';
import { switchSQL } from '../definition/release-switch.mjs';
import { test, expect, button, login, dialog, request, row, visit } from './browser.mjs';

const api = '/erp/requisition';
const save = async (page, method, path) => request(page,'GET',api+'/list',() =>
  request(page,method,path,() => button(dialog(page),'保存草稿').click()));
async function select(page, name) {
  const input = dialog(page).locator('.el-select').last().getByRole('combobox');
  await dialog(page).locator('.el-select').last().click();
  await expect(input).toHaveAttribute('aria-expanded','true');
  const panel = await input.getAttribute('aria-controls');
  await page.locator('#' + panel).getByRole('option',{name:new RegExp(name)}).click();
  await expect(input).toHaveAttribute('aria-expanded','false');
}
async function action(page, code, id, label, command) {
  await button(row(page,code),label).click();
  const box = page.locator('.el-message-box:visible');
  if (command === 'reject') {
    await box.locator('input').fill('   ');
    await box.locator('.el-button--primary').click();
    await expect(box).toContainText('请输入驳回原因');
    await box.locator('input').fill('请补充');
  }
  if (command === 'approve') await box.locator('input').fill('用途已核对');
  await request(page,'GET',api+'/list',() => request(page,'POST',api+'/'+id+'/'+command,() =>
    box.locator('.el-button--primary').click()));
}
async function enter(page, user) {
  await login(page,'pilot_'+user,['requisition']);
  await visit(page,'requisition');
}

// Exercise validation with the same authenticated client, then let the original request proceed.
async function checkInvalidBodies(page, path, variants) {
  await page.route('**/dev-api'+path, async route => {
    const body = route.request().postDataJSON();
    for (const invalid of variants(body)) {
      const response = await route.fetch({postData:invalid});
      const result = await response.json();
      expect(result.code, JSON.stringify(invalid).slice(0,100)).not.toBe(200);
      expect(result.code).not.toBe(401);
      expect(result.code).not.toBe(403);
    }
    await route.continue();
  }, {times:1});
}

test('定义发布后办理旧单，回退后办理新版在途单', async ({page,context},info) => {
  const sql = input => execFileSync(process.env.PILOT_FIXTURE_MYSQL,
    ['--defaults-file='+process.env.PILOT_FIXTURE_CONFIG,'-N','-B','pilot'],{input,encoding:'utf8'}).trim();
  const revision = Number(sql("SELECT revision FROM erp_document_release WHERE document_type='requisition' AND active_version=1;"));
  await enter(page,'applicant');
  async function submit(version) {
    const reason = '定义'+version+'-'+info.project.name;
    await button(page,'新增申请').click();
    await dialog(page).getByPlaceholder('填写领用事由').fill(reason);
    await select(page,'打印纸');
    const list = await save(page,'POST',api);
    const doc = list.rows.find(d=>d.reason===reason);
    expect(doc.definitionVersion).toBe(version);
    await action(page,doc.documentNo,doc.id,'提交','submit');
    return doc;
  }
  const old = await submit(1);
  expect(sql(switchSQL(1,2,revision))).toBe('1');
  const reviewer = await context.browser().newPage({baseURL:info.project.use.baseURL});
  let next;
  try {
    next = await submit(2);
    await enter(reviewer,'approver');
    await button(row(reviewer,old.documentNo),'批准').click();
    await request(reviewer,'GET',api+'/list',()=>request(reviewer,'POST',api+'/'+old.id+'/approve',
      ()=>reviewer.locator('.el-message-box:visible .el-button--primary').click()));
  } finally {
    expect(sql(switchSQL(2,1,revision+1))).toBe('1');
  }
  expect(sql(switchSQL(1,2,revision))).toBe('0');
  await visit(reviewer,'requisition');
  await button(row(reviewer,next.documentNo),'批准并签注').click();
  const box = reviewer.locator('.el-message-box:visible');
  await box.locator('.el-button--primary').click();
  await expect(box).toContainText('请输入审批意见');
  await box.locator('input').fill('已复核');
  await request(reviewer,'GET',api+'/list',()=>request(reviewer,'POST',api+'/'+next.id+'/approve',
    ()=>box.locator('.el-button--primary').click()));
  await reviewer.context().close();
  await visit(page,'requisition');
  for (const doc of [old,next]) {
    await button(row(page,doc.documentNo),'查看').click();
    await expect(dialog(page)).toContainText('定义 v'+doc.definitionVersion);
    await expect(dialog(page).locator('.el-timeline-item')).toHaveCount(3);
    await expect(dialog(page)).toContainText('已批准');
    if (doc===next) await expect(dialog(page)).toContainText('已复核');
    await button(dialog(page),'关闭').click();
  }
});

test('领用助手 · 单位追问、连续修改、撤销、保存提交和批准', async ({page,context}, info) => {
  await enter(page,'applicant');
  await button(page,'新增申请').click();
  const form = dialog(page);
  async function preview(text) {
    await form.locator('.assistant textarea').fill(text);
    return request(page,'POST',api+'/assistant/preview',() => button(form,'预览填写').click());
  }
  const reason = '培训-' + info.project.name;
  const partial = await preview('一箱纸');
  expect(partial.issues[0].code).toBe('UNIT_MISMATCH');
  await expect(button(form,'保存草稿')).toBeDisabled();
  await button(form,'放弃预览').click();
  await preview('两包纸，红色签字笔三支');
  await button(form,'仅填入已识别项').click();
  await expect(form.locator('.assistant')).toContainText('红色签字笔三支');
  await expect(button(form,'保存草稿')).toBeDisabled();
  await button(form,'撤销上次采纳').click();
  await expect(button(form,'保存草稿')).toBeEnabled();
  const initial = await preview('事由：'+reason+'，领两包A4打印纸和十支黑色签字笔');
  expect(initial.status).toBe('READY');
  await button(form,'采纳修改').click();
  const quantities = form.locator('.el-input-number input');
  await expect(quantities.last()).toHaveValue('10');
  await preview('笔改成12支，再加三个文件夹');
  await button(form,'采纳修改').click();
  await expect(quantities).toHaveCount(3);
  await button(form,'撤销上次采纳').click();
  await expect(quantities).toHaveCount(2);
  await preview('笔再加两支');
  await button(form,'采纳修改').click();
  await expect(quantities.last()).toHaveValue('12');
  const list = await save(page,'POST',api);
  const {documentNo:code,id} = list.rows.find(doc => doc.reason === reason);
  await action(page,code,id,'提交','submit');
  const reviewer = await context.browser().newPage({baseURL:info.project.use.baseURL});
  try {
    await enter(reviewer,'approver');
    await action(reviewer,code,id,'批准','approve');
  } finally {
    await reviewer.context().close();
  }
  await visit(page,'requisition');
  await expect(row(page,code)).toContainText('已批准');
  await button(row(page,code),'查看').click();
  await expect(form.locator('.assistant')).toHaveCount(0);
  await expect(form.locator('.el-timeline-item')).toHaveCount(3);
});

test('物品领用 · 明细增删排序、编辑、撤回、驳回重提、批准与审计', async ({page,context}, info) => {
  const reason = '用品-' + info.project.name;
  await enter(page,'applicant');
  await button(page,'新增申请').click();
  await dialog(page).getByPlaceholder('填写领用事由').fill(reason);
  await select(page,'打印纸');
  await button(dialog(page),'新增行').click();
  await select(page,'签字笔');
  await button(dialog(page),'上移').last().click();
  const lines = dialog(page).locator('tr.el-table__row');
  await expect(lines.first()).toContainText('P002 · 签字笔');
  await expect(lines.first()).toContainText('黑色');
  await expect(lines.last()).toContainText('P001 · A4打印纸');
  await checkInvalidBodies(page,api,body=>[
    ...[{reason:'   '},{reason:'字'.repeat(201)},{items:[]},{items:Array(101).fill(body.items[0])},
      {version:1},{status:'APPROVED'},{applicantId:123},{documentNo:'manual'}].map(change=>({...body,...change})),
    ...[{quantity:0},{quantity:1000001},{unit:'箱'}].map(change=>({...body,items:[{...body.items[0],...change}]}))
  ]);
  const list = await save(page,'POST',api);
  const {documentNo:code,id} = list.rows.find(doc => doc.reason === reason);
  expect(code).toMatch(/^LY\d{7}$/);
  // Exercise the generated query fields against the real list contract.
  const keyword = page.getByPlaceholder('输入申请单号');
  await keyword.fill('  ' + code + '  ');
  const found = await request(page,'GET',api+'/list',() => button(page,'查询').click());
  expect(found.rows.map(r => r.documentNo)).toEqual([code]);
  const state = page.locator('form.el-form--inline .el-select').first();
  await state.click();
  const filtered = await request(page,'GET',api+'/list',() => page.getByRole('option',{name:'已批准',exact:true}).click());
  expect(filtered.rows).toHaveLength(0);
  await request(page,'GET',api+'/list',() => button(page,'重置').click());
  await expect(keyword).toHaveValue('');
  await button(row(page,code),'编辑').click();
  await button(dialog(page),'删除').last().click();
  await dialog(page).locator('.el-input-number input').first().fill('8');
  await checkInvalidBodies(page,api+'/'+id,({version,...body})=>[body]);
  await save(page,'PUT',api+'/'+id);
  await checkInvalidBodies(page,api+'/'+id+'/submit',body=>[{...body,items:[]},{...body,status:'APPROVED'}]);
  await action(page,code,id,'提交','submit');
  await action(page,code,id,'撤回','withdraw');
  await action(page,code,id,'提交','submit');
  await expect(button(row(page,code),'编辑')).toHaveCount(0);
  const reviewer = await context.browser().newPage({baseURL:info.project.use.baseURL});
  try {
    await enter(reviewer,'approver');
    await expect(button(reviewer,'新增申请')).toHaveCount(0);
    await action(reviewer,code,id,'驳回','reject');
    await visit(page,'requisition');
    await action(page,code,id,'提交','submit');
    await visit(reviewer,'requisition');
    await action(reviewer,code,id,'批准','approve');
    await expect(row(reviewer,code)).toContainText('已批准');
  } finally {
    await reviewer.context().close();
  }
  await visit(page,'requisition');
  await button(row(page,code),'查看').click();
  await expect(dialog(page)).toContainText('请补充');
  await expect(dialog(page)).toContainText('用途已核对');
  await expect(dialog(page)).toContainText('第 8 版');
  await expect(dialog(page).locator('section button')).toHaveCount(0);
  await expect(dialog(page).locator('.el-input-number')).toHaveCount(0);
  await expect(dialog(page).locator('tr.el-table__row')).toHaveCount(1);
  await expect(dialog(page).locator('tr.el-table__row')).toContainText('8');
  await expect(dialog(page).locator('.el-timeline-item')).toHaveCount(8);
  await button(dialog(page),'关闭').click();
  await expect(button(row(page,code),'作废')).toHaveCount(0);
});

test('物品领用 · 保存后丢失响应，原请求号重试只建一单，随后作废', async ({page},info) => {
  const reason = '重试-' + info.project.name;
  await enter(page,'applicant');
  await button(page,'新增申请').click();
  await dialog(page).getByPlaceholder('填写领用事由').fill(reason);
  await select(page,'打印纸');
  let first;
  const keys = [];
  await page.route('**/dev-api/erp/requisition',async route => {
    keys.push(route.request().headers()['idempotency-key']);
    if (keys.length > 1) return route.continue();
    const results = await Promise.all(Array.from({length:20},async (_,index) => {
      const node = index % 2 ? 'B' : 'A';
      const response = await route.fetch({headers:{...route.request().headers(),'x-test-node':node}});
      if (process.env.PILOT_SECOND_PORT) expect(response.headers()['x-pilot-node']).toBe(node);
      const result = await response.json();
      expect(result.code,result.msg).toBe(200);
      return result.data;
    }));
    first = results[0];
    expect(results.every(item => item.id === first.id && item.version === first.version)).toBe(true);
    await route.abort('failed');
  });
  await button(dialog(page),'保存草稿').click();
  await expect.poll(() => first?.documentNo, {timeout:30000}).toBeTruthy();
  const list = await save(page,'POST',api);
  expect(keys).toEqual([expect.any(String),keys[0]]);
  expect(list.rows.filter(r => r.reason === reason).map(r => r.id)).toEqual([first.id]);
  await action(page,first.documentNo,first.id,'作废','void');
  await expect(row(page,first.documentNo)).toContainText('已作废');
});

test('物品领用 · 两个编辑页竞争同一版本，审计员只读', async ({page,context},info) => {
  const reason = '竞争-' + info.project.name;
  await enter(page,'applicant');
  await button(page,'新增申请').click();
  await dialog(page).getByPlaceholder('填写领用事由').fill(reason);
  await select(page,'打印纸');
  const list = await save(page,'POST',api);
  const {id,documentNo} = list.rows.find(d => d.reason === reason);
  const other = await context.newPage();
  await visit(other,'requisition');
  for (const tab of [page,other]) {
    await button(row(tab,documentNo),'编辑').click();
    const quantity = dialog(tab).locator('.el-input-number input').first();
    await quantity.fill(tab === page ? '6' : '9');
    await quantity.blur();
  }
  await save(page,'PUT',api+'/'+id);
  const response = other.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith(api+'/'+id));
  await button(dialog(other),'保存草稿').click();
  const result = await (await response).json();
  expect(result.code).not.toBe(200);
  expect(result.msg).toContain('版本冲突');
  await expect(dialog(other).locator('.el-input-number input').first()).toHaveValue('9');
  await button(dialog(other),'重新读取').click();
  await request(other, 'GET', api+'/'+id, () => other.locator('.el-message-box:visible .el-button--primary').click());
  await expect(dialog(other).locator('.el-input-number input').first()).toHaveValue('6');
  await other.close();

  const observer = await context.browser().newPage({baseURL:info.project.use.baseURL});
  try {
    await enter(observer,'observer');
    await expect(button(observer,'新增申请')).toHaveCount(0);
    await expect(row(observer,documentNo).getByRole('button')).toHaveCount(1);
    await button(row(observer,documentNo),'查看').click();
    await expect(dialog(observer).locator('tr.el-table__row')).toContainText('6');
    await expect(dialog(observer).locator('.el-timeline-item')).toHaveCount(2);
  } finally {
    await observer.context().close();
  }
});
