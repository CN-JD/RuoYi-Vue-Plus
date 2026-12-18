import { keys } from '../baseline/registry.mjs';
import { test, expect, login, request, visit, button, dialog, row, save } from './browser.mjs';

const lists = ['serial', 'category', 'userGroup'];
const samples = {
  serial: ['MATRIX_SERIAL', '新增规则'],
  category: ['MATRIX_CATEGORY', '新增分类'],
  userGroup: ['MATRIX_GROUP', '新增用户组']
};

function checkPermissions(user, actions) {
  const actual = user.permissions.filter(p => (p.startsWith('system:') && keys.includes(p.split(':')[1])) || p === 'system:user:query');
  expect(actual.sort()).toEqual(actions.map(action => 'system:' + action).sort());
}

async function checkButtons(page, key, editable) {
  const [code, label] = samples[key];
  const item = row(page, code);
  await expect(item).toBeVisible();
  await expect(button(page, label)).toHaveCount(editable ? 1 : 0);
  await expect(button(item, '编辑')).toHaveCount(editable ? 1 : 0);
  if (key === 'category') await expect(button(item, '新增下级')).toHaveCount(editable ? 1 : 0);
  await expect(button(item, '删除')).toHaveCount(editable && key === 'userGroup' ? 1 : 0);
}

for (const [role, modules] of Object.entries({
  none: [], reader: lists, audit: ['dataChange'], multi: [...lists, 'dataChange']
})) {
  test('权限矩阵 · ' + role, async ({page}) => {
    const user = await login(page, 'pilot_' + role, modules);
    const roles = role === 'multi' ? ['pilot_audit', 'pilot_reader'] : ['pilot_' + role];
    expect(user.roles.sort()).toEqual(roles);
    checkPermissions(user, modules.map(key => key + ':list'));
    for (const key of modules) {
      const data = await visit(page, key);
      if (key === 'userGroup') {
        // Even an all-data audit role has no userGroup:list grant.
        expect(data.find(group => group.code === 'MATRIX_GROUP').userIds.map(Number)).toEqual([9301]);
      }
      if (key === 'dataChange') {
        await page.getByPlaceholder('输入完整编码').fill('MATRIX_CATEGORY');
        await request(page, 'GET', '/system/dataChange/list', () => button(page, '查询').click());
        await expect(row(page, 'MATRIX_CATEGORY')).toContainText('权限分类');
        await expect(page.locator('.el-card').getByRole('button', {name: /新增|编辑|删除/})).toHaveCount(0);
      } else {
        await checkButtons(page, key, false);
      }
    }
  });
}

const scopes = {
  all: [9301,9302,9303,9304,9305],
  custom: [9303,9304,9305],
  editor: [9301],
  tree: [9301,9302],
  self: [9304],
  union: [9301,9302,9305],
  combined: [9301,9303,9304,9305]
};

for (const [role, ids] of Object.entries(scopes)) {
  test('成员数据范围 · ' + role, async ({page}) => {
    const editor = role === 'editor' || role === 'combined';
    const user = await login(page, 'pilot_' + role, editor ? lists : ['userGroup']);
    const actions = ['userGroup:list', 'userGroup:edit', 'user:query'];
    if (editor) {
      actions.push('userGroup:add','userGroup:remove','serial:list','serial:add','serial:edit',
        'category:list','category:add','category:edit');
      for (const key of ['serial', 'category']) {
        await visit(page, key);
        await checkButtons(page, key, true);
      }
    }
    checkPermissions(user, actions);
    const groups = await visit(page, 'userGroup');
    const code = role === 'editor' ? 'MATRIX_EDIT_' + test.info().project.name.toUpperCase() : 'MATRIX_GROUP';
    const item = row(page, code);
    const members = groups.find(group => group.code === code).userIds;
    expect(members.map(Number).sort()).toEqual(ids);
    await expect(item.locator('td').nth(2)).toHaveText(String(ids.length));
    if (editor) await checkButtons(page, 'userGroup', true);
    else {
      await expect(button(page, '新增用户组')).toHaveCount(0);
      await expect(button(item, '删除')).toHaveCount(0);
    }
    const options = await request(page, 'GET', '/system/user/optionselect', () => button(item, '编辑').click());
    const sampleIds = options.filter(u => u.userName.startsWith('sample_')).map(u => Number(u.userId));
    expect(sampleIds.sort()).toEqual(ids);
    await expect(dialog(page).locator('.el-tag')).toHaveCount(ids.length);
    if (role !== 'editor') return;

    // Remove the single visible member. Other departments and disabled members must survive.
    await dialog(page).locator('.el-tag__close').click();
    const updated = await save(page, 'userGroup', 'PUT');
    expect(updated.find(group => group.code === code).userIds).toEqual([]);
    await button(item, '删除').click();
    const [response] = await Promise.all([
      page.waitForResponse(r => r.request().method() === 'DELETE' && new URL(r.url()).pathname === '/dev-api/system/userGroup/' + code),
      button(page.locator('.el-message-box'), '确定').click()
    ]);
    const rejected = await response.json();
    expect(rejected.code).not.toBe(200);
    expect(rejected.msg).toContain('存在不可见或停用成员');
    await expect(page.getByText(/存在不可见或停用成员/).first()).toBeVisible();
    await page.reload();
    await expect(row(page, code)).toBeVisible();
  });
}
