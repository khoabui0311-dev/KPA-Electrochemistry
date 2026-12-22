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
    const pt = p.locator('#plot-mod [data-series]').last().locator('[data-row]').nth(12); await pt.scrollIntoViewIfNeeded(); const b = await pt.boundingBox(); await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await p.click('#fit-exclude'); assert.match(await text('#fit-include'), /1 left out/); await p.waitForSelector('#fit-stale'); await p.click('#fit-include'); await tick(); assert.equal(await p.locator('#fit-stale').count(), 0);
  });
  await step('copy the circuit and fit all samples', async () => {
    await p.click('#fit-copy'); await p.click('#copy-geo'); await p.click('#fit-all'); await p.locator('#status', { hasText: '5 fits finished' }).waitFor();
    for (const c of TEMPS) { await t.pick(`membrane_${c}C`); await p.click('#fit-sigma'); near(read(await text('#fit-result-out-scm')), sigma(c), 1e-3, `${c} C`); }
  });
  await step('temperature series: declared temperatures, Ea in kJ/mol and eV, unsupported VTF withheld', async () => {
    await p.click('#tab-temp'); await p.fill('#temp-group-name', 'Membrane A'); await p.click('#temp-group'); await p.waitForSelector('#temp-run');
    await p.click('#temp-names'); await tick(); await p.click('#temp-run'); assert.match(await text('#temp-errors'), /Choose which conductivity/);
    await p.selectOption('#temp-source', 'fit'); await tick(); await p.click('#temp-run'); await p.waitForSelector('#temp-result');
    const ea = await text('#arr-ea'); near(+ea.match(/Ea = ([\d.]+)/)[1], 25, 1e-3, 'Ea'); assert.match(await text('#temp-result'), /= 0\.2591.* eV/); assert.match(await text('#vtf-withheld'), /not given/);
    await t.shot('v1-2-temperature');
  });
  await step('a changed temperature marks the series out of date; invalid temperatures are refused', async () => {
    const cell = p.locator('#temp-members tbody tr').first().locator('input.num'), was = await text('#arr-ea');
    await cell.fill('-300'); await cell.press('Tab'); await p.waitForSelector('#temp-stale'); assert.equal(await text('#arr-ea'), was);
    await p.click('#temp-run'); assert.match(await text('#temp-errors'), /below absolute zero/);
    await cell.fill('30'); await cell.press('Tab'); await p.waitForSelector('#temp-stale', { state: 'detached' });
  });
  await step('export figures: SVG and PNG with the chosen size, and warnings for cut-off points', async () => {
    const pngSize = f => { const b = readFileSync(f); assert.equal(b.toString('latin1', 1, 4), 'PNG'); return [b.readUInt32BE(16), b.readUInt32BE(20), b.length]; };
    await p.click('#figure'); assert.equal(await p.inputValue('#exp-kind'), 'arrhenius');
    for (const kind of ['arrhenius', 'sigma', 'tempres', 'nyquist', 'bode', 'fitres']) {
      await p.selectOption('#exp-kind', kind); await p.fill('#exp-widthMm', '100'); await p.fill('#exp-dpi', '300');
      const s = readFileSync(await t.save('#exp-svg', `v1-${kind}.svg`), 'utf8'), [w0, h0, len] = pngSize(await t.save('#exp-png', `v1-${kind}.png`));
      assert.match(s, /^<\?xml[^>]*>\s*<svg [^>]*width="100mm" height="70mm"/); assert.deepEqual([w0, h0], [1181, 827], kind); assert.ok(len > 5000, `${kind} is not empty`);
      assert.equal(await p.evaluate(x => new DOMParser().parseFromString(x, 'image/svg+xml').querySelectorAll('parsererror').length, s), 0);
      assert.equal((s.match(/data-series=/g) || []).length, { arrhenius: 2, sigma: 2, tempres: 1, nyquist: 10, bode: 20, fitres: 10 }[kind], kind);
    }
    await p.selectOption('#exp-kind', 'nyquist'); await p.fill('#exp-xMax', '0.006'); assert.match(await text('#exp-notes'), /outside the axis limits/);
    await t.shot('v1-3-export'); await p.fill('#exp-widthMm', ''); assert.equal(await p.isEnabled('#exp-svg'), false); await p.click('#exp-close');
    assert.match(readFileSync(await t.save('#temp-csv', 'v1-series.csv'), 'utf8'), /Ea,2[45]\.\d+,[\d.e-]+,kJ\/mol/);
  });
  await step('a .mpr file is refused with the reason; the comparison page answers', async () => {
    await p.setInputFiles('#file-input', { name: 'x.mpr', mimeType: 'application/octet-stream', buffer: Buffer.from('BIO-LOGIC MODULAR FILE') });
    await p.waitForFunction(() => /x\.mpr: this \.mpr file cannot be read/.test(document.body.innerText)); assert.equal(await p.locator('#datasets li').count(), 5);
    const q = await p.context().newPage(); await q.goto(new URL('mpr_check.html', p.url()).href);
    await q.setInputFiles('#mpr', { name: 'x.mpr', mimeType: 'application/octet-stream', buffer: Buffer.from('BIO-LOGIC MODULAR FILE') }); await q.setInputFiles('#mpt', { name: 'x.mpt', mimeType: 'text/plain', buffer: Buffer.from('EC-Lab ASCII FILE') });
    await q.click('#compare'); await q.waitForFunction(() => /NOT READ/.test(document.getElementById('report').textContent)); await q.close();
  });
  //NEXT
  await step('save and reopen: the same fits and results', async () => {
    await p.click('#tab-results'); const before = await text('#results-table'), csv1 = readFileSync(await t.save('#export-csv', 'v1-a.csv'), 'utf8'), saved = await t.save('#save', 'v1.kpa.json');
    p = await t.open(); await p.setInputFiles('#project-input', saved); await p.waitForSelector('#results-table');
    assert.equal(await text('#results-table'), before); assert.equal(readFileSync(await t.save('#export-csv', 'v1-b.csv'), 'utf8'), csv1); assert.equal(await text('#unsaved'), '');
    const a = JSON.parse(readFileSync(saved)), b = JSON.parse(readFileSync(await t.save('#save', 'v1-again.kpa.json'))); delete a.savedAt; delete b.savedAt; assert.deepEqual(b, a);
  });
});

// the two High findings of the independent EIS review, as a user meets them
const pair = f => { const one = (R, f0) => { const u = f / f0; return [R / (1 + u * u), -R * u / (1 + u * u)]; }, [a, b] = one(10, 1e5), [c, d] = one(500, 1e3), m = 1 / (0.05 * w(f) ** 0.9); return [5 + a + c + m * Math.cos(0.45 * Math.PI), b + d - m * Math.sin(0.45 * Math.PI)]; };
const cut = f => { const u = f / 1e4; return [5 + 100 / (1 + u * u), -100 * u / (1 + u * u) + w(f) * 1e-6]; };
await check('eis safety', async t => {
  const { step, text, set } = t; let p = t.p;
  await step('a cut-off inductive arc: the automatic method asks, the other methods say what they give', async () => {
    await t.load([file('cutoff.csv', csv(freqs(1e6, 5e3, 10), cut)), file('pair.csv', csv(freqs(1e6, 0.1, 10), pair))]); await t.pick('cutoff');
    await p.selectOption('#geo-kind', 'through'); await set('#geo-thick', '100'); await set('#geo-area', '1'); await p.click('#calculate');
    assert.match(await text('#calc-errors'), /Two readings are possible/); assert.equal(await p.locator('#out-r').count(), 0); await t.shot('safety-1-cutoff');
    await p.selectOption('#method', 'hf'); await p.click('#calculate'); near(read(await text('#out-r')), 5, 0.01, 'R_s'); assert.match(await text('#result'), /series resistance \(R_s\).*Check this value/s);
    await p.selectOption('#method', 'manual'); await set('#manual-r', '105'); await p.click('#calculate'); assert.equal(read(await text('#out-r')), 105);
  });
  let mem;
  await step('two arcs that can change places: no conductivity until the user states which is the membrane', async () => {
    await t.pick('pair'); await p.click('#tab-fit'); await set('#fit-circuit', 'R1-p(R2,CPE1)-p(R3,CPE2)-CPE3'); await p.check('[id="use-R2"]');
    await p.click('#fit-run'); await p.waitForSelector('#fit-arcs'); assert.match(await text('#fit-verdicts'), /check the assignment.*can change places/s); assert.equal(await p.isEnabled('#fit-sigma'), false);
    const rows = await p.locator('#fit-arcs tbody tr').allInnerTexts(); mem = rows[0].split(' ')[0]; const other = rows[1].split(' ')[0]; near(+rows[0].split('\t')[1], 10, 0.01, 'first arc');
    const use = async (on, off) => { await p.uncheck(`[id="use-${off}"]`); await p.check(`[id="use-${on}"]`); await p.selectOption(`#place-${on}`, '1'); await p.click('#fit-run'); await p.waitForSelector('#fit-stale', { state: 'detached' }); };
    await use(other, mem); assert.match(await text('#fit-verdicts'), /Nothing was exchanged/); assert.equal(await p.isEnabled('#fit-sigma'), false); await t.shot('safety-2-pair');
    await use(mem, other); await p.selectOption('#geo-kind', 'through'); await set('#geo-thick', '100'); await set('#geo-area', '1'); await p.click('#fit-sigma');
    near(read(await text('#fit-result-out-scm')), 1e-3, 0.01, 'S/cm'); assert.match(await text('#fit-result'), /stated as the highest-frequency arc/);
  });
  await step('CSV names the arc; an edited project keeps the value and says that it is not verified', async () => {
    assert.match(readFileSync(await t.save('#save', 'safety.kpa.json'), 'utf8'), /"seals"/);
    const d = JSON.parse(readFileSync(file('safety-copy.kpa.json', readFileSync(await t.save('#save', 'safety.kpa.json'))))), r = d.spectra[0].result; r.R /= 10; r.sigma *= 10; r.sigmaSm *= 10;
    const edited = file('safety-edited.kpa.json', JSON.stringify(d)); p = await t.open(); await p.setInputFiles('#project-input', edited); await p.click('#tab-results'); await p.waitForSelector('#results-table');
    assert.match(await text('#status'), /NOT VERIFIED: cutoff/); assert.match(await text('#results-table'), /cutoff\s+not verified\s+10\.5/); await t.pick('cutoff'); assert.match(await text('#stale'), /not the typed one \(105/); await t.shot('safety-3-edited');
    const out = readFileSync(await t.save('#export-csv', 'safety.csv'), 'utf8'); assert.match(out, /NOT VERIFIED/); assert.match(out, new RegExp(`${mem}: the highest-frequency arc`));
    await p.click('#calculate'); assert.equal(await p.locator('#stale').count(), 0); assert.equal(read(await text('#out-r')), 105);
  });
});
