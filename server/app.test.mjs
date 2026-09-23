import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from './app.mjs';

test('production headers and invalid write payloads are handled safely', async context => {
  const server = createApp({ catalog: async () => ({ items: [] }) }, { production: true }).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  context.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  const url = `http://127.0.0.1:${server.address().port}/api`;
  const headers = { 'x-agent-workbench': 'local', 'content-type': 'application/json' };
  for (const body of ['null', '[]', '"text"', '{broken']) {
    const response = await fetch(`${url}/projects`, { method: 'POST', headers, body });
    assert.equal(response.status, 400);
    assert.equal(typeof (await response.json()).error, 'string');
  }
  const response = await fetch(`${url}/catalog`, { headers });
  assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(response.headers.get('content-security-policy'), /script-src 'self'/);
});

test('API rejects foreign origins, unexpected hosts, and missing local header', async context => {
  const app = createApp({ catalog: async () => ({ items: [] }) });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  context.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/api/catalog`;
  assert.equal((await fetch(url)).status, 403);
  assert.equal((await fetch(url, { headers: { 'x-agent-workbench': 'local', Origin: 'https://example.com' } })).status, 403);
  const hostileHostStatus = await new Promise((resolve, reject) => {
    http.get(url, { headers: { 'x-agent-workbench': 'local', Host: 'attacker.example' } }, response => {
      response.resume();
      resolve(response.statusCode);
    }).on('error', reject);
  });
  assert.equal(hostileHostStatus, 403);
  const response = await fetch(url, { headers: { 'x-agent-workbench': 'local' } });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { items: [] });
});