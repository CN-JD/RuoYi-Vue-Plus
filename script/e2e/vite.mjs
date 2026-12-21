import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { appendFileSync } from 'node:fs';
import { routeCluster } from './cluster-proxy.mjs';

const log = message => appendFileSync(process.env.PILOT_UI_LOG, new Date().toISOString() + ' ' + message + '\n');
process.on('uncaughtExceptionMonitor', error => log(error.stack));
process.on('exit', code => log('Exit ' + code));

process.chdir(process.env.PILOT_UI_ROOT);
const vite = await import(pathToFileURL(resolve('node_modules/vite/dist/node/index.js')));
const config = {
  mode: 'development', logLevel: 'warn',
  build: { outDir: process.env.PILOT_DIST }
};
log('Building isolated frontend');
await vite.build(config);
// Reuse the same development build. The last preview is Playwright's readiness probe.
for (const fixture of process.env.PILOT_WORKERS ? JSON.parse(process.env.PILOT_WORKERS) : [process.env]) {
  await vite.preview({
    ...config,
    plugins: fixture.PILOT_SECOND_PORT ? [{
      name: 'pilot-cluster',
      configurePreviewServer(server) { server.middlewares.use((req, res, next) => routeCluster(req, res, next, fixture)); }
    }] : [],
    preview: {
      host: '127.0.0.1', port: Number(fixture.PILOT_UI_PORT), strictPort: true, open: false,
      proxy: { '/dev-api': {
        target: 'http://127.0.0.1:' + fixture.PILOT_WEB_PORT,
        changeOrigin: true, ws: true, rewrite: path => path.replace(/^\/dev-api/, '')
      } }
    }
  });
  log('Preview listening on ' + fixture.PILOT_UI_PORT);
}
