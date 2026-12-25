// Circuit fitting in the large view, the batch that says beforehand what it will give, and the result marked for reporting.
//   node app/e2e/fitting.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { check, file } from './driver.mjs';
import { freqs, csv } from '../tests/synthetic.mjs';

/* Rs + arcs (R parallel C) + blocking electrode 100 µF */
const cell = (Rs, arcs) => f => { const w = 2 * Math.PI * f; let re = Rs, im = -1 / (w * 1e-4); for (const [R, C] of arcs) { const x = w * R * C; re += R / (1 + x * x); im -= R * x / (1 + x * x); } return [re, im]; };
const ONE = 'R1-p(R2,C1)-C2', TWO = 'R1-p(R2,C1)-p(R3,C2)-C3';

await check('fitting', async t => {
  let { p } = t; const { step, text, set } = t, squash = async s => (await text(s)).replace(/\s+/g, ' ');
  const fit = async () => { await p.click('#fit-run'); await p.waitForFunction(() => /fit.* finished/i.test(document.querySelector('#status').textContent) && document.querySelector('#fit-verdicts') && !document.querySelector('#fit-stale')); };
  const row = (name, source) => p.locator('#results-table tr', { hasText: name }).filter({ hasText: source });
  const box = s => p.evaluate(q => { const r = document.querySelector(q).getBoundingClientRect(), c = document.querySelector('#center').getBoundingClientRect(); return { w: r.width, h: r.height, seen: Math.max(0, Math.min(r.bottom, c.bottom) - Math.max(r.top, c.top)) / r.height }; }, s);
  const open = async name => { if (!await p.locator('#datasets .pick', { hasText: name }).isVisible()) await p.locator('.edge, .grip, button').filter({ hasText: '›' }).first().click(); await t.pick(name); };
  await p.setViewportSize({ width: 1366, height: 768 });
  await t.load([file('one.csv', csv(freqs(1e7, 1, 8), cell(5, [[100, 1e-9]]))), file('two.csv', csv(freqs(1e7, 1, 8), cell(5, [[80, 1e-9], [400, 1e-6]]))), file('bare.csv', csv(freqs(1e7, 1, 8), cell(5, [[200, 1e-9]])))]);

  await step('three samples, each with its own circuit and its own ticked resistors; the third has no geometry', async () => {
    for (const [n, c, use, geo] of [['one', ONE, ['R2'], ['50', '1']], ['two', TWO, ['R2', 'R3'], ['100', '2']], ['bare', ONE, ['R2'], null]]) {
      await open(n); await p.click('#tab-fit'); await set('#fit-circuit', c); for (const r of use) await p.check(`[id="use-${r}"]`);
      if (geo) { await p.selectOption('#geo-kind', 'through'); await set('#geo-thick', geo[0]); await set('#geo-area', geo[1]); }
      await fit();
    }
    await open('one');
  });
  await step('large view: circuit, Nyquist, Bode and residuals together on 1366 × 768; by keyboard; everything else stays', async () => {
    await p.focus('#fit-large'); await p.keyboard.press('Enter'); await p.waitForSelector('.fit-large'); await p.waitForTimeout(150);
    assert.equal(await p.getAttribute('#fit-large', 'aria-pressed'), 'true');
    for (const s of ['#plot-nyquist', '#plot-mod', '#plot-phase', '#plot-residuals', '#fit-params']) assert.ok((await box(s)).seen > 0.99, `${s} is seen whole: ${JSON.stringify(await box(s))}`);
    for (const id of ['fit-circuit', 'fit-fmin', 'fit-fmax', 'fit-run', 'fit-all', 'fit-copy', 'use-R2', 'fit-sigma']) assert.equal(await p.locator(`[id="${id}"]`).count(), 1, id);
    assert.ok(await p.evaluate(() => [...document.querySelectorAll('#plot-residuals svg text')].filter(e => e.getAttribute('text-anchor') === 'end' && e.textContent.trim()).length) >= 3, 'the size of the residuals can be read'); assert.match(await text('#plot-residuals figcaption'), /Re\(Z\).*Im\(Z\)/s);
    await t.shot('fit-large');
  });
  await step('the border moves with the arrow keys and goes back with a double click', async () => {
    const w0 = (await box('#plot-residuals')).w; await p.focus('#fit-split'); for (let k = 0; k < 4; k++) await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(100);
    assert.ok((await box('#plot-residuals')).w < w0 - 20); await p.dblclick('#fit-split'); await p.waitForTimeout(100); assert.ok(Math.abs((await box('#plot-residuals')).w - w0) < 3);
  });
  await step('a residual names its point; an edited setting marks the residuals out of date; back to the normal view', async () => {
    await p.locator('#plot-residuals g[data-series] use, #plot-residuals g[data-series] path').nth(10).click({ force: true }); await t.tick(); assert.ok(await p.locator('button', { hasText: 'Leave out selected point' }).isEnabled());
    await set('#fit-fmin', '10'); assert.match(await text('#plot-residuals figcaption'), /out of date/); await set('#fit-fmin', ''); assert.doesNotMatch(await text('#plot-residuals figcaption'), /out of date/);
    for (const font of ['', 'DejaVu Sans, Verdana']) for (const [w, h] of [[1093, 614], [911, 512]]) { await p.evaluate(f => { document.body.style.fontFamily = f; }, font); await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(150); assert.ok((await box('#plot-nyquist')).seen > 0.99 && (await box('#plot-residuals')).seen > (w > 1000 ? 0.99 : 0.6), `${w} ${font}: ${JSON.stringify(await box('#plot-residuals'))}`); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling'); }
    await t.shot('fit-large-911'); await p.evaluate(() => { document.body.style.fontFamily = ''; });
    await p.setViewportSize({ width: 1366, height: 768 }); await p.click('#fit-large'); assert.equal(await p.locator('.fit-large').count(), 0); assert.ok(await p.isVisible('#datasets')); assert.equal((await box('#plot-nyquist')).h > 400, true);
  });
  await step('before a batch: what each sample will give and why not; nothing is selected for the user', async () => {
    await p.click('#fit-sigma-all'); assert.ok(await p.isChecked('#targets-way-fit')); assert.equal(await p.locator('#targets li input:checked').count(), 0); assert.ok(await p.isDisabled('#targets-ok'));
    await p.click('#targets-all'); const s = await squash('#targets');
    assert.match(s, new RegExp(`R2 of ${ONE.replace(/[()]/g, '\\$&')}`)); assert.match(s, new RegExp(`R2 \\+ R3 of ${TWO.replace(/[()]/g, '\\$&')}`)); assert.match(s, /R and σ: 2\. R only, no σ: 1 \(bare\)/); assert.match(s, /Choose the geometry/);
    await t.shot('batch-check'); await p.keyboard.press('Escape'); await p.waitForSelector('#targets', { state: 'detached' }); assert.match(await text('#tab-results'), /\(0\)/, 'looking stores nothing');
  });
  await step('batch from the fits: 100 Ω and 480 Ω with their own geometry, and the one without conductivity is named', async () => {
    await p.click('#fit-sigma-all'); await p.click('#targets-all'); await p.click('#targets-ok'); await t.tick();
    assert.match(await text('#status'), /3 results from circuit fits calculated.*1 of them without conductivity: bare/s); await p.click('#tab-results');
    assert.match(await row('one', 'Circuit fit').innerText(), /100\s+R2\s+Circuit fit: R2 of/); assert.match(await row('one', 'Circuit fit').innerText(), /5\.000e−5/);       // 50e-4 cm / (100 Ω · 1 cm²)
    assert.match(await row('two', 'Circuit fit').innerText(), /480/); assert.match(await row('two', 'Circuit fit').innerText(), /1\.042e−5/);                                  // 100e-4 / (480 · 2)
    assert.match(await row('bare', 'Circuit fit').innerText(), /R only, no conductivity/);
  });
  await step('two valid results of one sample: both named by source, none preferred; the user marks one', async () => {
    await t.targets('#calculate-all', ['one']); assert.equal(await row('one', '').count(), 2); assert.match(await text('#results-open'), /one/); assert.equal(await p.locator('#results-table', { hasText: '★' }).count(), 0);
    await row('one', 'Circuit fit').locator('button').first().click(); await t.tick();
    assert.match(await row('one', 'Circuit fit').innerText(), /★ marked/); assert.match(await row('one', 'Resistance panel').innerText(), /☆ mark/); assert.match(await text('#summary'), /★ 1 marked/); assert.equal(await p.locator('#results-open').count(), 0); await t.shot('results-marked');
    await row('one', 'Resistance panel').locator('button').first().click(); await t.tick(); assert.match(await row('one', 'Circuit fit').innerText(), /☆ mark/, 'one mark per sample');
    await row('one', 'Circuit fit').locator('button').first().click(); await t.tick();
  });
  let saved;
  await step('CSV and saved project carry the mark; a changed source ends it, also after reopening', async () => {
    const out = readFileSync(await t.save('#export-csv', 'marked.csv'), 'utf8'); assert.match(out.split(/\r?\n/)[0], /Marked for reporting by the user"?$/); assert.equal(out.match(/yes, marked/g).length, 1);
    saved = await t.save('#save', 'marked.kpa.json');
    await open('one'); await set('#geo-thick', '60'); await p.click('#tab-results'); assert.match(await row('one', 'Circuit fit').innerText(), /mark lapsed/); assert.match(await row('one', 'Circuit fit').innerText(), /out of date/); assert.match(await text('#summary'), /1 mark lapsed/);
  });
  await step('the saved file opens with the mark in place', async () => {
    p = await t.open(); await p.setInputFiles('#project-input', saved); await p.waitForSelector('#datasets li');
    await p.waitForFunction(() => /★ 1 marked/.test(document.querySelector('#summary').textContent)); await p.click('#tab-results'); assert.match(await row('one', 'Circuit fit').innerText(), /★ marked/);
  });
  await step('batch: a refused sample keeps its earlier result, and the list says so, for both sources', async () => {
    const line = async n => (await p.locator('#targets li', { hasText: n }).innerText()).replace(/\s+/g, ' ');
    p = await t.open(); await p.setViewportSize({ width: 1366, height: 768 }); await p.setInputFiles('#project-input', saved); await p.waitForSelector('#datasets li'); await p.locator('#datasets .pick', { hasText: 'one' }).click();
    await p.click('#calculate-all'); assert.match(await line('one'), /its result is replaced/); await p.keyboard.press('Escape');
    await p.selectOption('#panel select:has(option[value="manual"])', 'manual'); await p.click('#tab-fit'); await p.fill('#fit-fmin', '10'); await p.press('#fit-fmin', 'Tab'); await p.waitForSelector('#fit-stale');
    for (const [way, re] of [['graph', /R: no Type a resistance/], ['fit', /R: no/]]) {
      await p.click('#calculate-all'); await p.check(`#targets-way-${way}`); const s = await line('one'); assert.match(s, /not calculated; its earlier result stays, out of date/); assert.match(s, re); assert.doesNotMatch(s, /replaced|will lapse/);
      const before = await p.locator('#datasets li').first().innerText(); await p.click('#targets-none'); await p.locator('#targets li', { hasText: 'one' }).locator('input').check(); await p.click('#targets-ok'); await p.waitForSelector('#targets', { state: 'detached' });
      assert.match(await p.innerText('#status'), /1 not calculated: one/); assert.equal(await p.locator('#datasets li').first().innerText(), before);
    }
  });
  await step('batch: a fit that ends while the list is open is taken up; choice and focus stay; a press already on its way does not count', async () => {
    p = await t.open(); await p.setViewportSize({ width: 1366, height: 768 }); await t.load([file('long.csv', csv(freqs(1e7, 1, 60), cell(5, [[100, 1e-9], [60, 1e-7], [300, 1e-5]])))]);
    await p.click('#tab-fit'); await t.set('#fit-circuit', 'R1-p(R2,CPE1)-p(R3,CPE2)-p(R4,CPE3)-CPE4'); for (const r of ['R2', 'R3', 'R4']) await p.check(`[id="use-${r}"]`);
    await p.selectOption('#geo-kind', 'through'); await t.set('#geo-thick', '46'); await t.set('#geo-area', '1');
    await p.evaluate(() => { // press the button in the same moment in which the list changes
      new MutationObserver((_, o) => { const n = document.querySelector('#targets-news'); if (n && !n.hidden) { o.disconnect(); window.early = document.querySelector('#targets-tally').textContent; document.querySelector('#targets-ok').click(); } }).observe(document.body, { subtree: true, childList: true, attributes: true }); });
    await p.evaluate(() => { document.querySelector('#fit-run').click(); document.querySelector('#calculate-all').click(); document.querySelector('#targets-way-fit').click(); const b = document.querySelector('#targets li input'); b.click(); b.focus(); window.first = document.querySelector('#targets').innerText; });
    assert.match(await p.evaluate(() => window.first), /its fit is still running/); assert.match(await p.evaluate(() => window.first), /Nothing: 1 \(long\)/);
    await p.waitForSelector('#targets-news:not([hidden])', { timeout: 30000 }); const s = (await p.innerText('#targets')).replace(/\s+/g, ' ');
    assert.match(s, /Changed while this list was open: long/); assert.match(s, /R and σ: 1/); assert.doesNotMatch(s, /still running/); assert.ok(await p.isChecked('#targets li input')); assert.ok(await p.evaluate(() => document.activeElement.matches('#targets li input')));
    await p.waitForTimeout(700); await p.click('#targets-ok'); await p.waitForSelector('#targets', { state: 'detached' }); await t.tick(); assert.match(await p.innerText('#status'), /1 result from circuit fits/); await p.click('#tab-results'); assert.match(await p.innerText('#results-table'), /460.*1\.000e−5/);    // 46e-4 / 460
  });
  await step('Large view keeps the focus and the typed values; Fit stays in sight with three arcs on small windows', async () => {
    const at = () => p.evaluate(() => document.activeElement.id); await p.click('#tab-fit'); await p.fill('[id="start-R3"]', '61'); await p.click('#fit-large'); await p.waitForSelector('.fit-large'); assert.equal(await p.inputValue('[id="start-R3"]'), '61');
    for (const key of ['Enter', 'Space', 'Enter']) { await p.focus('#fit-large'); const was = await p.getAttribute('#fit-large', 'aria-pressed'); await p.keyboard.press(key); await t.tick(); assert.equal(await at(), 'fit-large'); assert.notEqual(await p.getAttribute('#fit-large', 'aria-pressed'), was); }
    if (!await p.locator('.fit-large').count()) await p.click('#fit-large'); assert.equal(await p.inputValue('[id="start-R3"]'), '61');
    for (const font of ['', 'DejaVu Sans, Verdana']) for (const [w, h] of [[911, 512], [1093, 614], [1366, 768]]) {
      await p.setViewportSize({ width: w, height: h }); await p.evaluate(f => { document.body.style.fontFamily = f; }, font); await p.waitForTimeout(120);
      for (const [x, y] of [[0, 0], [9999, 0], [9999, 200], [9999, 9999], [0, 9999]]) assert.ok(await p.evaluate(([a, b]) => { const q = document.querySelector('#fit-sheet'), r = document.querySelector('#fit-run'); q.scrollTo(a, b); const c = r.getBoundingClientRect(), s = q.getBoundingClientRect(); return c.left >= s.left && c.right <= s.right && c.top >= s.top && c.bottom <= s.bottom && document.elementFromPoint((c.left + c.right) / 2, (c.top + c.bottom) / 2) === r; }, [x, y]), `${w} ${font} ${x},${y}`);
      // every control of the sheet, by Tab: seen, and not under the bar
      await p.evaluate(() => document.querySelector('#fit-sheet').scrollTo(0, 0)); await p.focus('#fit-preset');
      for (let k = 0; k < 60; k++) { await p.keyboard.press('Tab'); const q = await p.evaluate(() => { const e = document.activeElement; if (!e.closest('#fit-sheet')) return null; const r = e.getBoundingClientRect(), s = document.querySelector('#fit-sheet').getBoundingClientRect(), o = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2); return { id: e.id, ok: r.left >= s.left - 1 && r.right <= s.right + 1 && (o === e || e.contains(o)) }; }); if (!q) break; assert.ok(q.ok, `${w} ${font}: ${q.id} is covered`); }
    }
    await t.shot('fit-three-arcs'); await p.setViewportSize({ width: 1366, height: 768 });
  });
  await step('CV: the peak markers are drawn on the curve', async () => {
    await t.tech('cv'); await t.demo(); await p.click('#tab-cv-cycles'); await t.run();
    const n = await p.evaluate(() => [...document.querySelectorAll('#suite-result .figs svg.plot g[data-series]')].filter(g => /peaks$/.test(g.querySelector('title')?.textContent)).map(g => g.querySelectorAll('path').length)); assert.deepEqual(n, [4, 4, 4, 4, 4, 4]);
  });
  await step('many CV cycles: 45 equal ones are drawn as one curve, of 400 whole ones are drawn and named, own numbers count', async () => {
    const many = (n, N) => { const L = ['E (V),I (mA)'], b = (e, c) => Math.exp(-(((e - c) / 0.05) ** 2)); for (let k = 0; k < n; k++) for (const d of [1, -1]) for (let j = 0; j < N; j++) { const e = 0.8 * (d > 0 ? j / N : 1 - j / N); L.push(`${e.toFixed(5)},${(d > 0 ? 0.1 + b(e, 0.46) : -0.1 - b(e, 0.38)).toFixed(6)}`); } L.push('0,-0.1'); return L.join('\n'); };
    const drawn = () => p.evaluate(() => [...document.querySelectorAll('#suite-result .figs svg.plot g[data-series]')].map(g => ({ name: g.querySelector('title').textContent, marks: g.querySelectorAll('path').length, d: g.querySelector('path').getAttribute('d') })));
    p = await t.open(); await t.tech('cv'); await t.bring([file('equal.csv', many(45, 400))]); await p.click('#tab-cv-cycles');
    await p.click('#run'); await p.waitForSelector('#panel .msg.error'); assert.match(await p.innerText('#panel'), /Choose: E_p is the/); await t.form({ def: 'base', draw: '1-45' }); await t.run();
    let q = await drawn(); assert.equal(q[2].marks, 90); assert.match(q[0].name, /45 of 45|1-45 of 45/); await t.shot('cv-45-equal');
    // every corner of the drawn line lies on the one true curve, on the screen to half a pixel (scale taken from the markers of the peaks)
    const pts = q[0].d.match(/-?[\d.]+ -?[\d.]+/g).map(x => x.split(' ').map(Number)), xs = pts.map(x => x[0]), ys = pts.map(x => x[1]), x0 = Math.min(...xs), kx = (Math.max(...xs) - x0) / 0.8, y1 = Math.min(...ys), ky = (Math.max(...ys) - y1) / 2.2, Y = v => y1 + (1.1 - v) * ky;
    const off = pts.map(([x, y]) => { const e = (x - x0) / kx, f = (c, s) => s * (0.1 + Math.exp(-(((e - c) / 0.05) ** 2))), slope = 0.6 * ky * 17 / kx + 0.6; return Math.min(Math.abs(y - Y(f(0.46, 1))), Math.abs(y - Y(f(0.38, -1))), x > x0 + 0.795 * kx || x < x0 + 0.005 * kx ? 0 : 99) / slope; }); assert.ok(Math.max(...off) < 1, `${Math.max(...off)}`);
    await t.bring([file('many.csv', many(400, 100))]); await p.locator('#datasets li', { hasText: 'equal' }).locator('input[type=checkbox]').first().uncheck(); await t.form({ draw: '' }); await t.run();
    q = await drawn(); assert.equal(q[2].marks, 240); assert.match(q[1].name, /120 of 400 cycles/); assert.equal((q[0].d.match(/M/g) || []).length, 120); assert.match(await p.innerText('#suite-result'), /120 of 400 cycles are drawn, complete/); assert.match(await p.innerText('#suite-result .keys'), /120 of 400/);
    await t.form({ draw: '3 50-51' }); await t.run(); q = await drawn(); assert.equal(q[2].marks, 6); assert.match(q[0].name, /cycles 3 50-51 of 400/);
  });
});
