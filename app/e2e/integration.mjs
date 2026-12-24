// Excel, Piezo-EIS and simulation studies in one project, in the real app: import, calculate, export, save, open again.
//   node app/e2e/integration.mjs     (see driver.mjs for the options)
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { check, file, near } from './driver.mjs';
import { rawBook, rowsXml } from '../tests/io_util.mjs';
import { freqs, arc, csv } from '../tests/synthetic.mjs';
import { LIBRARY_COMMIT, LIBRARY_PINS } from '../src/version.mjs';

const rows = text => text.trim().split('\n').map((l, i) => l.split(',').map(c => (i ? +c : c))), PIN = n => LIBRARY_PINS[`toolbox/${n}.mjs`].commit;
await check('integration: one project', async t => {
  const { step, tech, form, run, text, save, shot } = t, p = t.p, seen = {}, tables = async () => (await t.p.locator('#suite-result table').allTextContents()).join('\n'), state = () => text('#result-state');
  const time = Array.from({ length: 60 }, (_, i) => i * 0.25), rec = ['Time (s),Voltage (mV)', ...time.map(x => `${x},${(5 * Math.exp(-x / 6)).toFixed(6)}`)].join('\n');
  const book = file('cell.xlsx', await rawBook({ 'gel A': rowsXml(rows(csv(freqs(1e6, 1, 10), arc(50, 1000, 1e-5)))), 'gel B': rowsXml(rows(csv(freqs(1e6, 1, 10), arc(80, 400, 1e-5)))), record: rowsXml(rows(rec)) }));
  const cells = f => p.evaluate(async b64 => (await (await import('./src/io/xlsx.mjs')).openWorkbook(Uint8Array.from(atob(b64), c => c.charCodeAt(0)))).sheets.map(s => s.text).join('\n'), readFileSync(f).toString('base64'));
  const sheet = async (name, ok) => { await p.setInputFiles('#file-input', book); await p.waitForSelector('#sheet-list'); await p.check(`[data-sheet="${name}"]`); await p.click('#sheets-ok'); await p.click(`${ok}:enabled`); await p.waitForSelector('dialog', { state: 'detached' }); await t.tick(); };
  await step('impedance from a sheet, fitted, confirmed by the user, conductivity of the gel', async () => {
    await sheet('gel A', '#im-ok'); await p.click('#tab-fit'); await t.set('#fit-circuit', 'R1-p(R2,C1)'); await p.click('#fit-run'); await p.waitForFunction(() => document.querySelector('#fit-verdicts') && !document.querySelector('#fit-cancel'));
    await tech('piezo', 'pz-eis'); assert.equal(await p.locator('#f-fit').inputValue(), ''); await p.locator('#f-fit').selectOption({ index: 1 }); await form({ model: 'interface', Rb: 'R1', Rp: 'R2', Q: 'C1', cell: 'symmetric', geo: 'stack', L: '2', A: '4' }); await p.locator('#f-okFit').selectOption({ index: 1 }); await t.tick(); await run();
    near(+(await t.cells('How each value was obtained', 'Value'))[0], 1e-3, 1e-4); seen['pz-eis'] = await tables(); assert.match(seen['pz-eis'], /gel A/); });
  await step('a recording from another sheet of the same workbook, compared with the model', async () => {
    await tech('sim'); await sheet('record', '#ds-ok'); await p.click('#tab-sim-score'); await p.click('#preset-charged'); await t.tick(); await form({ geo: '1d', nz: '24', levels: '10', hold: '10', rest: '5', d_top: true, s_shift: '0', s_from: '1', s_to: '12', s_w: 'points', s_align: 'none', s_scale: 'no' }); await run(); seen['sim-score'] = await tables(); });
  await step('a voltage that is not resolved carries its mark on the page and in CSV, Excel and record', async () => {
    await p.click('#tab-sim-run'); await p.click('#preset-eutecto'); await t.tick(); await form({ geo: '1d', nz: '24', levels: '10', hold: '5', rest: '2', d_top: true }); await run(); assert.match(await text('#suite-result'), /not resolved/i); seen['sim-run'] = await tables(); await shot('integration-limit');
    assert.match(readFileSync(await save('#result-csv', 'limit.csv'), 'utf8'), /VOLTAGE NOT RESOLVED/); assert.ok(JSON.parse(readFileSync(await save('#result-json', 'limit.json'), 'utf8')).limit); assert.match(await cells(await save('#result-xlsx', 'limit.xlsx')), /VOLTAGE NOT RESOLVED/); });
  await step('the whole project as one workbook: every tool with its own Library commit, the sheets of the source, the mark', async () => {
    await p.click('#export-data'); await p.selectOption('#xd-scope', 'project'); const all = await cells(await save('#xd-ok', 'project.xlsx')); for (const c of [LIBRARY_COMMIT, PIN('kpa_piezo_eis'), PIN('kpa_pzsim_analysis')]) assert.ok(all.includes(c), c); assert.match(all, /VOLTAGE NOT RESOLVED/); assert.match(all, /gel A/); assert.match(all, /record/); });
  let saved; await step('saved: a file with a workbook is version 4', async () => { saved = await save('#save', 'integration.kpa.json'); assert.equal(JSON.parse(readFileSync(saved, 'utf8')).version, 4); });
  await step('opened in a new window: the same numbers, nothing calculated again; what depends on other settings says so', async () => {
    const q = await t.open(); await q.setInputFiles('#project-input', saved); await q.waitForFunction(() => /Opened/.test(document.querySelector('#status').textContent)); assert.match(await text('#status'), /not recalculated/);
    for (const [id, tab, want] of [['piezo', 'pz-eis', 'current'], ['sim', 'sim-run', 'current'], ['sim', 'sim-score', 'out of date']]) { await tech(id, tab); assert.equal(await tables(), seen[tab], tab); assert.equal(await state(), want, tab); } });
});
