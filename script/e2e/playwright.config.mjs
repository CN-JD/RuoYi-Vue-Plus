import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';

// Playwright keeps parallelIndex stable even when a failed worker is replaced.
const fixtures = JSON.parse(process.env.PILOT_WORKERS || '[{}]');
const preview = 'http://127.0.0.1:' + process.env.PILOT_UI_PORT;
if (fixtures.length > 1 && process.env.TEST_PARALLEL_INDEX !== undefined) {
  const fixture = fixtures[Number(process.env.TEST_PARALLEL_INDEX)];
  if (!fixture) throw new Error('Missing isolated browser fixture');
  Object.assign(process.env, fixture);
}
const baseURL = 'http://127.0.0.1:' + process.env.PILOT_UI_PORT;
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
export default defineConfig({
  ...(process.env.PILOT_VISITOR ? { outputDir: process.env.PILOT_VISITOR + '/results' } : {}),
  testDir: '.', testMatch: process.env.PILOT_VISITOR ? (process.env.PILOT_M7_CASE || 'visitor') + '.m7.mjs' : '*.spec.mjs', workers: fixtures.length, forbidOnly: true, retries: 0, maxFailures: 4, timeout: 90000,
  expect: { timeout: 15000 },
  reporter: [['list'], ...(process.env.PILOT_REPORT ? [['json', { outputFile: process.env.PILOT_REPORT }]] : []), ['html', { open: 'never', outputFolder: process.env.PILOT_VISITOR ? process.env.PILOT_VISITOR + '/html' : 'playwright-report' }]],
  projects: (process.env.PILOT_ENGINES || 'chromium').split(',').map(name => ({
    name, use: { browserName: name, channel: name === 'chromium' && existsSync(edge) ? 'msedge' : undefined }
  })),
  testIgnore: process.env.PILOT_SECOND_PORT ? [] : ['**/cluster.spec.mjs'],
  use: { baseURL, actionTimeout: 12000, viewport: { width: 1600, height: 960 },
    screenshot: 'only-on-failure' },
  webServer: { command: 'node vite.mjs', url: preview + '/login', timeout: 90000 }
});
