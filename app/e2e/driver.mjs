// Shared by the end-to-end checks: starts the app, opens a browser, and offers the few actions they need.
//   APP_COMMAND=<program> runs that instead of "python run.py" (used for the packaged Windows version)
//   BROWSER_CHANNEL=chrome uses an installed Chrome instead of Playwright's Chromium.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('playwright-core'); }
export const root = fileURLToPath(new URL('../../', import.meta.url)), out = process.env.E2E_OUT || path.join(root, 'e2e-output');
mkdirSync(out, { recursive: true });
export const file = (name, data) => { const p = path.join(out, name); writeFileSync(p, data); return p; };
export const near = (a, b, tol, m = '') => assert.ok(Math.abs(a / b - 1) <= tol, `${m} ${a} vs ${b}`);
export const read = t => +t.replace(/−/g, '-').split(' ')[0];

export async function startApp() {
  const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), args = ['--port', '0', '--no-browser'];
  const server = process.env.APP_COMMAND ? spawn(`"${process.env.APP_COMMAND}"`, args, { shell: true, env: { ...process.env, PATH: process.env.APP_PATH ?? process.env.PATH } }) : spawn(python, [path.join(root, 'run.py'), ...args]);
  const stopped = new Promise(r => server.on('exit', r));
  const url = await new Promise((resolve, reject) => { let t = ''; for (const s of [server.stdout, server.stderr]) s.on('data', d => { t += d; const m = t.match(/http:\S+/); if (m) resolve(m[0]); }); server.on('exit', c => reject(new Error(`launcher ended: ${c} ${t}`))); });
  return { server, stopped, url };
}
/* on Windows killing the command window would leave the program running: ask it to stop first */
export async function stopApp({ server, url }) { await fetch(`${url}quit`, { method: 'POST', headers: { 'X-KPA-Quit': '1' } }).catch(() => {}); server.kill(); }
/* run named steps against the app; steps get an object with the page and helpers */
export async function check(title, body) {
  const { server, stopped, url } = await startApp();
  const browser = await pw.chromium.launch(process.env.BROWSER_CHANNEL ? { channel: process.env.BROWSER_CHANNEL } : {});
  const problems = [], outside = [];
  let n = 0;
  const t = { stopped, url, p: null,
    async open() {
      const page = await (await browser.newContext({ viewport: { width: 1500, height: 1100 }, acceptDownloads: true })).newPage();
      page.setDefaultTimeout(10000);
      page.on('pageerror', e => problems.push(e.message)); page.on('console', m => { if (m.type() === 'error') problems.push(m.text()); });
      page.on('request', r => { if (!r.url().startsWith(url) && !/^(data|blob):/.test(r.url())) outside.push(r.url()); });
      await page.goto(url); await page.waitForSelector('#import');
      return (t.p = page);
    },
    step: async (name, fn) => { await fn(); console.log(`ok ${++n} - ${name}`); },
    text: s => t.p.innerText(s), shot: name => t.p.screenshot({ path: path.join(out, `${name}.png`) }),
    tick: () => t.p.evaluate(() => new Promise(r => { setTimeout(r, 20); })),
    set: async (id, v) => { await t.p.fill(id, v); await t.p.press(id, 'Tab'); await t.tick(); },
    pick: name => t.p.locator('#datasets .pick', { hasText: name }).click(),
    // Chromium drops downloads beyond about ten a second, which only a script can reach: pause after each
    save: async (click, name) => { const [d] = await Promise.all([t.p.waitForEvent('download'), t.p.click(click)]); const to = path.join(out, name); await d.saveAs(to); await t.p.waitForTimeout(120); return to; },
    /* import files; every dialog is accepted as suggested */
    load: async files => { const before = await t.p.locator('#datasets li').count(); await t.p.setInputFiles('#file-input', files); for (const f of files) { await t.p.locator('dialog h2', { hasText: path.basename(f) }).waitFor(); await t.p.click('#im-ok:enabled'); } await t.p.locator('#datasets li').nth(before + files.length - 1).waitFor(); } };
  try {
    await t.open(); await body(t);
    assert.deepEqual(problems, [], 'errors in the page'); assert.deepEqual(outside, [], 'requests that leave this computer');
    console.log(`# ${title}: all ${n} steps passed (${browser.browserType().name()} ${browser.version()}, ${process.platform}); no page errors, no outside requests`);
  } catch (e) {
    console.error(`not ok ${n + 1} - ${e.stack}\npage errors: ${problems.join(' | ') || 'none'}`);
    await t.shot('failed').catch(() => {});
    process.exitCode = 1;
  } finally { await browser.close(); await stopApp({ server, url }); }
}
