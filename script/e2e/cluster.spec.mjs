import { keys } from '../baseline/registry.mjs';
import { test, expect } from '@playwright/test';
import { writeFileSync, rmSync } from 'node:fs';
import { login, button, dialog, request } from './browser.mjs';

test('跨节点公告 · B 发布 A 接收，断流后自动连接 B 并接收 A 的公告', async ({page}, info) => {
  const flag = process.env.PILOT_SWITCH;
  const nodes = [];
  const errors = [];
  let switching = false;
  let interruptionWarnings = 0;
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (/^SSE connection error/.test(m.text()) && switching) interruptionWarnings++;
    else if (/^SSE connection (failed|error)/.test(m.text())) errors.push(m.text());
  });

  await page.addInitScript(() => {
    window.events = { opens: 0, interruptions: 0, titles: [] };
    window.EventSource = class extends EventSource {
      constructor(...args) {
        super(...args);
        this.addEventListener('open', () => window.events.opens++);
        this.addEventListener('error', () => window.events.interruptions++);
        this.addEventListener('message', e => {
          if (e.data.startsWith('{')) {
            const title = JSON.parse(e.data).data?.noticeTitle;
            if (title) window.events.titles.push(title);
          }
        });
      }
    };
  });
  // Let the dashboard finish its own handshake before recording the notice page.
  const events = () => page.evaluate(() => window.events);
  await login(page, 'admin', keys);
  await expect.poll(events).toMatchObject({opens:1, interruptions:0});
  page.on('response', r => {
    if (new URL(r.url()).pathname === '/dev-api/resource/message' && r.status() === 200) nodes.push(r.headers()['x-pilot-node']);
  });
  await page.goto('/system/notice');

  const publish = async title => {
    await button(page, '新增').click();
    await dialog(page).getByPlaceholder('请输入公告标题').fill(title);
    await dialog(page).locator('.el-select').click();
    await page.getByRole('option', {name:'公告', exact:true}).click();
    await request(page, 'POST', '/system/notice', () => button(dialog(page), '确 定').click());
    await expect(page.locator('.el-notification').filter({hasText:title})).toBeVisible();
  };
  const first = 'PilotA-' + info.project.name;
  const second = 'PilotB-' + info.project.name;
  await expect.poll(events).toMatchObject({opens:1, interruptions:0});
  await publish(first);
  await expect.poll(events).toMatchObject({titles:[first]});
  try {
    switching = true;
    writeFileSync(flag, 'B', {flag:'wx'});
    await expect.poll(events, {timeout:25000}).toMatchObject({opens:2, interruptions:1});
    switching = false;
    expect(interruptionWarnings, 'A real interruption must remain observable').toBe(1);
    expect(nodes).toEqual(['A','B']);
    await publish(second);
    await expect.poll(events).toEqual({opens:2, interruptions:1, titles:[first,second]});
    expect(errors).toEqual([]);
  } finally {
    rmSync(flag, {force:true});
  }
});
