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
await vite.preview({
  ...config,
  plugins: process.env.PILOT_SECOND_PORT ? [{
    name: 'pilot-cluster',
    configurePreviewServer(server) { server.middlewares.use(routeCluster); }
  }] : [],
  preview: {
    host: '127.0.0.1', port: Number(process.env.PILOT_UI_PORT), strictPort: true, open: false,
    proxy: { '/dev-api': {
      target: 'http://127.0.0.1:' + process.env.PILOT_WEB_PORT,
      changeOrigin: true, ws: true, rewrite: path => path.replace(/^\/dev-api/, '')
    } }
  }
});
log('Preview listening on ' + process.env.PILOT_UI_PORT);
