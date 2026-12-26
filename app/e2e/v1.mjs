// End-to-end check of circuit fits, temperature series and figure export in the real app.
//   node app/e2e/v1.mjs        (options: see driver.mjs)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { check, file, near, out, read } from './driver.mjs';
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
    await t.targets('#fit-copy'); assert.match(await text('#status'), /copied to 4 samples/); await t.targets('#copy-geo'); await t.targets('#fit-all'); await p.locator('#status', { hasText: '5 fits finished' }).waitFor();
    for (const c of TEMPS) { await t.pick(`membrane_${c}C`); await p.click('#fit-sigma'); near(read(await text('#fit-result-out-scm')), sigma(c), 1e-3, `${c} C`); }
  });
  await step('temperature series: declared temperatures, Ea in kJ/mol and eV, unsupported VTF withheld', async () => {
    await p.click('#tab-temp'); await p.fill('#temp-group-name', 'Membrane A'); await t.targets('#temp-group'); await p.waitForSelector('#temp-run');
    await p.click('#temp-names'); await tick(); await p.click('#temp-run'); assert.match(await text('#temp-errors'), /Choose which conductivity/);
    await p.selectOption('#temp-source', 'fit'); await tick(); await p.click('#temp-run'); await p.waitForSelector('#temp-result');
    const ea = await text('#arr-ea'); near(+ea.match(/Ea = ([\d.]+)/)[1], 25, 1e-3, 'Ea'); assert.match(await text('#temp-result'), /= 0\.2591.* eV/); assert.match(await text('#vtf-withheld'), /not given/);
    assert.match(await text('#temp-one-arc'), /cannot establish whether the observed arc is the membrane or the electrode.*membrane_30C: R2 \(/s); assert.doesNotMatch(await text('#temp-one-arc'), /R3/); await t.shot('v1-2-temperature');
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
      assert.match(s, /^<\?xml[^>]*>\s*<svg [^>]*width="100mm" height="70mm"/); assert.equal(/class="remark"[^>]*>One arc in the fit/.test(s), ['arrhenius', 'sigma', 'tempres'].includes(kind), kind); assert.deepEqual([w0, h0], [1181, 827], kind); assert.ok(len > 5000, `${kind} is not empty`);
      assert.equal(await p.evaluate(x => new DOMParser().parseFromString(x, 'image/svg+xml').querySelectorAll('parsererror').length, s), 0);
      assert.equal((s.match(/data-series=/g) || []).length, { arrhenius: 2, sigma: 2, tempres: 1, nyquist: 10, bode: 20, fitres: 10 }[kind], kind);
    }
    await p.selectOption('#exp-kind', 'nyquist'); await p.fill('#exp-xMax', '0.006'); assert.match(await text('#exp-notes'), /outside the axis limits/);
    await t.shot('v1-3-export'); await p.fill('#exp-widthMm', ''); assert.equal(await p.isEnabled('#exp-svg'), false); await p.click('#exp-close'); await t.save('#temp-csv', 'v1-series.csv');
    assert.match(readFileSync(path.join(out, 'v1-series.csv'), 'utf8'), /Interpretation,.*cannot establish/); assert.match(readFileSync(path.join(out, 'v1-series.csv'), 'utf8'), /Ea,2[45]\.\d+,[\d.e-]+,kJ\/mol/);
  });
  await step('a damaged .mpr file is refused with the reason; the comparison page answers', async () => {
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
    assert.equal(await text('#results-table'), before); assert.equal(readFileSync(await t.save('#export-csv', 'v1-b.csv'), 'utf8'), csv1); assert.equal(await text('#unsaved'), '✓ saved');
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

// saved by an older version of the conductivity tool: each conductivity calculated again from its saved fit, which is still current
const anew = async t => { for (const n of ['T20', 'T35', 'T50', 'T65', 'T80']) { await t.pick(n); await t.p.click('#tab-fit'); await t.p.click('#fit-sigma'); await t.tick(); } await t.p.click('#tab-temp'); };
// the two findings of the review of #30: the wrong arc in a series beside a fixed value, and figures from an edited fit
await check('eis series and exports', async t => {
  const { step, text } = t; let p = t.p;
  const root = new URL('../../fixtures/synthetic/project/saved_by_rc2.kpa.json', import.meta.url), svgText = f => readFileSync(f, 'utf8').replace(/<metadata>.*<\/metadata>/s, ''), meta = f => readFileSync(f, 'utf8').match(/<metadata>(.*?)<\/metadata>/s)[1];
  /* red pixels in the lowest part of a PNG: the remarks as a reader of the file sees them */
  const red = f => p.evaluate(async b => { const i = new Image(); i.src = `data:image/png;base64,${b}`; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); const d = g.getImageData(0, Math.floor(i.height * 0.6), i.width, Math.ceil(i.height * 0.4)).data; let n = 0; for (let k = 0; k < d.length; k += 4) if (d[k] > 140 && d[k + 1] < 70 && d[k + 2] < 90) n++; return n; }, readFileSync(f).toString('base64'));
  const exported = async (kind, name) => { await p.selectOption('#exp-kind', kind); await p.fill('#exp-widthMm', '120'); await p.fill('#exp-heightMm', '100'); await p.fill('#exp-dpi', '200');
    assert.ok(await p.evaluate(() => { const s = document.querySelector('.exp-view svg'), v = s.viewBox.baseVal; return [...s.querySelectorAll('text.remark')].every(e => { const b = e.getBBox(); return b.x + b.width <= v.width && b.y + b.height <= v.height; }); }), 'remarks lie inside the picture'); return [await t.save('#exp-svg', `${name}-${kind}.svg`), await t.save('#exp-png', `${name}-${kind}.png`)]; };
  await step('a series with a fixed 500 Ω electrode arc, saved by the reviewed version: values kept, out of date, not calculated again', async () => {
    await p.setInputFiles('#project-input', fileURLToPath(root)); await p.waitForSelector('#datasets li'); await p.click('#tab-temp'); await p.waitForSelector('#temp-stale');
    assert.match(await text('#temp-points'), /2\.000e−5/); assert.match(await text('#temp-arcs'), /between T35 and T50.*between T50 and T65/s); const ea = await text('#arr-ea');
    await p.click('#temp-run'); assert.match(await text('#temp-errors'), /T20: its conductivity is out of date/); await anew(t); await p.click('#temp-run'); assert.match(await text('#temp-errors'), /No series is calculated from different arcs/); assert.equal(await text('#arr-ea'), ea); await t.shot('delta-1-refused');
  });
  await step('confirmed by the user: calculated, and the picture says so', async () => {
    await p.check('#temp-arcs-ok'); await p.click('#temp-run'); await p.waitForSelector('#temp-stale', { state: 'detached' }); assert.match(await text('#temp-result'), /You confirmed/);
    await p.click('#figure'); const [s, g] = await exported('arrhenius', 'delta-confirmed'); await p.click('#exp-close');
    assert.match(svgText(s), /class="remark"[^>]*>[^<]*membrane arc may not be the same/); assert.match(svgText(s), /arcs confirmed by the user/); assert.match(meta(s), /between T35 and T50/); assert.ok(await red(g) > 200);
    await p.uncheck('#temp-arcs-ok'); await p.waitForSelector('#temp-stale');
  });
  await step('the other arc chosen at 50 °C: the series of the membrane, without a remark on the arcs', async () => {
    await t.pick('T50'); await p.click('#tab-fit'); const [mem, other] = (await p.locator('#fit-arcs tbody tr').allInnerTexts()).map(r => r.split(' ')[0]);
    await p.uncheck(`[id="fix-${other}"]`); await t.set(`#start-${other}`, ''); await p.uncheck(`[id="use-${other}"]`); await p.check(`[id="use-${mem}"]`); await p.selectOption(`#place-${mem}`, '1'); await p.click('#fit-run'); await p.waitForSelector('#fit-stale', { state: 'detached' });
    await p.click('#fit-sigma'); near(read(await text('#fit-result-out-scm')), 0.01 / 41, 0.01, 'S/cm'); await p.click('#tab-temp'); assert.equal(await p.locator('#temp-arcs').count(), 0); await p.click('#temp-run'); await p.waitForSelector('#temp-stale', { state: 'detached' }); assert.doesNotMatch(await text('#temp-result'), /confirmed|identity/); await t.shot('delta-2-resolved');
    const all = await t.save('#save', 'delta.kpa.json'); p = await t.open(); await p.setInputFiles('#project-input', all); await p.waitForSelector('#datasets li'); assert.doesNotMatch(await text('#status'), /NOT VERIFIED|damaged/);
  });
  await step('a fit with an edited parameter: no residuals, no curve, the points and the status in SVG and PNG', async () => {
    const d = JSON.parse(readFileSync(await t.save('#save', 'delta-b.kpa.json'))), x = d.spectra.find(q => q.name === 'T20'), was = x.fitResult.params.find(q => q.key === x.fitResult.use[0]); was.value *= 3; for (const q of d.spectra) q.visible = q === x;
    p = await t.open(); await p.setInputFiles('#project-input', file('delta-edited.kpa.json', JSON.stringify(d))); await p.waitForSelector('#datasets li'); await t.pick('T20'); assert.match(await text('#status'), /NOT VERIFIED: T20/);
    await p.click('#tab-fit'); await p.waitForSelector('#fit-no-residuals'); assert.equal(await p.locator('.fitline').count(), 0); near(read(await text(`[id="fit-${was.key}"]`)), was.value, 1e-3, 'saved value shown'); assert.equal(await p.isEnabled('#fit-sigma'), false); await t.shot('delta-3-edited');
    await p.click('#figure'); await p.selectOption('#exp-kind', 'fitres'); assert.match(await text('#exp-notes'), /NOT VERIFIED, so no residuals/); assert.equal(await p.isEnabled('#exp-svg'), false); assert.equal(await p.isEnabled('#exp-png'), false); assert.equal(await p.locator('.exp-view svg').count(), 0);
    for (const kind of ['nyquist', 'bode']) { const [s, g] = await exported(kind, 'delta-edited'); assert.match(svgText(s), /class="remark"[^>]*>Fitted curve left out, saved fit NOT VERIFIED: T20/); assert.doesNotMatch(svgText(s), /data-series="[^"]*-fit"/); assert.match(meta(s), /NOT VERIFIED/); assert.ok(await red(g) > 200, kind); assert.match(readFileSync(g, 'utf8'), /NOT VERIFIED/); }
    await p.click('#exp-close'); await p.click('#tab-results'); assert.match(readFileSync(await t.save('#export-csv', 'delta-edited.csv'), 'utf8'), /T20,.*NOT VERIFIED/);
    // fitted again: curves and residuals are back
    await p.click('#tab-fit'); await p.click('#fit-run'); await p.waitForSelector('#fit-residuals'); await p.click('#figure'); const [s] = await exported('fitres', 'delta-again'); assert.doesNotMatch(svgText(s), /NOT VERIFIED/); assert.equal((svgText(s).match(/data-series=/g) || []).length, 2); await p.click('#exp-close');
  });
  await step('a series with an edited activation energy: no figure, no fit columns, saved values stay', async () => {
    const d = JSON.parse(readFileSync(file('delta-c.kpa.json', readFileSync(await t.save('#save', 'delta-d.kpa.json'))))); d.series[0].result.arr.Ea *= 2; d.series[0].result.arr.EaEV *= 2;
    p = await t.open(); await p.setInputFiles('#project-input', file('delta-series.kpa.json', JSON.stringify(d))); await p.waitForSelector('#datasets li'); await p.click('#tab-temp'); await p.waitForSelector('#temp-stale'); assert.match(await text('#temp-stale'), /Not verified/); assert.match(await text('#arr-ea'), new RegExp(`Ea = ${String(Math.trunc(d.series[0].result.arr.Ea / 1000))}`));
    const c = readFileSync(await t.save('#temp-csv', 'delta-series.csv'), 'utf8'); assert.match(c, /M,"?NOT VERIFIED/); assert.match(c, /The fit columns are empty/);
    await p.click('#figure'); for (const kind of ['arrhenius', 'sigma', 'vtf', 'tempres']) { await p.selectOption('#exp-kind', kind); assert.match(await text('#exp-notes'), /NOT VERIFIED, so no figure/); assert.equal(await p.isEnabled('#exp-svg'), false); assert.equal(await p.isEnabled('#exp-png'), false); } await t.shot('delta-4-series');
  });
});

// the two findings of the second review of #30: the electrode as a Randles block, and a value removed from a saved fit
await check('eis identity and missing values', async t => {
  const { step, text } = t; let p = t.p; const root = new URL('../../fixtures/synthetic/project/saved_by_rc3.kpa.json', import.meta.url), picture = f => readFileSync(f, 'utf8').replace(/<metadata>.*<\/metadata>/s, '');
  const draw = async (kind, name) => { await p.click('#figure'); await p.selectOption('#exp-kind', kind); await p.fill('#exp-widthMm', '150'); await p.fill('#exp-heightMm', '100'); const s = picture(await t.save('#exp-svg', `${name}.svg`)); await t.save('#exp-png', `${name}.png`); await p.click('#exp-close'); return s; };
  await step('500 Ω of a Randles block at 50 °C, saved without a warning: out of date, not calculated without a decision', async () => {
    await p.setInputFiles('#project-input', fileURLToPath(root)); await p.waitForSelector('#datasets li'); await p.click('#tab-temp'); await p.waitForSelector('#temp-stale'); assert.match(await text('#temp-points'), /2\.000e−5/);
    assert.match(await text('#temp-arcs'), /unresolved between T35 and T50.*block with W1.*unresolved between T50 and T65/s); await anew(t); await p.click('#temp-run'); assert.match(await text('#temp-errors'), /while the identity of the membrane is unresolved/); await t.shot('identity-1-refused');
    assert.match(await draw('arrhenius', 'identity-stale'), /OUT OF DATE \(the identity of the membrane/);
  });
  await step('confirmed: calculated and said in SVG and CSV; the confirmation goes when the fit is repeated', async () => {
    await p.check('#temp-arcs-ok'); await p.click('#temp-run'); await p.waitForSelector('#temp-stale', { state: 'detached' }); assert.match(await draw('arrhenius', 'identity-confirmed'), /resistors confirmed by the user/); assert.match(readFileSync(await t.save('#temp-csv', 'identity.csv'), 'utf8'), /Warning,.*You confirmed that the chosen resistors/);
    await t.pick('T50'); await p.click('#tab-fit'); await p.click('#fit-run'); await p.locator('#status', { hasText: 'fit finished' }).waitFor(); await p.click('#fit-sigma'); await p.click('#tab-temp'); await p.waitForSelector('#temp-stale'); assert.equal(await p.isChecked('#temp-arcs-ok'), false);
  });
  await step('the membrane resistor ticked at 50 °C: the correct series, no question', async () => {
    await p.click('#tab-fit'); await p.uncheck('[id="use-R3"]'); await p.check('[id="use-R2"]'); await p.click('#fit-run'); await p.waitForSelector('#fit-stale', { state: 'detached' }); await p.click('#fit-sigma'); near(read(await text('#fit-result-out-scm')), 0.01 / 41, 1e-3, 'S/cm');
    await p.click('#tab-temp'); assert.equal(await p.locator('#temp-arcs').count(), 0); await p.click('#temp-run'); await p.waitForSelector('#temp-stale', { state: 'detached' }); assert.doesNotMatch(await draw('arrhenius', 'identity-resolved'), /class="remark"[^>]*>[^<]*(identity|confirmed)/);
  });
  for (const [name, value] of [['removed', null], ['1e160', 1e160]]) await step(`R1 ${name} without checksums, beside a CPE without a value: points only, no curve, no residual`, async () => {
    const d = JSON.parse(readFileSync(new URL('../../fixtures/synthetic/project/runaway_cpe_rc3.kpa.json', import.meta.url), 'utf8')); delete d.seals;
    for (const edit of [false, true]) {
      if (edit) { const q = d.spectra[0].fitResult.params.find(o => o.key === 'R1'); q.value = value; q.se = null; }
      p = await t.open(); await p.setInputFiles('#project-input', file(`missing-${name}-${edit}.kpa.json`, JSON.stringify(d))); await p.waitForSelector('#datasets li'); await p.click('#tab-fit');
      assert.equal(await p.locator('.fitline').count() > 0, !edit); assert.equal(await p.locator('#fit-residuals').count(), edit ? 0 : 1); assert.equal(/-fit"/.test(await draw('nyquist', `missing-${name}-${edit}`)), !edit);
      if (!edit) continue;
      assert.match(await text('#status'), /NOT VERIFIED/); assert.match(await text('#fit-stale'), value ? /no finite residual/ : /R1 has no finite value/); if (!value) assert.equal(await text('#fit-R1'), 'no finite value');
      await p.click('#figure'); await p.selectOption('#exp-kind', 'fitres'); assert.equal(await p.isEnabled('#exp-svg'), false); assert.equal(await p.isEnabled('#exp-png'), false); await p.click('#exp-close'); await t.shot(`missing-${name}`);
    }
  });
});
