// The first screen, unsaved work after a crash, and files that belong to another technique, in the real app. Synthetic data.
import assert from 'node:assert/strict';
import { check, file } from './driver.mjs';

const mpt = (technique, head, rows) => ['EC-Lab ASCII FILE', 'Nb header lines : 6', '', technique, '', head.join('\t'), ...rows.map(r => r.join('\t'))].join('\r\n');
const tri = Array.from({ length: 401 }, (_, k) => (k <= 200 ? k : 400 - k) / 200);
const CV = file('start-cv.mpt', mpt('Cyclic Voltammetry', ['time/s', 'Ewe/V', '<I>/mA', 'cycle number'], tri.map((E, k) => [(k * 0.1).toFixed(2), E.toFixed(4), (k <= 200 ? 1 : -1).toFixed(3), 1])));
const EIS = file('start-eis.mpt', mpt('Potentio Electrochemical Impedance Spectroscopy', ['freq/Hz', 'Re(Z)/Ohm', '-Im(Z)/Ohm'], Array.from({ length: 30 }, (_, k) => { const f = 10 ** (5 - k / 6), w = 2 * Math.PI * f * 1e-4; return [f.toExponential(5), (5 + 10 / (1 + w * w)).toExponential(6), (10 * w / (1 + w * w)).toExponential(6)]; })));
const status = (t, re) => t.p.waitForFunction(r => new RegExp(r).test(document.querySelector('#status').textContent), re.source);
const kept = p => p.waitForFunction(() => /^copy kept/.test(document.querySelector('#kept').textContent));

await check('start: files of another technique', async t => {
  const { p, step, text } = t, pressed = () => p.locator('#techs [aria-pressed=true]').innerText();
  await step('files dropped on the home screen go to their technique without a question', async () => {
    await p.click('#home'); await p.setInputFiles('#file-input', CV); await p.waitForSelector('#ds-ok:enabled'); await p.keyboard.press('Escape'); await p.waitForSelector('dialog', { state: 'detached' }); assert.equal(await p.locator('#start').count(), 1);
  });
  await step('the first screen offers what can be done; the kinds of files are named', async () => {
    assert.match(await text('#start'), /Open your measurements[\s\S]*\.mpr and \.mpt/); assert.equal(await p.locator('#left-behind').count(), 0); await t.shot('start-1');
    const [c] = await Promise.all([p.waitForEvent('filechooser'), p.click('#start-import')]); assert.equal(c.isMultiple(), true); assert.match(await p.getAttribute('#file-input', 'accept'), /\.mpr/);
    await p.click('#start-paste'); await p.waitForSelector('dialog'); await p.keyboard.press('Escape'); await p.waitForSelector('dialog', { state: 'detached' }); await p.click('#tech-eis');
  });
  await step('a CV dropped on EIS: Cancel changes nothing', async () => { await p.setInputFiles('#file-input', CV); await p.locator('dialog.ask', { hasText: 'this is CV data' }).waitFor(); await t.shot('start-2'); await p.locator('dialog button', { hasText: 'Cancel' }).click(); await status(t, /Cancelled/); assert.match(await pressed(), /EIS/); });
  await step('or it opens in CV, with the scan rate measured from its time column', async () => {
    await p.setInputFiles('#file-input', CV); await p.locator('dialog button', { hasText: 'Open in CV' }).click(); await p.waitForSelector('#ds-ok:enabled'); assert.equal(await p.inputValue('#ds-meta-rate'), '50'); assert.match(await text('.meta-fields'), /measured from the time column/);
    await p.click('#ds-ok'); await status(t, /Imported 1 dataset/); assert.match(await pressed(), /CV/); assert.equal(await p.inputValue('#meta-rate'), '50');
  });
  await step('a mixed batch goes to both techniques, and the status says so for each', async () => {
    await p.setInputFiles('#file-input', [CV, EIS]); await p.locator('dialog button', { hasText: 'Each in its own' }).click(); await p.click('#ds-ok:enabled'); await p.click('#im-ok:enabled'); await status(t, /CV: Imported 1 dataset.*EIS: Imported 1 spectrum/);
    assert.equal(await p.locator('#datasets li').count(), 1); await t.tech('cv'); assert.equal(await p.locator('#datasets li').count(), 2);
  });
  await step('when the last file of a mixed batch is cancelled, the technique with the new data is shown', async () => { await t.tech('eis'); await p.setInputFiles('#file-input', [CV, EIS]); await p.locator('dialog button', { hasText: 'Each in its own' }).click(); await p.click('#ds-ok:enabled'); await p.waitForSelector('#im-ok'); await p.keyboard.press('Escape'); await status(t, /CV: Imported 1 dataset.*EIS: 1 file cancelled/); assert.match(await pressed(), /CV/); });
  await step('"Stay" opens the usual dialog', async () => { await t.tech('eis'); await p.setInputFiles('#file-input', CV); await p.locator('dialog button', { hasText: 'Stay in EIS' }).click(); await p.waitForSelector('#im-ok'); await p.keyboard.press('Escape'); await status(t, /cancelled/); });
});

await check('start: unsaved work after a crash', async t => {
  let { p } = t; const { step, text } = t, ctx = p.context();
  const again = async old => { const q = await ctx.newPage(); q.setDefaultTimeout(10000); await q.goto(t.url); await q.waitForSelector('#start'); if (old) await old.close({ runBeforeUnload: false }); t.p = p = q; return q; };
  await step('a copy is kept a moment after a change', async () => { await t.load([EIS]); await t.set('#project-name', 'Gel 1'); assert.equal(await text('#kept'), 'copy pending…'); await kept(p); assert.equal(await text('#unsaved'), '● not saved'); });
  await step('a new change is pending until the copy holds it', async () => { await t.set('#project-name', 'Gel 0'); assert.equal(await text('#kept'), 'copy pending…'); await t.set('#project-name', 'Gel 1'); await kept(p); });
  await step('a second window does not offer the work of a living one', async () => { const first = p, q = await again(); await q.waitForTimeout(400); assert.equal(await q.locator('#left-behind').count(), 0); await q.close(); t.p = p = first; });
  await step('the window dies: the next start offers the work', async () => { await p.close({ runBeforeUnload: false }); await again(); await p.waitForSelector('#left-behind'); assert.match(await text('#left-behind'), /Gel 1[\s\S]*1 spectrum/); await t.shot('start-3'); });
  await step('Restore brings it back as unsaved work with a copy of its own', async () => {
    await p.locator('#left-behind button', { hasText: 'Restore' }).click(); await status(t, /Restored "Gel 1"/); assert.equal(await p.inputValue('#project-name'), 'Gel 1'); assert.equal(await p.locator('#datasets li').count(), 1); assert.equal(await text('#unsaved'), '● not saved'); await kept(p);
    await p.close({ runBeforeUnload: false }); await again(); await p.waitForSelector('#left-behind'); assert.equal(await p.locator('#left-behind li').count(), 1);
  });
  await step('saved work is not offered', async () => { await p.locator('#left-behind button', { hasText: 'Restore' }).click(); await status(t, /Restored/); await t.save('#save', 'gel.kpa.json'); assert.equal(await text('#unsaved'), '✓ saved'); await p.waitForTimeout(200); await again(p); await p.waitForTimeout(400); assert.equal(await p.locator('#left-behind').count(), 0); });
  await step('a download that may not have been written keeps the work: offered again with the name of the file', async () => {
    await t.load([EIS]); await t.set('#project-name', 'Gel 2'); await kept(p); const [d] = await Promise.all([p.waitForEvent('download'), p.click('#save')]); await d.cancel();
    assert.equal(await text('#unsaved'), '● save requested'); assert.match(await text('#status'), /does not say whether it was written/); await kept(p); await p.waitForTimeout(1800);
    await p.setViewportSize({ width: 911, height: 512 }); for (const id of ['#save-confirm', '#quit']) { const c = await p.locator(id).boundingBox(); assert.ok(c.x + c.width <= 911, id); } await p.setViewportSize({ width: 1500, height: 1100 });
    await p.click('#new'); assert.match(await text('dialog'), /Look for it there first/); await p.locator('dialog button', { hasText: 'Cancel' }).click(); assert.equal(await p.locator('#datasets li').count(), 1);
    await p.close({ runBeforeUnload: false }); await again(); await p.waitForSelector('#left-behind'); assert.match(await text('#left-behind'), /Gel 2[\s\S]*Sent to the download folder as Gel 2\.kpa\.json/);
  });
  await step('opening the saved file proves that it is there: its copy goes', async () => {
    await p.locator('#left-behind button', { hasText: 'Restore' }).click(); await status(t, /Restored/); const [d] = await Promise.all([p.waitForEvent('download'), p.click('#save')]), f = file('gel2.kpa.json', ''); await d.saveAs(f); await kept(p); await p.waitForTimeout(1800);
    await p.close({ runBeforeUnload: false }); await again(); await p.waitForSelector('#left-behind'); await p.setInputFiles('#project-input', f); await status(t, /Opened/); assert.equal(await text('#unsaved'), '✓ saved'); await p.waitForTimeout(200); await again(p); await p.waitForTimeout(400); assert.equal(await p.locator('#left-behind').count(), 0);
  });
  await step('Delete asks first', async () => {
    await t.load([EIS]); await kept(p); await p.close({ runBeforeUnload: false }); await again(); await p.locator('#left-behind button', { hasText: 'Delete' }).click(); await p.locator('dialog button', { hasText: 'Keep it' }).click(); assert.equal(await p.locator('#left-behind li').count(), 1);
    await p.locator('#left-behind button', { hasText: 'Delete' }).click(); await p.locator('dialog button', { hasText: 'Delete' }).click(); await p.waitForSelector('#left-behind', { state: 'detached' }); await again(p); await p.waitForTimeout(400); assert.equal(await p.locator('#left-behind').count(), 0);
  });
  await step('a copy that cannot be written is said in the status, and beside the name at every width', async () => {
    await p.evaluate(() => { IDBObjectStore.prototype.put = () => { throw new DOMException('no space', 'QuotaExceededError'); }; }); await t.load([EIS]); await status(t, /cannot keep a recovery copy/);
    for (const [width, height] of [[1366, 768], [1093, 614], [911, 512]]) { await p.setViewportSize({ width, height }); await t.tick(); const b = await p.locator('#kept').boundingBox(); assert.ok(b && b.x >= 0 && b.x + b.width <= width && b.y + b.height <= height, `${width}: ${JSON.stringify(b)}`); assert.match(await text('#kept'), /no recovery copy/); for (const id of ['#save', '#quit']) { const c = await p.locator(id).boundingBox(); assert.ok(c.x + c.width <= width, `${id} at ${width}`); } await t.shot(`start-fail-${width}`); }
    await p.setViewportSize({ width: 1500, height: 1100 }); await t.set('#project-name', 'Gel 3'); assert.match(await text('#kept'), /no recovery copy/, 'a new change does not hide the failure'); await again(p);
  });
  await step('the demo alone leaves no copy', async () => { await p.click('#start-demo'); await status(t, /Demo loaded/); await p.waitForTimeout(2000); assert.equal(await text('#kept'), ''); });
});
