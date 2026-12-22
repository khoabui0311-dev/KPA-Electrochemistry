// Checks an extracted portable folder: start, only this computer can reach it, second copy, clean stop, relaunch, files
// unchanged.   node app/e2e/package.mjs <folder>
// On Windows it starts "KPA Electrochemistry.cmd" with nothing but the Windows folders on PATH; elsewhere it can only
// check the same steps with the system's Python, not the packaged one.
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import net from 'node:net';
import path from 'node:path';
import assert from 'node:assert/strict';

const dir = path.resolve(process.argv[2]), win = process.platform === 'win32', build = JSON.parse(readFileSync(path.join(dir, 'BUILD.json')));
const env = win ? { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(path|python.*)$/i.test(k))), PATH: `${process.env.SystemRoot}\\System32;${process.env.SystemRoot}` } : process.env;
let n = 0; const ok = t => console.log(`ok ${++n} - ${t}`), wait = ms => new Promise(r => { setTimeout(r, ms); });
const within = (p, ms, what) => Promise.race([p, wait(ms).then(() => { throw new Error(`${what} took longer than ${ms / 1000} s`); })]);
async function start(...args) {
  const t0 = Date.now(), c = win ? spawn(`"${path.join(dir, 'KPA Electrochemistry.cmd')}" ${args.join(' ')}`, { shell: true, env }) : spawn('python3', ['-B', path.join(dir, 'run.py'), ...args]);
  let log = ''; const done = new Promise(r => { c.on('exit', code => r(code)); });
  const url = await within(new Promise((res, rej) => { for (const s of [c.stdout, c.stderr]) s.on('data', d => { log += d; const m = log.match(/http:\S+/); if (m) res(m[0]); }); done.then(code => rej(new Error(`ended with ${code}: ${log}`))); }), 30000, 'the start');
  return { url, done, ms: Date.now() - t0, port: +new URL(url).port };
}
const quit = async a => { const r = await fetch(`${a.url}quit`, { method: 'POST', headers: { 'X-KPA-Quit': '1' } }); assert.equal(r.status, 200); assert.equal(await within(a.done, 10000, 'stopping'), 0, 'exit code'); };
const reaches = (host, port) => new Promise(r => { const s = net.connect({ host, port, timeout: 1500 }); s.on('connect', () => { s.destroy(); r(true); }); for (const e of ['error', 'timeout']) s.on(e, () => { s.destroy(); r(false); }); });
const files = (d, base = '') => readdirSync(path.join(d, base), { withFileTypes: true }).flatMap(e => (e.isDirectory() ? files(d, `${base}${e.name}/`) : [base + e.name]));
const unchanged = () => { const f = files(dir).filter(x => x !== 'BUILD.json').sort(); assert.deepEqual(f, Object.keys(build.files).sort()); for (const x of f) assert.equal(createHash('sha256').update(readFileSync(path.join(dir, x))).digest('hex'), build.files[x], x); };

unchanged(); ok(`every file is as listed in BUILD.json (commit ${build.commit})`);
const a = await start('--no-browser');
for (const [f, type] of [['', 'text/html'], ['main.mjs', 'text/javascript'], ['src/fit_worker.mjs', 'text/javascript'], ['src/suite/worker.mjs', 'text/javascript'], ['lib/kpa_pzsim.mjs', 'text/javascript'], ['style.css', 'text/css'], ['mpr_check.html', 'text/html']]) { const r = await fetch(a.url + f); assert.equal(r.status, 200, f); assert.ok(r.headers.get('content-type').startsWith(type), f); assert.match(r.headers.get('content-security-policy'), /default-src 'none'/); await r.arrayBuffer(); }
ok(`starts in ${a.ms} ms from "${dir}" and serves the app`);
const other = Object.values(networkInterfaces()).flat().filter(i => !i.internal && i.family === 'IPv4').map(i => i.address);
assert.equal(await reaches('127.0.0.1', a.port), true); for (const h of other) assert.equal(await reaches(h, a.port), false, h);
ok(`answers on this computer only (${other.length} network addresses tried)`);
const b = await start('--no-browser'); assert.notEqual(a.port, b.port); await quit(b); assert.equal((await fetch(a.url)).status, 200); ok('a second copy uses another port and stops on its own');
await quit(a); assert.equal(await reaches('127.0.0.1', a.port), false); ok('Quit ends the program with code 0 and frees the port');
const c = await start('--no-browser'); assert.equal(c.port, a.port); await quit(c); ok('starts again on the same address');
if (win) {
  const browsers = () => new Set(execFileSync('tasklist', ['/fo', 'csv', '/nh'], { encoding: 'utf8' }).split('\n').filter(l => /^"(msedge|chrome|firefox|iexplore)\.exe"/i.test(l)).map(l => l.split('","')[1])), old = browsers();
  const d = await start(); let fresh = 0; for (let i = 0; i < 30 && !fresh; i++) { await wait(500); fresh = [...browsers()].filter(x => !old.has(x)).length; }
  await quit(d); console.log(fresh ? `ok ${++n} - without --no-browser the default browser starts` : '# NOT VERIFIED: no new browser process was seen after a normal start');
} else console.log('# not on Windows: the .cmd file, the packaged Python and the browser start were NOT checked');
unchanged(); ok('running the app changed no file in the folder');
console.log(`# package: ${n} checks passed (${process.platform})`);
process.exit(0);
