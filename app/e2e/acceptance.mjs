// End-to-end check of the real app: starts run.py, drives the page in a browser, compares with closed-form answers.
//   node app/e2e/acceptance.mjs            needs Playwright (any location); screenshots go to e2e-output/
//   BROWSER_CHANNEL=chrome uses an installed Chrome instead of Playwright's Chromium.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import { freqs, blocking, arc, csv } from '../tests/synthetic.mjs';

const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('playwright-core'); }
const root = fileURLToPath(new URL('../../', import.meta.url)), out = process.env.E2E_OUT || path.join(root, 'e2e-output');
mkdirSync(out, { recursive: true });
const file = (name, text) => { const p = path.join(out, name); writeFileSync(p, text); return p; };

/* ---------- synthetic files with known answers ---------- */
// two cycles, R = 40 and 32 ohm; decimal commas, one row with f = 0
const row = (f, z, c) => [f, z[0], -z[1], c].map(v => v.toExponential(8).replace('.', ',')).join('\t');
const cycles = [40, 32].flatMap((R, i) => [...(i ? [] : [row(0, [40, -1], 1)]), ...freqs(2e5, 1, 7).map(f => row(f, blocking(R, 2e-3)(f), i + 1))]);
const MPT = file('membrane_two_cycles.mpt', ['EC-Lab ASCII FILE', 'Nb header lines : 4', 'Potentio Electrochemical Impedance Spectroscopy (synthetic)', 'freq/Hz\tRe(Z)/Ohm\t-Im(Z)/Ohm\tcycle number\t', ...cycles].join('\r\n') + '\r\n');
const ARC = file('arc_sample.csv', csv(freqs(1e7, 10, 12), arc(8, 200, 5e-9, 2e-4)));       // R_s + R_b = 208 ohm
const BAD = file('bad_rows.csv', 'f/Hz,Re/Ohm,Im/Ohm\n-5,1,-1\n0,1,-1\nabc,1,-1\n100,5,-3\n10,5,-30\n1,5,-300\n');

/* ---------- run ---------- */
const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const server = spawn(python, [path.join(root, 'run.py'), '--port', '0', '--no-browser']);
const stopped = new Promise(r => server.on('exit', r));
const url = await new Promise((resolve, reject) => { let t = ''; server.stdout.on('data', d => { t += d; const m = t.match(/http:\S+/); if (m) resolve(m[0]); }); server.on('exit', c => reject(new Error(`launcher ended: ${c}`))); });
const browser = await pw.chromium.launch(process.env.BROWSER_CHANNEL ? { channel: process.env.BROWSER_CHANNEL } : {});
const problems = [], outside = [];
async function open() {
  const page = await (await browser.newContext({ viewport: { width: 1500, height: 920 }, acceptDownloads: true })).newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', e => problems.push(e.message)); page.on('console', m => { if (m.type() === 'error') problems.push(m.text()); });
  page.on('request', r => { if (!r.url().startsWith(url) && !/^(data|blob):/.test(r.url())) outside.push(r.url()); });
  await page.goto(url);
  await page.waitForSelector('#import');
  return page;
}
let n = 0;
const step = async (name, fn) => { await fn(); console.log(`ok ${++n} - ${name}`); };
const near = (a, b, tol, m = '') => assert.ok(Math.abs(a / b - 1) <= tol, `${m} ${a} vs ${b}`);
const read = t => +t.replace(/−/g, '-').split(' ')[0];

let p = await open();
const shot = name => p.screenshot({ path: path.join(out, `${name}.png`) });
const text = s => p.innerText(s), pickSample = name => p.locator('#datasets .pick', { hasText: name }).click();
const sampleCount = () => p.locator('#datasets li').count();
const tick = () => p.evaluate(() => new Promise(r => { setTimeout(r); }));        // a redraw after an edit runs on the next tick
const set = async (id, v) => { await p.fill(id, v); await p.press(id, 'Tab'); await tick(); };
const save = async (click, name) => { const [d] = await Promise.all([p.waitForEvent('download'), p.click(click)]); const to = path.join(out, name); await d.saveAs(to); return to; };
let saved, before, csvBefore;

try {
  await step('import a two-cycle .mpt (decimal commas, one row with f = 0) and a CSV through the dialog', async () => {
    await p.setInputFiles('#file-input', [MPT, ARC]);
    await p.waitForSelector('#im-ok:enabled');
    assert.match(await text('#im-count'), /2 spectra: 76 rows used, 1 not usable/);
    assert.match(await text('#im-messages'), /frequency ≤ 0 \(line 5\)/);
    await shot('1-import');
    await p.click('#im-ok');
    await p.locator('dialog h2', { hasText: 'arc_sample.csv' }).waitFor();
    await p.click('#im-ok');
    await p.locator('#datasets li').nth(2).waitFor();
  });
  await step('three spectra are overlaid in all plots, each with its own look', async () => {
    for (const k of ['nyquist', 'mod', 'phase']) assert.equal(await p.locator(`#plot-${k} [data-series]`).count(), 3);
    const looks = await p.$$eval('#plot-nyquist [data-series] > path:first-child', l => l.map(e => e.getAttribute('stroke')));
    assert.equal(new Set(looks).size, 3);
    assert.match(await text('#legend'), /cycle 1[\s\S]*cycle 2[\s\S]*arc_sample/);
  });
  await step('equal axes: the same ohm per pixel on both axes', async () => {
    // grid spacing in px per ohm from the tick labels
    const per = await p.evaluate(() => {
      const num = e => +e.textContent.replace('−', '-'), t = [...document.querySelectorAll('#plot-nyquist svg > text:not(.label)')];
      const x = t.filter(e => e.getAttribute('text-anchor') === 'middle'), y = t.filter(e => e.getAttribute('text-anchor') === 'end');
      return [['x', x], ['y', y]].map(([a, l]) => Math.abs((l.at(-1).getAttribute(a) - l[0].getAttribute(a)) / (num(l.at(-1)) - num(l[0]))));
    });
    near(per[0], per[1], 1e-6);
  });
  await step('contradictory units need a confirmation; Cancel and Escape change nothing', async () => {
    await pickSample('arc_sample');
    const rowText = () => p.locator('#data-table tbody tr').first().innerText(), was = await rowText();
    await p.click('#edit-mapping');
    await p.selectOption('#im-re-unit', 'kohm');
    assert.equal(await p.isEnabled('#im-ok'), false);
    assert.match(await text('#im-messages'), /The file says "Re\/Ohm", but you chose kohm/);
    await p.click('#im-cancel');
    assert.equal(await rowText(), was);
    await p.click('#edit-mapping'); await p.selectOption('#im-sign', 'neg'); await p.keyboard.press('Escape');
    assert.equal(await p.locator('dialog').count(), 0);
    assert.equal(await rowText(), was);
    assert.equal(await sampleCount(), 3);
  });
  await step('invalid frequencies are reported row by row; a cancelled import adds nothing', async () => {
    await p.setInputFiles('#file-input', BAD);
    await p.waitForSelector('#im-count');
    assert.match(await text('#im-messages'), /frequency ≤ 0 \(line 2, 3\); not a number \(line 4\)/);
    assert.equal(await p.locator('.preview tr.quarantined').count(), 3);
    await p.click('#im-cancel');
    assert.equal(await sampleCount(), 3);
  });
  await step('clicking a point selects its row; the row selects the point', async () => {
    const b = await p.locator('#plot-mod [data-series]').last().locator('[data-row]').nth(20).boundingBox();
    await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    const line = await p.locator('#data-table tr.selected td').first().innerText();
    assert.equal(line, String(20 + 2));
    await p.locator('#data-table tbody tr').nth(3).click();
    assert.equal(await p.locator('#data-table tr.selected td').first().innerText(), '5');
    assert.equal(await p.locator('.picked').count(), 3);
  });
  await step('zoom box and reset', async () => {
    const ticks = () => p.$$eval('#plot-nyquist svg text', l => l.map(e => e.textContent).join(' ')), all = await ticks();
    const b = await p.locator('#plot-nyquist svg').boundingBox();
    await p.mouse.move(b.x + 150, b.y + 200); await p.mouse.down(); await p.mouse.move(b.x + 300, b.y + 330, { steps: 5 }); await p.mouse.up();
    assert.notEqual(await ticks(), all);
    await p.locator('#plot-nyquist button', { hasText: 'Reset' }).click();
    assert.equal(await ticks(), all);
  });
  await step('arc method without geometry: R only, with the reason why there is no conductivity', async () => {
    await p.selectOption('#method', 'arc');
    await p.click('#calculate');
    near(read(await text('#out-r')), 208, 2e-3, 'R');
    assert.match(await text('#out-kind'), /graphical estimate/);
    assert.match(await text('#sigma-error'), /Choose the geometry/);
    await p.selectOption('#geo-kind', 'through');
    await set('#geo-thick', '100'); await p.fill('#geo-dThick', '3');
    await p.click('#calculate');                                              // straight from a field: the click must count
    assert.match(await text('#sigma-error'), /Missing: electrode area/);
  });
  await step('conductivity, through-plane: 100 µm / (208 Ω · 2 cm²) in S/cm and S/m', async () => {
    await set('#geo-area', '2'); await set('#geo-dArea', '4');
    await p.click('#calculate');
    near(read(await text('#out-scm')), 100e-4 / (208 * 2), 2e-3, 'S/cm'); near(read(await text('#out-sm')), 100e-4 / (208 * 2) * 100, 2e-3, 'S/m');
    assert.match(await text('#result'), /5\.0 % from thickness, area/);
    await shot('2-result');
  });
  await step('conductivity, in-plane, by the high-frequency intercept, for both cycles', async () => {
    for (const [name, R] of [['cycle 1', 40], ['cycle 2', 32]]) {
      await pickSample(name);
      await p.selectOption('#method', 'hf'); await p.selectOption('#geo-kind', 'in');
      await set('#geo-thick', '50'); await set('#geo-gap', '1'); await set('#geo-width', '0.5');
      await p.click('#calculate');
      near(read(await text('#out-r')), R, 1e-4, 'R'); near(read(await text('#out-scm')), 1 / (R * 0.5 * 50e-4), 1e-3, 'S/cm');
    }
  });
  await step('changing an input marks the result out of date and keeps its value', async () => {
    const R = await text('#out-scm');
    await set('#geo-thick', '55');
    assert.match(await text('#stale'), /Out of date/); assert.equal(await text('#out-scm'), R);
    await set('#geo-thick', '50');
    assert.equal(await p.locator('#stale').count(), 0);
    await pickSample('cycle 1'); await set('#geo-thick', '60');                // stays out of date in the saved project
  });
  await step('export CSV, save the project', async () => {
    await p.click('#tab-results');
    before = await text('#results-table');
    csvBefore = readFileSync(await save('#export-csv', 'results-before.csv'), 'utf8');
    assert.equal(csvBefore.trim().split('\r\n').length, 4); assert.equal(csvBefore.match(/OUT OF DATE/g).length, 1);
    await p.fill('#project-name', 'Acceptance'); await p.press('#project-name', 'Tab');
    assert.match(await text('#unsaved'), /not saved/);
    saved = await save('#save', 'Acceptance.kpa.json');
    assert.equal(await text('#unsaved'), '');
    await shot('3-results');
  });
  await step('unsaved edits are protected', async () => {
    await p.fill('#geo-thick', '61');                                         // still in the field, not yet left
    await p.click('#new');
    assert.match(await text('dialog'), /not saved/);
    await p.locator('dialog button', { hasText: 'Cancel' }).click();
    assert.equal(await sampleCount(), 3);
    let asked = false; p.once('dialog', d => { asked = d.type() === 'beforeunload'; d.dismiss(); });
    await p.close({ runBeforeUnload: true }); await p.waitForTimeout(500);
    assert.equal(asked, true); assert.equal(p.isClosed(), false);
  });
  await step('reopen in a fresh browser: the same samples, results and CSV', async () => {
    p = await open();
    await p.setInputFiles('#project-input', saved);
    await p.waitForSelector('#results-table');
    assert.equal(await text('#results-table'), before);
    assert.equal(await p.inputValue('#project-name'), 'Acceptance'); assert.equal(await text('#unsaved'), '');
    assert.equal(readFileSync(await save('#export-csv', 'results-after.csv'), 'utf8'), csvBefore);
    const again = JSON.parse(readFileSync(await save('#save', 'Acceptance-again.kpa.json'), 'utf8')), first = JSON.parse(readFileSync(saved, 'utf8'));
    delete again.savedAt; delete first.savedAt;
    assert.deepEqual(again, first);
    assert.deepEqual(Buffer.from(first.files[0].base64, 'base64'), readFileSync(MPT), 'original bytes');
    await shot('4-reopened');
  });
  await step('a damaged project is refused and the open one stays', async () => {
    const d = JSON.parse(readFileSync(saved, 'utf8')); d.spectra[0].rows[4].re += 1;
    await p.setInputFiles('#project-input', file('damaged.kpa.json', JSON.stringify(d)));
    await p.locator('#status.error').waitFor();
    assert.match(await text('#status'), /was not opened.*differ from its original file/); assert.equal(await sampleCount(), 3);
  });
  await step('pasted cells without column names: nothing is assumed', async () => {
    await p.click('#paste'); await p.fill('#paste-text', '1000\t5\t2\n100\t5\t20\n10\t5\t200\n'); await p.click('#paste-ok');
    assert.equal(await p.isEnabled('#im-ok'), false);
    for (const [k, v] of [['f', '0'], ['f-unit', 'Hz'], ['re', '1'], ['re-unit', 'ohm'], ['im', '2'], ['im-unit', 'ohm'], ['sign', 'neg']]) await p.selectOption(`#im-${k}`, v);
    await p.click('#im-ok');
    await p.locator('#datasets li').nth(3).waitFor();
    assert.match(await p.locator('#data-table tbody tr').first().innerText(), /1000\s+5\s+−2\s/);
  });
  await step('Quit asks about unsaved work, then stops the server', async () => {
    await p.click('#quit');
    await p.locator('dialog button', { hasText: 'Quit without saving' }).click();
    await p.locator('text=has stopped').waitFor();
    assert.equal(await stopped, 0);
  });
  assert.deepEqual(problems, [], 'errors in the page'); assert.deepEqual(outside, [], 'requests that leave this computer');
  console.log(`# all ${n} steps passed (${browser.browserType().name()} ${browser.version()}, ${process.platform}); no page errors, no outside requests`);
} catch (e) {
  console.error(`not ok ${n + 1} - ${e.stack}\npage errors: ${problems.join(' | ') || 'none'}`);
  await shot('failed').catch(() => {});
  process.exitCode = 1;
} finally { await browser.close(); server.kill(); }
