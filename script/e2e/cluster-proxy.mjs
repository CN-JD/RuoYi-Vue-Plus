import { existsSync } from 'node:fs';
import { request } from 'node:http';

// Test-only reverse proxy. The switch is a file in the disposable test directory.
// There is no HTTP control endpoint. Only the existing SSE stream is interrupted.
export function routeCluster(req, res, next) {
  if (!req.url.startsWith('/dev-api/')) return next();
  const path = req.url.slice('/dev-api'.length);
  const endpoint = path.split('?')[0];
  const stream = endpoint === '/resource/message' && req.headers.accept?.includes('text/event-stream');
  const switched = existsSync(process.env.PILOT_SWITCH);
  let toB = req.method !== 'GET';
  if (stream) toB = switched;
  if (endpoint === '/system/notice' && req.method === 'POST') toB = !switched;
  const port = Number(toB ? process.env.PILOT_SECOND_PORT : process.env.PILOT_WEB_PORT);
  const upstream = request({
    host: '127.0.0.1', port, method: req.method, path,
    headers: { ...req.headers, host: '127.0.0.1:' + port }
  }, response => {
    const node = response.socket.remotePort === Number(process.env.PILOT_WEB_PORT) ? 'A' : 'B';
    res.writeHead(response.statusCode, { ...response.headers, 'x-pilot-node': node });
    response.on('error', () => res.destroy());
    response.pipe(res);
    if (stream && !switched) {
      const timer = setInterval(() => {
        if (existsSync(process.env.PILOT_SWITCH)) {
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
