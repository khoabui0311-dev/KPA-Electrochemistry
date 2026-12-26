// Safe daily work in the real app: which data an action touches, where an import goes, demos, small screens, keyboard.
//   node app/e2e/ux.mjs   (options: see driver.mjs)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { check, file } from './driver.mjs';
import { rawBook, rowsXml } from '../tests/io_util.mjs';
import { freqs, blocking, csv } from '../tests/synthetic.mjs';

const eis = R => file(`gel_${R}.csv`, csv(freqs(1e5, 1, 6), blocking(R, 2e-3))), sweep = Array.from({ length: 40 }, (_, i) => [i < 20 ? i / 20 : (40 - i) / 20, i < 20 ? 1e-3 : -1e-3]);
const status = (t, re) => t.p.waitForFunction(r => new RegExp(r).test(document.querySelector('#status').textContent), re.source);
const saved = async (t, name) => JSON.parse(readFileSync(await t.save('#save', name), 'utf8')), eye = (t, name) => t.p.locator('#datasets li', { hasText: name }).locator('.eye');
const gone = t => t.p.waitForSelector('dialog', { state: 'detached' });

await check('ux: targets of an action', async t => {
  const { step, text, set } = t, p = t.p, thick = async n => { await t.pick(n); return p.inputValue('#geo-thick'); };
  await step('nothing is selected beforehand; names, number and consequences are shown; Cancel changes nothing', async () => {
    await t.load([eis(10), eis(20), eis(30)]); await t.pick('gel_30'); await p.selectOption('#geo-kind', 'through'); await set('#geo-thick', '77'); await set('#geo-area', '1');
    await t.pick('gel_10'); await p.selectOption('#geo-kind', 'through'); await set('#geo-thick', '50'); await set('#geo-area', '1'); const before = (await saved(t, 'ux-a.kpa.json')).spectra;
    await p.click('#copy-geo'); assert.equal(await p.locator('#targets li').count(), 2, 'the open sample is not a target'); assert.equal(await p.locator('#targets li input:checked').count(), 0); assert.equal(await p.isEnabled('#targets-ok'), false);
    assert.match(await text('#targets'), /thickness 50 µm[\s\S]*gel_20\s+plotted · has no geometry yet[\s\S]*gel_30\s+plotted · its own geometry is replaced/); await p.locator('#targets li', { hasText: 'gel_20' }).locator('input').check(); assert.match(await text('#targets-count'), /1 of 2 selected: gel_20/); assert.equal(await text('#targets-ok'), 'Copy geometry to 1 sample'); await t.shot('ux-targets');
    await p.click('#targets-cancel'); assert.deepEqual((await saved(t, 'ux-b.kpa.json')).spectra, before);
  });
  await step('only the chosen sample gets the geometry', async () => { await t.targets('#copy-geo', ['gel_20']); assert.match(await text('#status'), /copied to 1 sample\./); assert.equal(await thick('gel_20'), '50'); assert.equal(await thick('gel_30'), '77'); });
  await step('hiding a sample in the plots neither takes it out of a calculation nor changes its result', async () => {
    await eye(t, 'gel_30').click(); await t.tick(); assert.equal(await p.locator('#plot-nyquist [data-series]').count(), 2); await p.click('#calculate-all'); assert.match(await text('#targets'), /gel_30\s+not plotted · no result yet/); await p.click('#targets-all'); await p.click('#targets-ok'); await gone(t); assert.match(await text('#status'), /3 results calculated/); assert.match(await text('#summary'), /2 of 3 plotted[\s\S]*3 current/);
    await p.click('#calculate-all'); assert.match(await text('#targets-count'), /3 of 3 selected: gel_10, gel_20, gel_30/, 'the last choice, shown again'); await p.click('#targets-plotted'); assert.match(await text('#targets-count'), /2 of 3 selected: gel_10, gel_20$/); await p.keyboard.press('Escape'); await gone(t);
  });
  await step('by keyboard: open, move, select, confirm; the focus comes back', async () => {
    await t.pick('gel_10'); await p.focus('#copy-geo'); await p.keyboard.press('Enter'); await p.waitForSelector('#targets'); await p.focus('#targets-none'); await p.keyboard.press('Space'); await p.keyboard.press('Tab');
    await p.focus('#targets li input'); await p.keyboard.press('Space'); assert.match(await text('#targets-count'), /1 of 2 selected/); await p.focus('#targets-ok'); await p.keyboard.press('Enter'); await gone(t); await t.tick(); assert.equal(await p.evaluate(() => document.activeElement.id), 'copy-geo');
    await eye(t, 'gel_20').focus(); await p.keyboard.press('Space'); await t.tick(); assert.equal(await eye(t, 'gel_20').getAttribute('aria-pressed'), 'false'); assert.equal(await p.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Plot gel_20');
  });
  await step('a refused calculation is listed under Compare and counted below', async () => { await t.pick('gel_20'); await set('#geo-thick', 'x'); await p.selectOption('#method', 'manual'); await set('#manual-r', ''); await p.click('#calculate'); assert.match(await text('#summary'), /1 refused/); await p.click('#compare'); assert.match(await text('#results-table'), /gel_20\s+calculation refused/); });
  await step('figure and data exports say what they hold: also results of samples that are not plotted, name by name', async () => {
    await p.click('#figure'); assert.match(await text('.exp-form'), /Plotted samples: gel_10\./); await p.click('#exp-close'); await p.click('#export-data');
    assert.match(await text('#xd-contents'), /Data of 1 dataset: gel_10\nEIS results \(3\): gel_10, gel_20, gel_30$/); assert.match(await text('#xd-also'), /not plotted: gel_20, gel_30\./); assert.equal(await text('#xd-count'), '1 dataset, 3 results'); await t.shot('ux-export');
    const names = f => p.evaluate(async b64 => { const { openWorkbook } = await import('./src/io/xlsx.mjs'), w = await openWorkbook(Uint8Array.from(atob(b64), c => c.charCodeAt(0))); return Object.fromEntries(w.sheets.map(s => [s.name, [...new Set(s.text.match(/gel_\d+(?!\d|\.csv)/g))].sort()])); }, readFileSync(f).toString('base64'));
    assert.deepEqual(await names(await t.save('#xd-ok', 'ux-plotted.xlsx')), { gel_10: [], 'EIS results': ['gel_10', 'gel_20', 'gel_30'], Provenance: ['gel_10'] }, 'the file holds what the dialog said'); await gone(t);
    await p.click('#export-data'); await p.uncheck('#xd-results'); assert.match(await text('#xd-contents'), /Data of 1 dataset: gel_10$/); assert.equal(await p.locator('#xd-also').isVisible(), false); await p.check('#xd-results'); await p.uncheck('#xd-data'); assert.match(await text('#xd-contents'), /^(?![\s\S]*Data of)[\s\S]*EIS results \(3\): gel_10, gel_20, gel_30$/); assert.match(await text('#xd-also'), /gel_20, gel_30/);
    await p.check('#xd-data'); await p.selectOption('#xd-scope', 'tech'); assert.match(await text('#xd-contents'), /Data of 3 datasets: gel_10, gel_20, gel_30\nEIS results \(3\)/); assert.equal(await p.locator('#xd-also').isVisible(), false); assert.match(await text('dialog'), /not a saved project/); await p.click('#xd-cancel');
  });
  await step('the last choice is offered again for the same action only', async () => {
    await t.targets('#calculate-all'); await gone(t); await t.pick('gel_10'); await p.click('#copy-geo'); assert.match(await text('#targets-count'), /1 of 2 selected: gel_\d+$/, 'its own last choice'); await p.click('#targets-cancel');
    await p.click('#tab-fit'); await p.click('#fit-all'); assert.match(await text('#targets-count'), /^0 of 3 selected\. Nothing is selected for you/); await p.click('#targets-cancel'); await p.click('#calculate-all'); assert.match(await text('#targets-count'), /3 of 3 selected/); await p.click('#targets-cancel');
  });
});

await check('ux: imports and demos', async t => {
  const { step, text, form, tech } = t; let p = t.p;
  const own = file('mine.xlsx', await rawBook({ run: rowsXml([['E (V)', 'I (mA)'], ...sweep.map(([a, b]) => [a, b * 1e3])]), other: rowsXml([['a', 'b'], [1, 2]]) }));
  await step('technique, file, sheet, columns and units stand above the mapping', async () => {
    await tech('cv'); assert.equal(await p.getAttribute('#import', 'aria-label'), 'Import files into CV'); await p.setInputFiles('#file-input', own); await p.waitForSelector('#sheet-list'); assert.match(await text('dialog h2'), /Import into CV/); await p.check('[data-sheet="run"]'); await p.click('#sheets-ok'); await p.waitForSelector('#ds-context');
    assert.match((await text('#ds-context')).replace(/\s+/g, ' '), /Technique CV: .* File mine\.xlsx Sheet run Used as Potential: "E \(V\)" in V.*Current: "I \(mA\)" in mA/); await p.selectOption('#ds-I-unit', ''); assert.match(await text('#ds-context'), /unit not chosen/); assert.equal(await p.isEnabled('#ds-ok'), false); await t.shot('ux-import'); await p.selectOption('#ds-I-unit', 'mA'); assert.equal(await text('#ds-ok'), 'Import into CV'); await p.click('#ds-ok:enabled'); await gone(t); await status(t, /Imported 1 dataset/);
  });
  await step('how it was read: from the dataset, and for the project with the refused files of the session', async () => {
    await p.click('#source-details'); assert.match(await text('#sources'), /mine\.xlsx[\s\S]*run[\s\S]*Potential = E \(V\) \[column A\], V[\s\S]*Rows used\s+40/); await p.click('#sources-close'); assert.equal(await p.evaluate(() => document.activeElement.id), 'source-details');
    await p.setInputFiles('#file-input', file('x.xls', Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1]))); await status(t, /x\.xls/); await p.click('#sources-open'); assert.match(await text('#session-files'), /CV\s+mine\.xlsx › run\s+imported[\s\S]*x\.xls\s+refused/); await t.shot('ux-details'); await p.click('#sources-close');
  });
  await step('a demo asks first; beside own data it is not used, fills in no setting, and the own result stays current', async () => {
    await p.click('#tab-cv-cycles'); await t.form({ def: 'top' }); await t.run(); const was = await saved(t, 'ux-own.kpa.json'); await p.click('#demo'); assert.match(await text('dialog.ask'), /your own data/); await p.locator('dialog.ask button', { hasText: 'Cancel' }).click(); assert.deepEqual((await saved(t, 'ux-own2.kpa.json')).datasets, was.datasets);
    await t.demo(); assert.equal(await p.locator('#datasets li').count(), 7); assert.equal(await p.locator('#datasets li input:checked').count(), 1); assert.equal(await text('#result-state'), 'current'); assert.match(await text('#scope'), /Uses 1 dataset: mine › run/); const now = await saved(t, 'ux-mixed.kpa.json'); assert.deepEqual(now.results, was.results); assert.deepEqual(now.forms, was.forms);
  });
  await step('the eye of a dataset changes the plot, not the calculation; it is saved with the view', async () => {
    await p.click('#tab-data'); const n = await p.locator('#plot-raw-cv-E-I-VA [data-series]').count(); assert.equal(n, 7); await eye(t, 'mine').click(); await t.tick(); assert.equal(await p.locator('#plot-raw-cv-E-I-VA [data-series]').count(), 6); await p.click('#tab-cv-cycles'); assert.equal(await text('#result-state'), 'current');
    const f = await t.save('#save', 'ux-eye.kpa.json'), q = await t.open(); await q.setInputFiles('#project-input', f); await q.waitForSelector('#suite-result'); assert.equal(await eye(t, 'mine').getAttribute('aria-pressed'), 'false'); assert.equal(await t.text('#result-state'), 'current'); const a = JSON.parse(readFileSync(f)), b = await saved(t, 'ux-eye2.kpa.json'); delete a.savedAt; delete b.savedAt; assert.deepEqual(b, a); p = q;
  });
  await step('◉ counts as unsaved; without a result only what is shown is drawn and the rest is named; unticked for calculations, a dataset stays in the plots', async () => {
    const drawn = () => p.locator('[data-series]').count(), use = p.locator('#datasets li', { hasText: 'mine' }).locator('input[type=checkbox]'); assert.equal(await text('#unsaved'), '✓ saved'); await p.click('#tab-cv-storage'); assert.equal(await drawn(), 0); assert.match(await text('#not-drawn'), /not drawn \(◉ is off\): mine › run/);
    await eye(t, 'mine').click(); await t.tick(); assert.equal(await text('#unsaved'), '● not saved'); assert.equal(await drawn(), 1); assert.equal(await p.locator('#not-drawn').count(), 0); await p.click('#tab-data'); assert.equal(await drawn(), 7);
    await use.uncheck(); await t.tick(); assert.equal(await drawn(), 7); assert.equal(await eye(t, 'mine').getAttribute('aria-pressed'), 'true'); await use.check(); await t.tick(); assert.equal(await drawn(), 7); await p.click('#tab-cv-cycles');
  });
  await step('"Open the demo in a new project" asks for unsaved work', async () => { await t.set('#project-name', 'Mine'); await p.click('#demo'); await p.locator('dialog.ask button', { hasText: 'new project' }).click(); await p.locator('dialog.ask h2', { hasText: 'Unsaved changes' }).waitFor(); await p.locator('dialog.ask button', { hasText: 'Cancel' }).click(); assert.equal(await p.inputValue('#project-name'), 'Mine'); assert.equal(await p.locator('#datasets li').count(), 7); });
  await step('results of one calculation side by side, with their states', async () => { await p.click('#result-keep'); await p.click('#run'); await status(t, /: calculated/); await p.click('#compare'); assert.match(await text('#compare-table'), /latest[\s\S]*current[\s\S]*exploratory|kept[\s\S]*exploratory/); assert.match(await text('.side-by-side'), /Definition of E_p/); await tech('gcd'); await t.demo(); await p.click('#tab-gcd-rate'); await t.run(); await p.click('#result-keep'); await p.click('#run'); await status(t, /: calculated/); await p.click('#compare'); await p.waitForSelector('.side-by-side thead th'); assert.equal(await p.locator('.side-by-side thead th').count(), 4); assert.match(await text('.side-by-side tbody'), /ESR from the IR drop[\s\S]*0\.5[\s\S]*straight line through zero/); await t.shot('ux-compare'); });
  await step('an example of the simulation replaces typed settings only after a question', async () => {
    await tech('sim', 'sim-run'); await form({ E: '77' }); await p.click('#preset-plane'); assert.match(await text('dialog.ask'), /Young’s modulus: 77 → /); await p.locator('dialog.ask button', { hasText: 'Keep my settings' }).click(); assert.equal(await p.inputValue('#f-E'), '77'); await t.example('plane'); assert.notEqual(await p.inputValue('#f-E'), '77'); await p.click('#preset-bench'); assert.equal(await p.locator('dialog').count(), 0, 'an untouched example is replaced at once');
  });
  await step('a value that cannot be used opens its group; warnings and the mark stay on the page', async () => {
    await form({ L: '' }); await p.click('#groups-all'); assert.equal(await p.locator('[data-group="Cell"]').getAttribute('open'), ''); await t.example('eutecto'); await form({ geo: '1d', nz: '24', levels: '10', hold: '5', rest: '2', d_top: true }); await t.run(); assert.equal(await text('#result-limit'), 'voltage not resolved'); assert.match(await text('#suite-result'), /do not use this voltage/); await p.click('#compare'); assert.match(await text('#compare-table'), /simulated, not measured[\s\S]*voltage not resolved/); await p.locator('#compare-table .link').first().click(); assert.equal(await p.locator('#suite-result').count(), 1);
  });
});

await check('ux: screens', async t => {
  const { step, text, tech } = t, p = t.p, box = s => p.locator(s).boundingBox(), inView = async s => { const b = await box(s), h = p.viewportSize(); return !!b && b.x >= 0 && b.y >= 0 && b.x + b.width <= h.width + 1 && b.y + b.height <= h.height + 1; };
  await step('closing, resizing by keyboard and mouse, focus: zoom, axes and data stay', async () => {
    await p.click('#demo'); await status(t, /Demo loaded/); await p.uncheck('#equal'); await p.locator('#plot-nyquist button', { hasText: '+' }).click(); const ticks = () => p.$$eval('#plot-nyquist svg text.label', l => l.map(e => e.textContent).join()), view = await ticks(), w = (await box('#center')).width, state = JSON.stringify((await saved(t, 'ux-l.kpa.json')).spectra);
    await p.locator('.grip-side .grip-bar').focus(); await p.keyboard.press('ArrowRight'); assert.ok((await box('#side')).width > 250); await p.click('#toggle-panel'); assert.equal(await p.locator('#panel').isVisible(), false); await p.click('#toggle-panel'); assert.equal(await p.locator('#panel').isVisible(), true);
    const g = await box('.grip-panel .grip-bar'); await p.mouse.move(g.x + 5, g.y + 200); await p.mouse.down(); await p.mouse.move(g.x + 65, g.y + 200, { steps: 4 }); await p.mouse.up(); assert.ok(Math.abs((await box('#panel')).width - 270) < 8);
    await p.click('#focus-plots'); assert.ok((await box('#center')).width > w + 400); assert.equal(await p.locator('#side').isVisible(), false); const h = (await box('#plot-nyquist')).width; await p.locator('#plot-nyquist .wide-button').click(); assert.ok((await box('#plot-nyquist')).width > 1.8 * h); await t.shot('ux-focus'); assert.equal(await ticks(), view); assert.equal(await p.isChecked('#equal'), false);
    await p.locator('#plot-nyquist .wide-button').click(); await p.click('#focus-plots'); assert.equal(await p.locator('#side').isVisible(), true); assert.equal(JSON.stringify((await saved(t, 'ux-l2.kpa.json')).spectra), state);
  });
  // a 1366 x 768 screen at 100, 125 and 150 %
  for (const [w, h] of [[1366, 768], [1093, 614], [911, 512]]) await step(`${w} × ${h}: every sheet and calculation can be reached, the page does not scroll sideways`, async () => {
    await p.setViewportSize({ width: w, height: h }); await tech('eis'); assert.ok(await inView('#tab-results'), 'tabs under the plots'); await p.click('#tab-fit'); await t.tick(); assert.ok((await box('#fit-sheet')).y < h - 100, 'the opened sheet is in view'); await p.locator('#center').evaluate(e => { e.scrollTop = 1e6; }); assert.ok(await inView('#tab-data')); await t.shot(`ux-eis-${w}`);
    for (const id of ['gcd', 'sim']) { await tech(id); const [a, b] = [await p.locator('#tabs').isVisible(), await p.locator('#tab-pick').isVisible()]; assert.notEqual(a, b); if (b) { assert.ok(await inView('#tab-pick')); assert.equal(await p.locator('#tab-pick option').count(), await p.locator('#tabs [role=tab]').count()); await p.selectOption('#tab-pick', id === 'sim' ? 'sim-conv' : 'gcd-rate'); } else { for (const e of await p.locator('#tabs [role=tab]').all()) assert.ok((await e.boundingBox()).x < w); await p.click(`#tab-${id === 'sim' ? 'sim-conv' : 'gcd-rate'}`); } await t.tick(); assert.ok(await inView('#run')); await t.shot(`ux-${id}-${w}`); }
    for (const s of ['#save', '#export-data', '#figure', '#compare', '#import', '#quit']) assert.ok(await inView(s), s); assert.deepEqual(await p.evaluate(() => ['html', '#side', '#panel', '#center'].filter(s => { const e = document.querySelector(s); return e.scrollWidth > e.clientWidth + 1; })), []); assert.match(await text('#summary'), /Piezoionic simulation/);
  });
});

/* Tab forwards and backwards through the page: controls of the workspace that have the focus and are covered at the top, middle or bottom; of a long table the end where it was entered counts */
async function covered(p, key) {
  await p.evaluate(k => { for (const s of ['#side', '#center', '#panel']) document.querySelector(s).scrollTop = k === 'Tab' ? 0 : 1e6; const l = k === 'Tab' ? [document.querySelector('#techs button')] : [...document.querySelectorAll('#panel button, #panel input, #panel select, #panel summary')].filter(e => e.offsetParent && !e.disabled); l.at(-1).focus({ preventScroll: true }); }, key);
  const bad = []; let seen = 0;
  for (let i = 0, out = 0; i < 250 && out < 6; i++) {
    await p.keyboard.press(key);
    const x = await p.evaluate(() => { const e = document.activeElement, q = e.getBoundingClientRect(); if (!e.closest('#side, #center, #panel')) return null; const at = c => { const o = document.elementFromPoint(q.left + Math.min(q.width / 2, 30), q.top + q.height * c); return !!o && e.contains(o); }; return { name: e.id || e.className || e.textContent.slice(0, 20), ok: q.height > 200 ? at(12 / q.height) || at(1 - 12 / q.height) : q.height > 60 ? [0.15, 0.5, 0.85].some(at) : [0.15, 0.5, 0.85].every(at) }; });
    if (!x) { if (seen) out++; continue; } seen++; if (!x.ok) bad.push(x.name);
  }
  assert.ok(seen > 15, `only ${seen} controls were reached`); return bad;
}
await check('ux: keyboard', async t => {
  const { p, step, tech, text } = t;
  for (const id of ['gcd', 'cv', 'sim', 'eis']) { await tech(id); await p.click('#demo'); await p.waitForFunction(() => /Demo loaded/.test(document.querySelector('#status').textContent)); }
  for (const [w, h] of [[1500, 1100], [1366, 768], [1093, 614], [911, 512]]) await step(`${w} × ${h}: a control with the focus is never covered by the Calculate bar, the list of calculations or a table head`, async () => {
    await p.setViewportSize({ width: w, height: h });
    for (const [id, tab] of [['gcd', 'gcd-rate'], ['cv', 'cv-kinetics'], ['sim', 'sim-run'], ['eis', 'fit'], ['eis', 'temp'], ['gcd', 'data']]) {
      await tech(id); if (id !== 'eis' && await p.locator('#tab-pick').isVisible()) await p.selectOption('#tab-pick', tab); else await p.click(`#tab-${tab}`); if (await p.locator('#groups-all', { hasText: 'Open all' }).count()) await p.click('#groups-all');
      for (const key of ['Tab', 'Shift+Tab']) assert.deepEqual(await covered(p, key), [], `${id} ${tab}, ${key}`);
    }
  });
  await step('150 %: typing while tabbing keeps the field in view and the typed values in their fields', async () => {
    await p.setViewportSize({ width: 911, height: 512 }); await tech('gcd'); await p.selectOption('#tab-pick', 'gcd-rate'); await p.locator('#panel input[id$="-current"]').first().focus();
    for (let i = 0; i < 4; i++) { await p.keyboard.type(String(10 + i)); await p.keyboard.press('Tab'); await t.tick(); const seen = await p.evaluate(() => { const e = document.activeElement, q = e.getBoundingClientRect(); return e.closest('#panel') && document.elementFromPoint(q.left + 10, q.top + q.height * 0.85) === e; }); assert.ok(seen, `field ${i}`); await p.keyboard.press('Tab'); await t.tick(); }
    assert.deepEqual(await p.$$eval('#panel input[id$="-current"]', l => l.map(e => e.value)), ['10', '11', '12', '13']);
  });
});
