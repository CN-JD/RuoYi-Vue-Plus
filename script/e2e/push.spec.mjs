import { test, expect, login } from './browser.mjs';

test('SSE · 真实连接、刷新、前进后退缓存恢复', async ({ page }) => {
  // Observe native EventSource state without replacing the network response.
  await page.addInitScript(() => {
    const streams = [];
    window.streamStates = () => streams.map(stream => stream.readyState);
    window.EventSource = class extends EventSource {
      constructor(...args) {
        super(...args);
        streams.push(this);
      }
    };
  });
  const states = () => page.evaluate(() => window.streamStates());
  await login(page, 'pilot_reader', ['serial', 'category', 'userGroup']);
  await expect.poll(states).toEqual([1]);
  await page.reload();
  await expect.poll(states).toEqual([1]);
  // Chromium automation does not guarantee BFCache. Replay its lifecycle with a real stream.
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', {persisted: true})));
  await expect.poll(states).toEqual([2]);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted: true})));
  await expect.poll(states).toEqual([2, 1]);
});
