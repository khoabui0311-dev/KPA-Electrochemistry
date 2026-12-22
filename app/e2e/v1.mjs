// End-to-end check of circuit fits, temperature series and figure export in the real app.
//   node app/e2e/v1.mjs        (options: see driver.mjs)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { check, file, near, read } from './driver.mjs';
import { freqs, csv } from '../tests/synthetic.mjs';

// one membrane at five temperatures: R_s = 5 ohm, sigma(T) = 40 exp(-Ea / RT) S/cm with Ea = 25 kJ/mol; 50 um, 1 cm2
const EA = 25000, sigma = C => 40 * Math.exp(-EA / (8.314462618 * (C + 273.15))), Rm = C => 50e-4 / sigma(C), TEMPS = [30, 45, 60, 75, 90], w = f => 2 * Math.PI * f;
const z = R => f => { const Q = 1e-8 * w(f), a = 1 / R, d = a * a + Q * Q, m = 1 / (1e-4 * w(f) ** 0.9); return [5 + a / d + m * Math.cos(0.45 * Math.PI), -Q / d - m * Math.sin(0.45 * Math.PI)]; };
const FILES = TEMPS.map(C => file(`membrane_${C}C.csv`, csv(freqs(1e7, 1, 8), z(Rm(C)))));
const C = 'R1-p(R2,CPE1)-CPE2';

await check('v1.0', async t => {
  const { step, text, set, tick } = t; let p = t.p;
  await step('import five spectra', async () => { await t.load(FILES); assert.equal(await p.locator('#datasets li').count(), 5); });
  await step('a circuit that cannot be read is refused; a preset is drawn and listed', async () => {
    await t.pick('membrane_30C'); await p.click('#tab-fit');
    await set('#fit-circuit', 'R1-p(R2'); assert.match(await text('#fit-circuit-error'), /cannot be read/); assert.equal(await p.isEnabled('#fit-run'), false);
    await set('#fit-circuit', C); assert.equal(await p.locator('svg.topology rect').count(), 4); assert.equal(await p.locator('#fit-params tbody tr').count(), 6);
  });
  await step('fit without choosing a resistor: parameters, but no conductivity', async () => {
    await p.click('#fit-run'); await p.waitForSelector('#fit-verdicts');
    near(read(await text('#fit-R2')), Rm(30), 1e-4, 'R2'); near(read(await text('#fit-R1')), 5, 1e-4, 'R1');
    assert.equal(await p.isEnabled('#fit-sigma'), false); assert.equal(await p.locator('#plot-nyquist .fitline').count(), 1);
  });
  await step('choosing R2 makes the fit out of date; after a new fit the conductivity uses R2 only', async () => {
    await p.check('[id="use-R2"]'); await p.waitForSelector('#fit-stale'); await p.click('#fit-run'); await p.waitForSelector('#fit-stale', { state: 'detached' });
    await p.selectOption('#geo-kind', 'through'); await set('#geo-thick', '50'); await set('#geo-area', '1');
    await p.click('#fit-sigma'); near(read(await text('#fit-result-out-scm')), sigma(30), 1e-3, 'S/cm'); assert.match(await text('#fit-result'), /R \(R2\)/);
    await t.shot('v1-1-fit');
  });
  await step('stopping a fit changes nothing; settings changed during a fit throw it away', async () => {
    const was = await text('#fit-params');
    await p.evaluate(() => { document.getElementById('fit-run').click(); document.getElementById('fit-cancel').click(); }); await tick();
    assert.match(await text('#status'), /stopped/); assert.equal(await text('#fit-params'), was);
    await p.evaluate(() => { document.getElementById('fit-run').click(); const e = document.getElementById('fit-fmin'); e.value = '2'; e.dispatchEvent(new Event('change')); });
    await p.locator('#status', { hasText: 'thrown away' }).waitFor(); await p.waitForSelector('#fit-stale');
    await set('#fit-fmin', ''); assert.equal(await p.locator('#fit-stale').count(), 0);
  });
  await step('leaving out a point marks the fit out of date', async () => {
    const b = await p.locator('#plot-mod [data-series]').last().locator('[data-row]').nth(12).boundingBox(); await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await p.click('#fit-exclude'); assert.match(await text('#fit-include'), /1 left out/); await p.waitForSelector('#fit-stale'); await p.click('#fit-include'); await tick(); assert.equal(await p.locator('#fit-stale').count(), 0);
  });
  await step('copy the circuit and fit all samples', async () => {
    await p.click('#fit-copy'); await p.click('#copy-geo'); await p.click('#fit-all'); await p.locator('#status', { hasText: '5 fits finished' }).waitFor();
    for (const c of TEMPS) { await t.pick(`membrane_${c}C`); await p.click('#fit-sigma'); near(read(await text('#fit-result-out-scm')), sigma(c), 1e-3, `${c} C`); }
  });
  //NEXT
  await step('save and reopen: the same fits and results', async () => {
    await p.click('#tab-results'); const before = await text('#results-table'), csv1 = readFileSync(await t.save('#export-csv', 'v1-a.csv'), 'utf8'), saved = await t.save('#save', 'v1.kpa.json');
    p = await t.open(); await p.setInputFiles('#project-input', saved); await p.waitForSelector('#results-table');
    assert.equal(await text('#results-table'), before); assert.equal(readFileSync(await t.save('#export-csv', 'v1-b.csv'), 'utf8'), csv1); assert.equal(await text('#unsaved'), '');
    const a = JSON.parse(readFileSync(saved)), b = JSON.parse(readFileSync(await t.save('#save', 'v1-again.kpa.json'))); delete a.savedAt; delete b.savedAt; assert.deepEqual(b, a);
  });
});
