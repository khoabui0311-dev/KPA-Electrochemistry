// End-to-end check of the techniques next to EIS, in the real app.   node app/e2e/suite.mjs   (options: see driver.mjs)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { check, file, near } from './driver.mjs';
import { demoCv } from '../src/suite/cv.mjs';

await check('suite: CV', async t => {
  const { step, tech, bring, form, run, value, cells, text, shot, save } = t; const p = t.p, files = demoCv().map(f => file(f.name, f.text));
  await step('import a scan-rate series; the rates come from the file names and are shown', async () => {
    await tech('cv');
    await bring(files, async () => { assert.match(await text('dialog .meta-fields'), /from the file name/); });
    assert.equal(await p.locator('#datasets li').count(), 6); assert.match(await text('#datasets'), /100 mV\/s/); await shot('cv-data');
  });
  await step('cycles and peaks', async () => { await p.click('#tab-cv-cycles'); await run(); assert.equal((await cells('Cycles and peaks', 'Cycle')).length, 12); near(+(await cells('Cycles and peaks', 'E_pa'))[1], 0.4, 1e-3); });
  await step('Dunn gives the k₁ the data were made with', async () => { await p.click('#tab-cv-dunn'); await run(); assert.equal((await text('#result-values')).includes('yes'), true); const s = +(await cells('Contributions', 'Surface part'))[5]; near(s, 100 * 2 * 0.02 * 0.79, 1e-4); await shot('cv-dunn'); });
  await step('Trasatti, kinetics, storage', async () => {
    await p.click('#tab-cv-trasatti'); await run(); near(await value('Outer charge q*_outer'), 1000 * 0.02 * 0.79, 1e-3);
    await p.click('#tab-cv-kinetics'); await p.click('#run'); await p.waitForSelector('#panel .msg.error'); assert.match(await text('#panel'), /Choose: System/);
    await form({ system: 'solution', model: 'rev', A: '1', C: '1' }); await run(); near(await value('b-value of the peak currents'), 0.5, 1e-3); await shot('cv-kinetics');
    await p.click('#tab-cv-storage'); await form({ setup: '3E', per: 'none' }); await run(); assert.equal((await cells('Storage', 'Capacitance')).length, 6);
  });
  await step('leaving out a dataset makes the result out of date; nothing is recalculated', async () => {
    await p.click('#tab-cv-dunn'); await p.locator('#datasets input').first().uncheck(); await p.waitForFunction(() => document.querySelector('#result-state').textContent === 'out of date');
    await p.locator('#datasets input').first().check(); await p.waitForFunction(() => document.querySelector('#result-state').textContent === 'current');
  });
  await step('CSV, record, figure', async () => {
    const c = readFileSync(await save('#result-csv', 'dunn.csv'), 'utf8'); assert.match(c, /KPA-CV-01/); assert.match(c, /File SHA-256/); assert.match(c, /Fit at every potential/);
    const j = JSON.parse(readFileSync(await save('#result-json', 'dunn.json'), 'utf8')); assert.equal(j.workflow, 'cv-dunn'); assert.equal(j.status, 'current');
    await p.click('#figure'); await p.waitForSelector('#export svg'); const s = readFileSync(await save('#exp-svg', 'dunn.svg'), 'utf8'); assert.match(s, /KPA-CV-01/); await save('#exp-png', 'dunn.png'); await p.click('#exp-close');
  });
  await step('save, start new, open: the same results, still current', async () => {
    const f = await save('#save', 'cv.kpa.json'); await p.click('#new'); await p.waitForFunction(() => !document.querySelector('#suite-result')); await p.setInputFiles('#project-input', f); await p.waitForSelector('#suite-result');
    assert.equal(await text('#result-state'), 'current'); assert.equal(await p.locator('#datasets li').count(), 6);
  });
});
