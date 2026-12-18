import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';

const baseURL = 'http://127.0.0.1:' + process.env.PILOT_UI_PORT;
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
export default defineConfig({
  testDir: '.', testMatch: '*.spec.mjs', workers: 1, retries: 0, maxFailures: 4, timeout: 90000,
  expect: { timeout: 15000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  projects: (process.env.PILOT_ENGINES || 'chromium').split(',').map(name => ({
    name, use: { browserName: name, channel: name === 'chromium' && existsSync(edge) ? 'msedge' : undefined }
  })),
  testIgnore: process.env.PILOT_SECOND_PORT ? [] : ['**/cluster.spec.mjs'],
  use: { baseURL, actionTimeout: 12000, viewport: { width: 1600, height: 960 },
    screenshot: 'only-on-failure' },
  webServer: { command: 'node vite.mjs', url: baseURL + '/login', timeout: 90000 }
});
