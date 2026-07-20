import { createServer } from 'node:http';
import { URL } from 'node:url';

const host = '127.0.0.1';
const port = 32123;

function sendJson(response, status, body, headers = {}) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  });
  response.end(JSON.stringify(body));
}

createServer((request, response) => {
  const url = new URL(request.url ?? '/', `http://${request.headers.host ?? `${host}:${port}`}`);

  if (url.pathname === '/health') {
    sendJson(response, 200, { ok: true });
    return;
  }
  if (url.pathname === '/echo-request-headers') {
    sendJson(response, 200, { method: request.method, headers: request.headers });
    return;
  }
  if (url.pathname === '/response-headers') {
    sendJson(response, 200, { ok: true }, { 'x-environment': 'server-default' });
    return;
  }
  if (url.pathname === '/cache-test') {
    sendJson(response, 200, { generatedAt: Date.now() }, { 'cache-control': 'public, max-age=60' });
    return;
  }
  if (url.pathname === '/cors-test') {
    sendJson(response, 200, { ok: true }, { 'access-control-allow-origin': '*' });
    return;
  }
  if (url.pathname.startsWith('/method/')) {
    const expected = url.pathname.slice('/method/'.length).toUpperCase();
    sendJson(response, request.method === expected ? 200 : 405, {
      expected,
      actual: request.method,
      headers: request.headers,
    });
    return;
  }

  response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  response.end('<!doctype html><title>ModHeader E2E server</title><main>ready</main>');
}).listen(port, host);
