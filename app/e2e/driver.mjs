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
export async function check(title, body, { home = false } = {}) {
  if (process.env.E2E_ONLY && !new RegExp(process.env.E2E_ONLY).test(title)) return;      // one part of a suite, to run the parts side by side
  const { server, stopped, url } = await startApp();
  const browser = await pw.chromium.launch(process.env.BROWSER_CHANNEL ? { channel: process.env.BROWSER_CHANNEL } : {});
  const problems = [], outside = [];
  let n = 0;
  const t = { stopped, url, p: null,
    /* first: stay on the home screen */
    async open(first = false) {
      const page = await (await browser.newContext({ viewport: { width: 1500, height: 1100 }, acceptDownloads: true })).newPage();
      page.setDefaultTimeout(10000); t.p = page;
      page.on('pageerror', e => problems.push(e.message)); page.on('console', m => { if (m.type() === 'error') problems.push(m.text()); });
      page.on('request', r => { if (!r.url().startsWith(url) && !/^(data|blob):/.test(r.url())) outside.push(r.url()); });
      await page.addInitScript(() => localStorage.setItem('kpa-detail', 'advanced'));                          // every setting in the form; e2e/version2.mjs looks at the simple view
      await page.goto(url); await page.waitForSelector('#start'); if (!first) { await page.click('#tech-eis'); await page.waitForSelector('#import'); }
      return page;
    },
    step: async (name, fn) => { await fn(); console.log(`ok ${++n} - ${name}`); },
    text: s => t.p.innerText(s), shot: name => t.p.screenshot({ path: path.join(out, `${name}.png`) }),
    tick: () => t.p.evaluate(() => new Promise(r => { setTimeout(r, 20); })),
    set: async (id, v) => { await t.p.fill(id, v); await t.p.press(id, 'Tab'); await t.tick(); },
    pick: name => t.p.locator('#datasets .pick', { hasText: name }).click(),
    // Chromium drops downloads beyond about ten a second, which only a script can reach: pause after each
    save: async (click, name) => { const [d] = await Promise.all([t.p.waitForEvent('download'), t.p.click(click)]); const to = path.join(out, name); await d.saveAs(to); await t.p.waitForTimeout(120); if (click === '#save' && await t.p.isVisible('#save-confirm')) await t.p.click('#save-confirm'); return to; },
    /* techniques: import with the suggested mapping, fill settings ({key: value} by field), run, read a value of the result */
    tech: async (id, tab) => { await t.p.click(`#tech-${id}`); await t.p.waitForSelector(`#tech-${id}[aria-pressed=true]`); if (tab) await t.p.click(`#tab-${tab}`); await t.tick(); },
    bring: async (files, act = null) => { await t.p.setInputFiles('#file-input', files); for (const f of files) { await t.p.locator('dialog h2', { hasText: path.basename(f) }).waitFor(); if (act) await act(f); await t.p.click('#ds-ok:enabled'); } await t.p.waitForSelector('dialog', { state: 'detached' }); await t.tick(); },
    /* the dialog in which the targets of an action are chosen: nothing is selected the first time; 'all', or the names */
    targets: async (click, names = 'all') => { await t.p.click(click); await t.p.waitForSelector('#targets'); if (names === 'all') await t.p.click('#targets-all'); else { await t.p.click('#targets-none'); for (const n of names) await t.p.locator('#targets li', { hasText: n }).locator('input').check(); } await t.p.click('#targets-ok:enabled'); await t.p.waitForSelector('#targets', { state: 'detached' }); await t.tick(); },
    /* an example or a demo; own data or settings are only touched after the question */
    answer: async (click, label) => { await t.p.click(click); await t.tick(); const b = t.p.locator('dialog.ask button', { hasText: label }); if (await b.count()) await b.click(); await t.tick(); },
    demo: async () => { await t.answer('#demo', 'beside my data'); await t.p.waitForFunction(() => /Demo loaded/.test(document.querySelector('#status').textContent), null, { timeout: 20000 }); },
    example: name => t.answer(`#preset-${name}`, 'Use the example'),
    form: async o => { if (await t.p.locator('#groups-all', { hasText: 'Open all' }).count()) await t.p.click('#groups-all'); for (const [k, v] of Object.entries(o)) { const e = t.p.locator(`[id="f-${k}"]`); if (typeof v === 'boolean') await e.setChecked(v); else if (await e.evaluate(n => n.tagName) === 'SELECT') await e.selectOption(v); else { await e.fill(v); await e.press('Tab'); } await t.tick(); } },
    run: async (ms = 30000) => { await t.p.click('#run'); await t.p.waitForFunction(() => !document.querySelector('#stop') && /calculated/.test(document.querySelector('#status').textContent), null, { timeout: ms }); assert.doesNotMatch(await t.text('#status'), /not calculated/i, await t.text('#panel')); assert.equal(await t.text('#result-state'), 'current'); },
    value: async name => read(await t.p.locator('#result-values tr', { has: t.p.locator('td.left', { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) }).first().locator('td.wrap').first().innerText()),
    cells: (title, col) => t.p.evaluate(([a, b]) => { const q = [...document.querySelectorAll('#suite-result table')].find(e => e.dataset.title === a), k = [...q.querySelectorAll('th')].findIndex(e => e.textContent.startsWith(b)); return [...q.querySelectorAll('tbody tr')].map(r => r.children[k].textContent.replace(/−/g, '-')); }, [title, col]),
    /* import files; every dialog is accepted as suggested */
    load: async files => { const before = await t.p.locator('#datasets li').count(); await t.p.setInputFiles('#file-input', files); for (const f of files) { await t.p.locator('dialog h2', { hasText: path.basename(f) }).waitFor(); await t.p.click('#im-ok:enabled'); } await t.p.locator('#datasets li').nth(before + files.length - 1).waitFor(); } };
  try {
    await t.open(home); await body(t);
    assert.deepEqual(problems, [], 'errors in the page'); assert.deepEqual(outside, [], 'requests that leave this computer');
    console.log(`# ${title}: all ${n} steps passed (${browser.browserType().name()} ${browser.version()}, ${process.platform}); no page errors, no outside requests`);
  } catch (e) {
    console.error(`not ok ${n + 1} - ${e.stack}\npage errors: ${problems.join(' | ') || 'none'}`);
    if (t.p) await t.shot('failed').catch(() => {});
    process.exitCode = 1;
  } finally { await browser.close(); await stopApp({ server, url }); }
}
