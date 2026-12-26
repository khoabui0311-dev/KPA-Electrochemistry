// The launcher serves the app on this computer only and stops when asked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const RUN = fileURLToPath(new URL('../../run.py', import.meta.url));
const PY = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');

async function start(t) {
  const p = spawn(PY, [RUN, '--port', '0', '--no-browser']);
  t.after(() => p.kill());
  let out = '';
  const url = await new Promise((resolve, reject) => {
    p.stdout.on('data', d => { out += d; const m = out.match(/http:\/\/127\.0\.0\.1:\d+\//); if (m) resolve(m[0]); });
    p.on('exit', c => reject(new Error(`launcher ended with ${c}: ${out}`)));
    p.on('error', reject);
  });
  return { url, exit: new Promise(r => p.on('exit', r)) };
}
const withHost = (url, host) => new Promise((resolve, reject) => http.get(url, { headers: { Host: host } }, r => { r.resume(); resolve(r.statusCode); }).on('error', reject));

test('serves the app with JavaScript types and blocks other sites', async t => {
  const { url } = await start(t);
  const page = await fetch(url);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /default-src 'none'/);
  const lib = await fetch(`${url}lib/kpa_membrane.mjs`);
  assert.match(lib.headers.get('content-type'), /^text\/javascript/);
  assert.equal((await fetch(`${url}lib/`)).status, 404, 'no directory listing');
  assert.equal((await fetch(`${url}../run.py`)).status, 404, 'nothing outside app/');
  assert.equal(await withHost(url, 'evil.example'), 403);
});

test('Quit stops the server; a POST without the app header does not', async t => {
  const { url, exit } = await start(t);
  assert.equal((await fetch(`${url}quit`, { method: 'POST' })).status, 404);
  assert.equal((await fetch(`${url}quit`, { method: 'POST', headers: { 'X-KPA-Quit': '1' } })).status, 200);
  assert.equal(await exit, 0);
});

test('many requests at the same moment are all answered', async t => {
  const { url } = await start(t), get = () => new Promise((resolve, reject) => { http.get(`${url}style.css`, { agent: false }, r => { r.resume(); r.on('end', () => resolve(r.statusCode)); }).on('error', reject); });
  for (let i = 0; i < 3; i++) assert.deepEqual([...new Set(await Promise.all(Array.from({ length: 100 }, get)))], [200]);
});

test('one connection serves file after file, also after an error answer', async t => {
  const { url } = await start(t), agent = new http.Agent({ keepAlive: true, maxSockets: 1 }), ports = new Set(); t.after(() => agent.destroy());
  const get = path => new Promise((resolve, reject) => http.get(url + path, { agent }, r => { const port = r.socket.localPort; let n = 0; r.on('data', d => { n += d.length; }); r.on('end', () => resolve([r.statusCode, n > 0, port])); }).on('error', reject));
  for (let i = 0; i < 20; i++) { const [code, body, port] = await get(i % 2 ? 'style.css' : 'main.mjs'); assert.deepEqual([code, body], [200, true]); ports.add(port); }
  assert.equal(ports.size, 1); assert.equal((await get('missing.mjs'))[0], 404); assert.equal((await get('style.css'))[0], 200);
});
