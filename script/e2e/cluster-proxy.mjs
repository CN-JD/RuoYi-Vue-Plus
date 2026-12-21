import { existsSync } from 'node:fs';
import { request } from 'node:http';

// Test-only reverse proxy. The switch is a file in the disposable test directory.
// There is no HTTP control endpoint. Only the existing SSE stream is interrupted.
export function routeCluster(req, res, next, fixture = process.env) {
  if (!req.url.startsWith('/dev-api/')) return next();
  const path = req.url.slice('/dev-api'.length);
  const endpoint = path.split('?')[0];
  const stream = endpoint === '/resource/message' && req.headers.accept?.includes('text/event-stream');
  const switched = existsSync(fixture.PILOT_SWITCH);
  let toB = req.method !== 'GET';
  if ((endpoint.startsWith('/erp/') || endpoint === '/biz/repairs' || /^\/biz\/apps\/requests\/\d+\/decision$/.test(endpoint)) && req.headers['x-test-node'] === 'A') toB = false;
  if (stream) toB = switched;
  if (endpoint === '/system/notice' && req.method === 'POST') toB = !switched;
  const port = Number(toB ? fixture.PILOT_SECOND_PORT : fixture.PILOT_WEB_PORT);
  const upstream = request({
    host: '127.0.0.1', port, method: req.method, path,
    headers: { ...req.headers, host: '127.0.0.1:' + port }
  }, response => {
    const node = response.socket.remotePort === Number(fixture.PILOT_WEB_PORT) ? 'A' : 'B';
    res.writeHead(response.statusCode, { ...response.headers, 'x-pilot-node': node });
    response.on('error', () => res.destroy());
    response.pipe(res);
    if (stream && !switched) {
      const timer = setInterval(() => {
        if (existsSync(fixture.PILOT_SWITCH)) {
          clearInterval(timer);
          response.unpipe(res);
          res.end();
          response.destroy();
        }
      }, 100);
      res.once('close', () => clearInterval(timer));
    }
  });
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502);
    res.end();
  });
  res.on('close', () => upstream.destroy());
  req.pipe(upstream);
}
