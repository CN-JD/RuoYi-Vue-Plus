import { keys } from '../baseline/registry.mjs';
import { test, expect, login, request, button, dialog, field, row, save, visit } from './browser.mjs';

test.beforeEach(async ({ page }) => {
  await login(page, 'admin', keys);
});

async function identify(page, name, code) {
  await field(page, '名称').fill(name);
  await field(page, '编码').fill(code);
}

async function remove(page, key, code) {
  const path = '/system/' + key;
  await button(row(page, code), '删除').click();
  await request(page, 'GET', path + '/list', () =>
    request(page, 'DELETE', path + '/' + code, () => button(page.locator('.el-message-box'), '确定').click()));
  await expect(row(page, code)).toHaveCount(0);
}

async function createRule(page, code) {
  await visit(page, 'serial');
  await button(page, '新增规则').click();
  await identify(page, '销售单', code);
  await field(page, '固定前缀').fill('SO');
  const sample = await request(page, 'POST', '/system/serial/preview', () =>
    button(dialog(page), '预览（不占号）').click());
  expect(sample).toMatch(/^SO\d{8}0001$/);
  await expect(dialog(page)).toContainText(sample);
  const result = await save(page, 'serial');
  expect(result.rows.find(item => item.code === code).issuedValue ?? null).toBeNull();
  await expect(row(page, code)).toContainText('销售单');
  await button(row(page, code), '编辑').click();
  await field(page, '名称').fill('销售订单');
  await save(page, 'serial', 'PUT');
  await expect(row(page, code)).toContainText('销售订单');
}

test('流水号管理 · 预览不占号、新增、编辑与查询', async ({page}, { project }) => {
  const serialCode = 'E2E_SERIAL_' + project.name.toUpperCase();
  await createRule(page, serialCode);
  await request(page, 'GET', '/system/serial/list', () => page.reload());
  await page.getByPlaceholder('编码或名称').fill(serialCode);
  const result = await request(page, 'GET', '/system/serial/list', () => button(page, '查询').click());
  expect(result.rows.map(item => item.code)).toEqual([serialCode]);
  await expect(row(page, serialCode)).toContainText('销售订单');
});

test('统一分类 · 父子层级、编辑与删除', async ({page}, { project }) => {
  const rootCode = 'E2E_ROOT_' + project.name.toUpperCase();
  const childCode = 'E2E_CHILD_' + project.name.toUpperCase();
  await visit(page, 'category');
  await button(page, '新增分类').click();
  await identify(page, '文档', rootCode);
  const kind = dialog(page).locator('.el-select').first().locator('input').first();
  await kind.fill('DOC');
  await page.getByRole('option', {name: 'DOC', exact: true}).click();
  await save(page, 'category');
  await button(row(page, rootCode), '新增下级').click();
  await identify(page, '合同', childCode);
  const items = await save(page, 'category');
  expect(items.find(item => item.code === childCode).parentCode).toBe(rootCode);
  await button(row(page, childCode), '编辑').click();
  await field(page, '名称').fill('销售合同');
  await save(page, 'category', 'PUT');
  await page.reload();
  await expect(row(page, childCode)).toContainText('销售合同');
  await remove(page, 'category', childCode);
  await remove(page, 'category', rootCode);
});

test('用户组 · 选择成员、回读长整型 ID、停用与删除', async ({page}, { project }) => {
  const groupCode = 'E2E_GROUP_' + project.name.toUpperCase();
  await visit(page, 'userGroup');
  await button(page, '新增用户组').click();
  await identify(page, '销售组', groupCode);
  await dialog(page).getByText('选择可见用户').click();
  await field(page, '组内成员').fill('admin');
  await page.getByText(/\(admin\)$/).last().click();
  await field(page, '名称').click();
  const items = await save(page, 'userGroup');
  expect(items.find(item => item.code === groupCode).userIds.map(String)).toEqual(['1761100000000000001']);
  await page.reload();
  await button(row(page, groupCode), '编辑').click();
  await expect(dialog(page)).toContainText('(admin)');
  await dialog(page).locator('.el-switch').click();
  await save(page, 'userGroup', 'PUT');
  await expect(row(page, groupCode)).toContainText('停用');
  await remove(page, 'userGroup', groupCode);
});

test('数据变更日志 · 独立产生审计数据、组合筛选与只读展示', async ({page}, { project }) => {
  const auditCode = 'E2E_AUDIT_' + project.name.toUpperCase();
  await createRule(page, auditCode);
  await visit(page, 'dataChange');
  await page.getByPlaceholder('输入完整编码').fill(auditCode);
  await page.getByText('全部模块', {exact: true}).click();
  const result = await request(page, 'GET', '/system/dataChange/list', () =>
    page.getByRole('option', {name: '流水号规则'}).click());
  expect(result.rows.length).toBeGreaterThan(1);
  expect(result.rows.every(item => item.bizKey === auditCode && item.moduleKey === 'serial')).toBe(true);
  const changes = row(page, auditCode).filter({hasText: '修改'}).filter({hasText: '名称'});
  for (const text of ['销售单', '销售订单', 'admin']) await expect(changes).toContainText(text);
  await expect(page.locator('.el-card').getByRole('button', {name: /新增|编辑|删除/})).toHaveCount(0);
});
