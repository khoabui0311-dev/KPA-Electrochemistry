// A project of version 2.0.1 with piezoionic data in the app that no longer has that part: opened, worked on, saved, opened again.
//   node app/e2e/saved.mjs     (see driver.mjs for the options)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { check, file } from './driver.mjs';
import { rawBook, rowsXml } from '../tests/io_util.mjs';

const OLD = fileURLToPath(new URL('../../fixtures/synthetic/project/saved_by_2.0.1.kpa.json', import.meta.url)), gone = o => JSON.stringify([o.datasets.filter(d => ['piezo', 'load'].includes(d.kind)), o.results.filter(r => /^(pz|sim)-/.test(r.workflow))]);
await check('saved: piezoionic data of an earlier version', async t => {
  const { step, tech, run, text, save, shot } = t, p = t.p, opened = q => q.waitForFunction(() => /Opened/.test(document.querySelector('#status').textContent)), old = JSON.parse(readFileSync(OLD, 'utf8')); let now;
  await step('no screen, card or button of it; the project opens and says what is not shown', async () => {
    assert.deepEqual(await p.locator('#techs button').evaluateAll(l => l.map(e => e.id)), ['eis', 'cv', 'gcd', 'cat', 'ely', 'rfb', 'film'].map(x => `tech-${x}`));
    await p.setInputFiles('#project-input', OLD); await opened(p); assert.match(await text('#status'), /2 recordings and 3 results of it are not shown\. They stay in the project file/); assert.equal(await p.locator('#tech-eis[aria-pressed=true]').count(), 1); assert.match(await text('#datasets'), /gel/); await shot('saved-opened');
  });
  await step('the CV result is current; the polarization curve is taken over by another technique', async () => {
    await tech('cv', 'cv-storage'); assert.equal(await text('#result-state'), 'current'); await tech('cat'); await p.locator('#adopt').selectOption({ label: 'polarization' }); await t.tick(); assert.match(await text('#datasets'), /polarization/);
  });
  await step('new data from a workbook, calculated and saved: the old part is in the file as it was', async () => {
    const row = (_, i) => [i < 20 ? i / 20 : (40 - i) / 20, i < 20 ? 1 : -1]; await tech('cv', 'data'); await p.setInputFiles('#file-input', file('cv.xlsx', await rawBook({ run: rowsXml([['E (V)', 'I (mA)'], ...Array.from({ length: 40 }, row)]) }))); await p.click('#ds-ok:enabled'); await p.waitForSelector('dialog', { state: 'detached' }); await t.set('#meta-rate', '50'); await p.click('#tab-cv-storage'); await run();
    const f = await save('#save', 'saved.kpa.json'); now = JSON.parse(readFileSync(f, 'utf8')); assert.equal(now.version, 4); assert.equal(gone(now), gone(old)); assert.equal(now.datasets.length, old.datasets.length + 1);
    const q = await t.open(); await q.setInputFiles('#project-input', f); await opened(q); assert.match(await t.text('#status'), /3 results of it are not shown/); await t.tech('cv', 'cv-storage'); assert.equal(await t.text('#result-state'), 'current');
  });
});
