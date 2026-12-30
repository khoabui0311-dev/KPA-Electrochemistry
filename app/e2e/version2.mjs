// Version 2.0 in the real app: home, simple view, dark screen, temperature program, C-rate. Synthetic data.
import assert from 'node:assert/strict';
import { check, file, near, read } from './driver.mjs';

const R = 8.31446261815324, sigma = C => 0.8 * Math.exp(-15000 / (R * (C + 273.15)));
/* one spectrum every 10 min while the oven goes 30, 40, 50 °C (60 min each, 1 °C/min); a blocking electrode, 100 µm, 1 cm² */
const at = m => (m <= 60 ? 30 : m < 70 ? 30 + (m - 60) : m <= 130 ? 40 : m < 140 ? 40 + (m - 130) : 50), clock = m => `03/01/2026 ${10 + Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:00`;
const EIS = Array.from({ length: 21 }, (_, i) => file(`oven-${String(i).padStart(2, '0')}.mpt`, ['EC-Lab ASCII FILE', 'Nb header lines : 6', 'Potentio Electrochemical Impedance Spectroscopy', `Acquisition started on : ${clock(10 * i)}`, '', 'time/s\tfreq/Hz\tRe(Z)/Ohm\t-Im(Z)/Ohm', ...Array.from({ length: 25 }, (_, k) => { const f = 10 ** (5 - k / 6); return [k, f.toExponential(6), (0.01 / sigma(at(10 * i))).toExponential(8), (1 / (2 * Math.PI * f * 1e-2)).toExponential(8)].join('\t'); })].join('\r\n')));

await check('version 2: home and views', async t => {
  const { p, step, text } = t;
  await step('home: every technique with a question; an example opens its technique', async () => {
    assert.equal(await p.locator('.tech-card').count(), 9); assert.equal(await p.locator('#flow').isVisible(), false); await t.shot('v2-home');
    await p.click('#example-cv'); await p.waitForFunction(() => /Demo loaded/.test(document.querySelector('#status').textContent)); assert.match(await text('#tech-title'), /Cyclic voltammetry/);
    await p.click('#home'); assert.match(await text('.tech-card[data-tech=cv]'), /6 in this project/); await p.click('#tech-cv'); await p.waitForSelector('#datasets li'); assert.equal(await p.locator('#datasets li').count(), 6);
  });
  await step('every example lands in its own technique', async () => {
    for (const id of ['sim', 'gcd', 'cat', 'ely', 'rfb', 'film', 'piezo']) { await p.click('#home'); await t.answer(`#example-${id}`, 'beside my data'); await p.waitForSelector(`#tech-${id}[aria-pressed=true]`); await p.waitForSelector('#datasets li'); await p.waitForSelector(`#tech-${id} .dot`); }
    await p.click('#new'); const b = p.locator('dialog button', { hasText: /Discard|without/ }); if (await b.count()) await b.first().click(); await p.waitForSelector('#start'); await p.click('#example-cv'); await p.waitForSelector('#datasets li');
  });
  await step('simple view: what is needed in front, the rest in one line that names changes; the result is the same', async () => {
    await p.click('#detail-simple'); await p.click('#tab-cv-dunn'); assert.equal(await p.locator('#more-cv-dunn').evaluate(e => e.open), false); await t.run(); const a = await text('#result-values');
    await p.click('#more-cv-dunn summary'); const f = p.locator('#more-cv-dunn input').first(), id = await f.getAttribute('id'); await t.set(`[id="${id}"]`, '7'); assert.match(await text('#more-cv-dunn summary'), /Changed: .*7/); await t.set(`[id="${id}"]`, '');
    await p.click('#detail-advanced'); assert.equal(await p.locator('#more-cv-dunn').count(), 0); assert.match(a, /Median R²/); assert.match(await text('#headline'), /Surface share/);
  });
  await step('dark screen, kept after a restart; no technique without data is empty', async () => {
    await p.click('#theme'); const dark = () => p.evaluate(() => document.documentElement.dataset.theme), was = await dark(); await p.click('#tech-gcd'); await p.waitForSelector('#empty-tech'); await p.click('#tab-gcd-cycling'); await p.waitForSelector('#empty-tech'); await t.shot('v2-dark');
    const q = await p.context().newPage(); await q.goto(t.url); await q.waitForSelector('#start'); assert.equal(await q.evaluate(() => document.documentElement.dataset.theme), was); await q.close(); await p.click('#theme'); assert.notEqual(await dark(), was);
  });
  await step('a calculation for one dataset offers to use only one', async () => { await p.click('#empty-demo'); await p.waitForSelector('#datasets li'); if (await p.locator('#one-only').count()) { await p.locator('#one-only button').first().click(); await t.tick(); } assert.equal(await p.locator('#one-only').count(), 0); });
  await step('battery: material values, C-rate and utilization', async () => {
    await p.click('#tab-gcd-rate'); await p.click('#tick-all'); await t.form({ type: 'bat', setup: '3E', per: 'mass', mass: '5', theory: 'nM' }); await p.click('#preset-lfp'); await t.tick(); assert.equal(await p.inputValue('#f-Mth'), '157.76'); await t.run();
    near(await t.value('Theoretical capacity'), 169.9, 0.001); assert.match(await text('#headline'), /Utilization/); await t.shot('v2-crate');
  });
}, { home: true });

await check('version 2: press a gel', async t => {
  const { p, step, text } = t;
  await step('play: press with the mouse and with the space bar, let the app press, look without the start values', async () => {
    const volt = async () => parseFloat((await text('#play-volt')).replace('−', '-')); await p.click('#tech-sim'); await p.waitForSelector('#play-pad'); assert.match(await text('#gel-play'), /a toy, not a calculation/); const b = await p.locator('#play-pad').boundingBox(); await p.click('#play-speed-1');
    await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await p.mouse.down(); await p.waitForFunction(() => parseFloat(document.querySelector('#play-volt').textContent) > 3); await p.mouse.move(b.x + b.width / 2, b.y - 40); await p.mouse.up(); assert.match(await text('#play-says'), /You let go/);
    await p.click('#play-clear'); assert.equal(await volt(), 0); await p.focus('#play-pad'); await p.keyboard.down(' '); await p.waitForFunction(() => /holding|jump/.test(document.querySelector('#play-says').textContent)); await p.keyboard.up(' ');
    await p.click('#play-script-rest'); await p.waitForFunction(() => /its memory/.test(document.querySelector('#play-says').textContent), null, { timeout: 15000 }); await p.click('#play-view-zero'); assert.match(await text('#gel-play'), /hides drift and memory/); await t.shot('v2-play'); await p.click('#play-clear');
  });
  await step('mystery gel: a guess before the tests decide is called luck; the right tests prove it', async () => {
    await p.click('#play-mode-mystery'); await p.click('#test-thick'); await p.click('#test-stiff'); const slow = async id => { await p.click(id); return !/stays the same/.test(await text('#mystery-says')); }, thick = await slow('#test-thick'), stiff = await slow('#test-stiff');
    await p.click(`#story-${!thick ? 'electrodes' : stiff ? 'liquid' : 'ions'}`); assert.match(await text('#mystery-says'), /^Yes/); assert.match(await text('#mystery-end'), /Proven with 2 tests/); assert.match(await text('#mystery-score'), /1 of 1/); await t.shot('v2-mystery');
    await p.click('#mystery-new'); await p.click('#story-ions'); assert.match(await text('#mystery-says') + await text('#mystery-end'), /No, it was|luck/); await p.click('#play-mode-play'); await p.click('#play-model');
  });
  await step('simple view: a question, few inputs, one click; the picture follows the five steps', async () => {
    await p.click('#detail-simple'); assert.equal(await p.inputValue('#f-vary'), 'none'); assert.ok(await p.locator('#more-sim-virtual').evaluate(e => !e.open)); await t.run(); await p.waitForSelector('#scene');
    for (const [id, re] of [['before', /Nothing moves/], ['press', /squeezes the liquid/], ['hold', /flows out/], ['release', /load goes away/], ['rest', /pressure of the liquid/]]) { await p.click(`#scene-${id}`); assert.match(await text('#scene-says'), re); }
    assert.match(await text('#suite-result'), /simulated, not measured/); assert.match(await text('#suite-result'), /not as a number for your gel/); await p.click('#scene-play'); await p.waitForFunction(() => !/Nothing moves/.test(document.querySelector('#scene-says').textContent)); await p.click('#scene-play'); await t.shot('v2-press-a-gel');
  });
  await step('another question compares two gels; the picture comes back with the project', async () => {
    await p.selectOption('#f-vary', 'level'); await t.set('#f-v_x_level', '5 20'); await t.set('#f-vn', '1'); await t.run(); await p.waitForSelector('#scene-run-1'); await p.click('#scene-run-1'); assert.equal(await p.getAttribute('#scene-run-1', 'aria-pressed'), 'true');
    const f = await t.save('#save', 'gel.kpa.json'); await p.setInputFiles('#project-input', f); await p.waitForFunction(() => /[Oo]pened/.test(document.querySelector('#status').textContent)); await p.click('#tech-sim'); await p.waitForSelector('#scene-run-1');
  });
});

const CYCLES = file('two-cycles.mpt', ['EC-Lab ASCII FILE', 'Nb header lines : 5', `Acquisition started on : ${clock(0)}`, '', 'freq/Hz\tRe(Z)/Ohm\t-Im(Z)/Ohm\tcycle number', ...[1, 2].flatMap(c => [1000, 100, 10].map((f, i) => [f, 10 + i, 1 + i, c].join('\t')))].join('\r\n'));
await check('version 2: times that the files do not give', async t => {
  const { p, step, text } = t, minutes = () => p.locator('#pr-table tbody tr input.num').evaluateAll(a => a.map(e => e.value));
  await step('two cycles without a time column: the second has no time until it is typed', async () => { await t.load([CYCLES]); await p.click('#tab-temp'); await p.click('#temp-program'); await p.waitForSelector('#program'); assert.deepEqual(await minutes(), ['0', '']); assert.match(await text('#pr-notime'), /do not say when/); });
  await step('a log that only counts its rows is used after the unit is stated', async () => {
    await p.click('#pr-mode-log'); await p.setInputFiles('#pr-file', file('log-index.csv', 'index,Temperature/°C\n0,20\n60,40\n')); await p.waitForSelector('#pr-ask'); assert.match(await text('#pr-ask'), /"index" is a time/); assert.equal(await p.isDisabled('#pr-ok'), true); assert.equal(await p.locator('#pr-log').count(), 0); await t.shot('v2-log-ask');
    await p.selectOption('#pr-unit', '60'); await p.waitForSelector('#pr-log'); assert.match(await text('#pr-log'), /in minutes, as you stated/); await p.locator('#pr-table tbody tr').nth(1).locator('input.num').fill('30'); await p.keyboard.press('Tab'); await t.tick(); assert.match(await p.locator('#pr-table tbody tr').nth(1).innerText(), /30/); assert.equal(await p.isDisabled('#pr-ok'), false);
    await p.setInputFiles('#pr-file', file('log-time.csv', 'time/s,Temperature/°C\n0,20\n60,40\n')); await p.waitForFunction(() => /time\/s/.test(document.querySelector('#pr-log')?.textContent)); assert.equal(await p.locator('#pr-ask').count(), 0); await p.click('#pr-cancel');
  });
});

await check('version 2: long file names', async t => {
  const { p, step } = t, rows = [1, 1.01, 1.02].flatMap((I, s) => Array.from({ length: 6 }, (_, k) => [s * 6 + k, 50 + 50 * I, I].join(',')));
  await step('the warnings of a film with a long name stay inside the result, light and dark', async () => {
    await p.setViewportSize({ width: 1366, height: 768 }); await t.tech('film'); await t.bring([file(`${'PEDOT_PSS_long_name_'.repeat(5)}.csv`, `time (s),V (mV),I (mA)\n${rows.join('\n')}\n`)]); for (const [k, v] of [['filmL', '5'], ['filmW', '10'], ['filmD', '100']]) await t.set(`#meta-${k}`, v); await p.click('#tab-film-4band'); await t.run();
    near(await t.value('Electronic conductivity σ'), 1000, 1e-3);
    for (let i = 0; i < 2; i++) { const wide = await p.locator('#suite-result .msg').evaluateAll(a => a.map(e => [e.scrollWidth, e.clientWidth])); assert.ok(wide.length > 1 && wide.every(([s, c]) => s <= c), JSON.stringify(wide)); await t.shot(`v2-long-${i}`); await p.click('#theme'); }
  });
});

await check('version 2: temperature program', async t => {
  const { p, step, text } = t;
  await step('21 spectra from the home screen, one dialog', async () => { await p.click('#home'); await p.setInputFiles('#file-input', EIS); await p.waitForSelector('#im-ok:enabled'); await p.check('#im-same'); await p.click('#im-ok'); await p.waitForSelector('dialog', { state: 'detached' }); await p.waitForSelector('#datasets li'); assert.equal(await p.locator('#datasets li').count(), EIS.length); });
  await step('conductivity of all', async () => {
    await p.selectOption('#geo-kind', 'through'); await t.set('#geo-thick', '100'); await t.set('#geo-area', '1'); await t.targets('#copy-geo'); await p.click('#calculate-all'); await p.waitForSelector('#targets'); await p.click('#targets-all'); await p.click('#targets-ok'); await p.waitForSelector('#targets', { state: 'detached' }); assert.match(await text('#status'), /21 results/);
  });
  await step('the oven program gives each spectrum its temperature, shown before it is written', async () => {
    await p.click('#tab-temp'); await p.click('#temp-program'); await p.waitForSelector('#program'); assert.equal(await p.locator('#pr-ok').isDisabled(), true);
    for (const [k, v] of Object.entries({ T0: '30', T1: '50', step: '10', hold: '60', rate: '1' })) await t.set(`#pr-${k}`, v);
    assert.match(await text('#pr-says'), /3 steps: 30, 40, 50 °C.*200 min/); assert.equal(await p.locator('#pr-curve svg').count(), 1); assert.match(await p.locator('#pr-table tbody tr').nth(20).innerText(), /50/); await t.shot('v2-program');
    await t.set('#pr-group', 'gel'); await p.click('#pr-ok'); await p.waitForSelector('#program', { state: 'detached' });
  });
  await step('stable points are found at each step; Ea is the one the data were made with', async () => {
    assert.equal(await p.inputValue('#temp-steady'), 'auto'); await p.click('#temp-run'); await p.waitForSelector('#temp-result'); assert.equal(await p.locator('#temp-points tbody tr').count(), 3); near(read((await text('#arr-ea')).replace('Ea = ', '')), 15, 0.002); await t.shot('v2-series');
  });
  await step('saved and opened again: temperatures, times and the series are current', async () => {
    const f = await t.save('#save', 'oven.kpa.json'); await p.setInputFiles('#project-input', f); await p.waitForFunction(() => /[Oo]pened/.test(document.querySelector('#status').textContent)); await p.click('#tab-temp'); assert.equal(await p.locator('#temp-stale').count(), 0); assert.match(await text('#arr-ea'), /15/);
  });
});

await check('version 2: every technique at the size of a lab laptop', async t => {
  const { p, step } = t;
  for (const [w, hh] of [[1366, 768], [1093, 614], [911, 512]]) await step(`${w} × ${hh}`, async () => {
    await p.setViewportSize({ width: w, height: hh });
    for (const id of ['home', 'tech-eis', 'tech-cv', 'tech-gcd', 'tech-cat', 'tech-ely', 'tech-rfb', 'tech-film', 'tech-piezo', 'tech-sim']) {
      await p.click(`#${id}`); await t.tick(); const bad = await p.evaluate(() => [document.documentElement.scrollWidth > innerWidth && 'page is wider than the window', document.documentElement.scrollHeight > innerHeight && 'page is higher', ...['#save', '#quit', '#theme', '#home', '#tech-sim', ...(document.body.classList.contains('at-home') ? [] : ['#import', '#export-data', '#figure', '#compare'])].filter(s => { const r = document.querySelector(s)?.getBoundingClientRect(); return !r || !r.width || r.right > innerWidth + 1 || r.bottom > innerHeight + 1; })].filter(Boolean));
      assert.deepEqual(bad, [], `${id} at ${w}`);
    }
    await t.shot(`v2-${w}`);
  });
});
