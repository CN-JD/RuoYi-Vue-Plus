import { area, modules as features } from '../baseline/registry.mjs';
import { existsSync } from 'node:fs';
import { test as base, expect } from '@playwright/test';

export { expect };
export const test = base.extend({
  page: async ({ page }, use) => {
    const warnings = [];
    page.on('console', message => {
      if (/^SSE connection (error|failed)/.test(message.text())) warnings.push(message.text());
    });
    page.on('pageerror', error => warnings.push(error.message));
    await use(page);
    expect(warnings, 'Unexpected SSE warnings or uncaught page errors').toEqual([]);
  }
});

export async function login(page, username, modules) {
  await request(page, 'GET', '/auth/code', () => page.goto('/login'));
  await page.locator('.login-form input[type=text]').first().fill(username);
  await page.locator('.login-form input[type=password]').fill(process.env.PILOT_LOGIN_PASSWORD);
  let user;
  const routes = await request(page, 'GET', '/system/menu/getRouters', async () => {
    user = await request(page, 'GET', '/system/user/getInfo', () =>
      request(page, 'POST', '/auth/login', () => page.locator('.submit-button').click()));
    expect(user.user.userName).toBe(username);
  });
  function components(menus) {
    return menus.flatMap(menu => [menu.component, ...components(menu.children ?? [])]);
  }
  const actual = components(routes);
  for (const {key} of features) {
    expect(actual.includes(area(key) + '/' + key + '/index'), username + ' menu ' + key).toBe(modules.includes(key));
  }
  await expect(page).not.toHaveURL(/\/login/);
  return user;
}

export const button = (scope, name) => scope.getByRole('button', { name, exact: true });
export const dialog = page => page.locator('.el-dialog:visible');
export const row = (page, code) => page.locator('tr.el-table__row').filter({ hasText: code });
export const field = (page, label) => dialog(page).locator('.el-form-item').filter({hasText: label}).locator('input').first();

export async function request(page, method, path, action) {
  const [response] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === '/dev-api' + path && r.request().method() === method, { timeout: 25000 }),
    action()
  ]);
  expect(response.status(), path).toBe(200);
  if (process.env.PILOT_SECOND_PORT) {
    const expected = method === 'GET' || (path === '/system/notice' && existsSync(process.env.PILOT_SWITCH)) ? 'A' : 'B';
    expect(response.headers()['x-pilot-node'], method + ' ' + path).toBe(expected);
  }
  const result = await response.json();
  expect(result.code, path + ' ' + result.msg).toBe(200);
  return result.data;
}

export async function visit(page, key) {
  const route = features.find(item => item.key === key).route;
  return request(page, 'GET', '/' + area(key) + '/' + key + '/list', () => page.goto(route));
}

export async function save(page, key, method = 'POST') {
  const path = '/' + area(key) + '/' + key;
  const data = await request(page, 'GET', path + '/list', () =>
    request(page, method, path, () => button(dialog(page), '保存').click()));
  await expect(dialog(page)).toHaveCount(0);
  return data;
}
