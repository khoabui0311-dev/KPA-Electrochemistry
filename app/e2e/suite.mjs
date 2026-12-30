// End-to-end check of the techniques next to EIS, in the real app.   node app/e2e/suite.mjs   (options: see driver.mjs)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { check, file, near } from './driver.mjs';
import { demoCv } from '../src/suite/cv.mjs';
import { demoGcd, demoRfb } from '../src/suite/gcd.mjs';
import { demoPiezo } from '../src/suite/piezo.mjs';
import { demoFilm } from '../src/suite/film.mjs';
import { demoSim, demoSimForm } from '../src/suite/simulation.mjs';
import { demoCat, demoEly } from '../src/suite/catalysis.mjs';
import { LIBRARY_COMMIT, LIBRARY_PINS } from '../src/version.mjs';
import { freqs, csv } from '../tests/synthetic.mjs';

/* every technique: its own example files through the import dialog, with the facts a user has to state typed in the dialog */
const files = demo => demo().map(f => file(f.name, f.text));
const facts = (t, demo) => async f => { const d = demo().find(x => f.endsWith(x.name)); if (await t.p.locator('#ds-kind').inputValue() !== d.kind) await t.p.selectOption('#ds-kind', d.kind); for (const [k, v] of Object.entries(d.meta || {})) { const e = t.p.locator(`#ds-meta-${k}`); if (await e.count()) (await e.evaluate(n => n.tagName)) === 'SELECT' ? await e.selectOption(v) : await e.fill(v); } };
const only = async (t, re) => { for (const l of await t.p.locator('#datasets li').all()) { const b = l.locator('input[type=checkbox]').first(); if (await b.count() && await b.isEnabled()) await b.setChecked(re.test(await l.innerText())); } };
const reopen = async (t, name) => { const n = await t.p.locator('#datasets li').count(), f = await t.save('#save', name); await t.p.click('#new'); await t.p.waitForFunction(() => !document.querySelector('#suite-result')); await t.p.setInputFiles('#project-input', f); await t.p.waitForSelector('#suite-result'); assert.equal(await t.text('#result-state'), 'current'); assert.equal(await t.p.locator('#datasets li').count(), n); };

await check('suite: CV', async t => {
  const { step, tech, bring, form, run, value, cells, text, shot, save } = t; const p = t.p, files = demoCv().map(f => file(f.name, f.text));
  await step('import a scan-rate series; the rates come from the file names and are shown', async () => {
    await tech('cv');
    await bring(files, async () => { assert.match(await text('dialog .meta-fields'), /from the file name/); });
    assert.equal(await p.locator('#datasets li').count(), 6); assert.match(await text('#datasets'), /100 mV\/s/); await shot('cv-data');
  });
  await step('cycles and peaks', async () => { await p.click('#tab-cv-cycles'); await form({ def: 'top', base: 'none' }); await run(); assert.equal((await cells('Cycles and peaks', 'Cycle')).length, 12); near(+(await cells('Cycles and peaks', 'E_pa'))[1], 0.4, 1e-3); });
  await step('Dunn gives the k₁ the data were made with', async () => { await p.click('#tab-cv-dunn'); await run(); assert.equal((await text('#result-values')).includes('yes'), true); const s = +(await cells('Contributions', 'Surface part'))[5]; near(s, 100 * 2 * 0.02 * 0.79, 1e-4); await shot('cv-dunn'); });
  await step('Trasatti, kinetics, storage', async () => {
    await p.click('#tab-cv-trasatti'); await run(); near(await value('Outer charge q*_outer'), 1000 * 0.02 * 0.79, 1e-3);
    await p.click('#tab-cv-kinetics'); await p.click('#run'); await p.waitForSelector('#panel .msg.error'); assert.match(await text('#panel'), /Choose: System/);
    await form({ def: 'base', system: 'solution', model: 'rev', A: '1', C: '1' }); await run(); near(await value('b-value of the peak currents'), 0.5, 1e-3); await shot('cv-kinetics');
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

await check('suite: charge–discharge', async t => {
  const { step, tech, bring, form, run, value, cells, shot } = t; const p = t.p;
  await step('import files with a current column', async () => { await tech('gcd'); await bring(files(demoGcd), facts(t, demoGcd)); assert.equal(await p.locator('#datasets li').count(), 5); });
  await step('capacitance and ESR of the known capacitor', async () => { await p.click('#tab-gcd-rate'); await only(t, /capacitor/); await form({ type: 'cap', setup: '2E', per: 'mass', mass: '10' }); await run(); near(await value('ESR from the IR drop at all currents'), 0.5, 1e-3); for (const c of await cells('Results at each current', 'Cell capacitance')) near(+c, 100, 5e-3); await shot('gcd-rate'); });
  await step('cycling', async () => { await p.click('#tab-gcd-cycling'); await only(t, /cycling/); await form({ type: 'cap', setup: '2E', per: 'mass', mass: '10' }); await run(); near(await value('Complete cycles'), 30, 1e-9); await shot('gcd-cycling'); });
  await step('save and reopen', () => reopen(t, 'gcd.kpa.json'));
});
await check('suite: flow battery', async t => {
  const { step, tech, bring, form, run, value, cells, text, shot } = t; const p = t.p, chem = { n: '1', conc: '0.5', volCls: '10' };
  await step('import', async () => { await tech('rfb'); await bring(files(demoRfb), facts(t, demoRfb)); });
  await step('cycling: switches recorded on both sides, so every number is given', async () => { await p.click('#tab-rfb-cycling'); await form({ area: '5', ...chem }); await run(); near(await value('Current density'), 100, 1e-6); near(await value('Theoretical capacity'), 134.007, 1e-4); near(await value('Mean energy efficiency'), 73, 0.03); assert.doesNotMatch(await text('#suite-result'), /not known/); await shot('rfb-cycling'); });
  await step('polarization', async () => { await p.click('#tab-rfb-pol'); await run(); assert.equal((await cells('Polarization', 'ASR, discharge')).length, 3); await shot('rfb-pol'); });
  await step('Nernst, pseudo-OCV, self-discharge', async () => { await p.click('#tab-rfb-ocv'); await run(); near(await value('Apparent n, both sides'), 1, 1e-3); await p.click('#tab-rfb-pseudo'); await form(chem); await run(); await p.click('#tab-rfb-self'); await form({ ...chem, area: '5', soc0: '95' }); await run(); near(+(await cells('Self-discharge', 'Crossover current'))[0], 2, 1e-2); });
  await step('save and reopen', () => reopen(t, 'rfb.kpa.json'));
});
await check('suite: electrocatalysis', async t => {
  const { step, tech, bring, form, run, value, cells, text, shot } = t; const p = t.p;
  await step('import; reference, pH, area and R_u are stated', async () => { await tech('cat'); await bring(files(demoCat), facts(t, demoCat)); });
  await step('LSV needs the choice about the ohmic drop, then gives the known Tafel slopes', async () => { await p.click('#tab-cat-lsv'); await form({ rxn: 'HER', prod: 'H2', lo: '2', hi: '50' }); await p.click('#run'); await p.waitForSelector('#panel .msg.error'); assert.match(await text('#panel'), /Ohmic drop/); await form({ ir: 'take' }); await run(); const b = (await cells('Results', 'Tafel slope')).map(Number); near(b[0], 30, 0.02); near(b[1], 60, 0.02); await shot('cat-lsv'); });
  await step('C_dl, drift, faradaic efficiency', async () => { await p.click('#tab-cat-cdl'); await form({ Em: '0.15', cs: '40' }); await run(); near(await value('Double-layer capacitance C_dl'), 2, 1e-3); near(await value('Roughness factor'), 50, 1e-3); await p.click('#tab-cat-stab'); await run(); assert.equal((await cells('Drift', 'Drift')).length, 1); });
  await step('save and reopen', () => reopen(t, 'cat.kpa.json'));
});
await check('suite: electrolyzer', async t => {
  const { step, tech, bring, form, run, value, cells, shot } = t; const p = t.p, sys = { type: 'water', catP: 'H2', anP: 'O2', T: '80', feC: '100', feA: '100' };
  await step('import', async () => { await tech('ely'); await bring(files(demoEly), facts(t, demoEly)); });
  await step('losses and energy', async () => { await p.click('#tab-ely-cell'); await form({ ...sys, jT: '1 2' }); await run(); near(await value('Reversible voltage E_rev'), 1.1825, 1e-4); near(+(await cells('At the chosen currents', 'Ohmic loss'))[0], 0.1, 1e-6); await shot('ely-cell'); });
  await step('durability uses the same cell', async () => { await p.click('#tab-ely-dur'); await run(); near(+(await cells('Durability', 'Rise'))[0], 20, 1e-2); });
  await step('save and reopen', () => reopen(t, 'ely.kpa.json'));
});
await check('suite: film conductivity', async t => {
  const { step, tech, bring, run, value, cells, text, shot } = t; const p = t.p;
  await step('import two films with their sizes; σ of both', async () => { await tech('film'); await bring(files(demoFilm), facts(t, demoFilm)); await p.click('#tab-film-4band'); await run(); const s = (await cells('Films', 'σ (S/cm)')).map(Number); near(s[0], 1, 1e-3); near(s[1], 800, 1e-3); assert.match(await text('#headline'), /Conductivity σ/); await shot('film'); });
  await step('a changed thickness makes it out of date; without it there is still a sheet resistance', async () => { const d = p.locator('#panel input[id$="-filmD"]').first(), id = await d.getAttribute('id'); await t.set(`[id="${id}"]`, ''); assert.equal(await text('#result-state'), 'out of date'); await run(); assert.match(await text('#suite-result'), /no conductivity: enter the film thickness/); await t.set(`[id="${id}"]`, '100'); await run(); });
  await step('save and reopen', () => reopen(t, 'film.kpa.json'));
  await step('an EC-Lab file of a resistor dropped at home opens here', async () => { await p.click('#new'); await p.waitForSelector('#start'); const l = [1, 2, 3, 2].flatMap((i, s) => Array.from({ length: 20 }, (_, k) => [s * 5 + k / 4, i * 0.002, i].join('\t'))); await p.setInputFiles('#file-input', file('resistor.mpt', ['EC-Lab ASCII FILE', 'Nb header lines : 6', '', 'Galvanostatic Cycling with Potential Limitation', '', 'time/s\tEwe/V\tI/mA', ...l].join('\n'))); await p.waitForSelector('#ds-kind'); assert.equal(await p.inputValue('#ds-kind'), 'film'); await p.click('#ds-ok:enabled'); await p.waitForSelector('#datasets li'); await p.click('#tab-film-4band'); await run(); near(await value('Resistance between the inner bands'), 2, 1e-6); });
  await step('a long file name leaves the sizes in sight, and they stay open while they are typed', async () => {
    const was = p.viewportSize(); await p.setViewportSize({ width: 1366, height: 768 }); await p.click('#detail-simple'); const d = demoFilm()[0]; await p.locator('#datasets input').first().uncheck(); await t.tick(); await bring([file(`${'PEDOT_PSS_long_name_'.repeat(4)}1.csv`, d.text)]); await p.click('#tab-film-4band'); await t.tick(); assert.match(await text('#panel'), /Type L, w and d/);
    for (const [k, v] of Object.entries(d.meta)) { const e = p.locator(`#panel input[id$="-${k}"]`).last(), id = await e.getAttribute('id'), b = await e.boundingBox(); assert.ok(b && b.x + b.width <= 1366, `${k} is in sight`); await t.set(`[id="${id}"]`, v); }
    await run(); near(await value('Electronic conductivity σ'), 1, 1e-3); await p.click('#detail-advanced'); await p.setViewportSize(was);
  });
});
await check('suite: piezoionic', async t => {
  const { step, tech, bring, form, run, value, cells, text, shot } = t; const p = t.p; let log;
  await step('import recordings, a load log, a polarization curve and CVs', async () => { await tech('piezo'); await bring(files(demoPiezo), facts(t, demoPiezo)); assert.equal(await p.locator('#datasets li').count(), 11); });
  await step('events: a model has to be chosen; then the known τ', async () => { await p.click('#tab-pz-events'); await only(t, /steps/); await p.click('#run'); await p.waitForSelector('#panel .msg.error'); assert.match(await text('#panel'), /Choose: Model/); await form({ model: 'rd' }); await run(); near(await value('Rise time τ_r'), 0.5, 0.02); near(await value('Decay time τ_d'), 8, 0.01); assert.equal((await cells('Events', 'Type')).length, 6); await shot('pz-events'); });
  await step('whole recording', async () => { await p.click('#tab-pz-whole'); await form({ wmodel: 'rd' }); await run(); near(await value('Amplitude a'), 2, 0.01); await shot('pz-whole'); });
  await step('lock-in and band-pass', async () => { await p.click('#tab-pz-lockin'); await only(t, /Hz/); await run(); near(await value('Rise time τ_r'), 0.5, 0.01); await shot('pz-lockin'); });
  await step('load log 5 s off: found, then typed by the user', async () => { await p.click('#tab-pz-align'); await only(t, /nolog/); log = await p.locator('#f-log option').last().getAttribute('value'); await form({ log }); await run(); near(await value('Time shift of the log'), 5, 0.01); await p.click('#tab-pz-events'); await form({ loadFrom: 'log', log, shift: '5' }); await run(); assert.equal((await cells('Events', 'Type')).length, 6); });
  await step('raw OCV: a model has to be chosen; the ranking is exploratory and the holdout has its own error', async () => {
    await p.click('#tab-pz-raw'); await only(t, /steps/); assert.match(await text('#nature'), /^Recording analysis/); await form({ loadFrom: 'own', from: 'load', rmodel: '' }); await p.click('#run'); await p.waitForSelector('#panel .msg.error'); assert.match(await text('#panel'), /Choose: Model of the voltage/);
    await form({ rmodel: 'M2', rtau2: '8' }); await run(); assert.equal(await value('Relaxation time, slow'), 8); assert.match(await text('#result-values'), /press 3, not used by any fit or comparison/); assert.match(await text('#suite-result'), /order of the models is exploratory/); assert.equal(await text('#result-nature'), 'recording analysis'); await shot('pz-raw');
  });
  await step('force, displacement and voltage together, beside an unloaded control', async () => {
    const T = Array.from({ length: 2001 }, (_, i) => i / 10), on = x => [30, 100].some(a => x >= a && x < a + 20), tab = (head, ...c) => `${head.join(',')}\n${T.map((_, i) => c.map(q => q[i]).join(',')).join('\n')}\n`, both = file('sync.csv', tab(['time (s)', 'voltage (mV)', 'force (N)', 'displacement (mm)'], T, T.map(x => (on(x) ? 3 * Math.exp(-((x - 30) % 70) / 5) : 0)), T.map(x => (on(x) ? 4 : 0)), T.map(x => (on(x) ? 0.2 : 0)))), ctl = file('control.csv', tab(['time (s)', 'voltage (mV)'], T, T.map(x => 0.05 * Math.sin(x))));
    await bring([both, ctl], async f => { await p.selectOption('#ds-kind', 'piezo'); }); await p.click('#tab-pz-sync'); await only(t, /^\W*sync/); await p.locator('#f-ctl').selectOption({ label: 'control' }); await run(); assert.equal(await p.locator('#panel .hint').count(), 0); assert.deepEqual(await cells('Channels', 'Channel'), ['Voltage', 'Force', 'Displacement']); near(await value('Peak of the load (force)'), 4, 1e-9); near(await value('Largest displacement from the value before'), 200, 1e-9); assert.deepEqual(await cells('Presses against the unloaded control', 'Larger'), ['yes', 'yes']); await shot('pz-sync');
  });
  await step('Butler–Volmer and CV series', async () => { await p.click('#tab-pz-bv'); await only(t, /polarization/); await form({ cfg: 'three', Ae: '1', n: '1' }); await run(); near(await value('Exchange current density j₀'), 0.1, 1e-3); assert.equal(await p.locator('#result-limit').count(), 0); await form({ lim: true }); await run(); assert.equal(await t.text('#result-limit'), 'j₀ not qualified'); assert.match(await t.text('#result-values'), /j₀\s+–\s+mA\/cm²\s+not given: not qualified/); await shot('pz-bv-limit'); await p.click('#tab-pz-cv'); await only(t, /redox/); await form({ cfg: 'three', A: '1', n: '1', c: '1', Ru: '0' }); await run(); near(await value('Rate constant k⁰'), 0.01, 0.05); });
  await step('save and reopen', () => reopen(t, 'piezo.kpa.json'));
});

await check('suite: piezoionic impedance', async t => {
  const { step, tech, bring, form, run, value, cells, text, shot, save } = t; let p = t.p, f; const w = q => 2 * Math.PI * q, state = () => text('#result-state');
  // a gel of 50 ohm in series with 1000 ohm parallel to a CPE (1e-5, 0.9): sigma = 0.05 / 50 S/cm, tau = (1000 * 1e-5)^(1 / 0.9) s
  const z = q => { const a = 1e-3 + 1e-5 * w(q) ** 0.9 * Math.cos(0.45 * Math.PI), b = 1e-5 * w(q) ** 0.9 * Math.sin(0.45 * Math.PI), d = a * a + b * b; return [50 + a / d, -b / d]; };
  const refit = async () => { await p.click('#fit-run'); await p.waitForFunction(() => document.querySelector('#fit-verdicts') && !document.querySelector('#fit-stale') && !document.querySelector('#fit-cancel')); };
  const confirm = async k => p.locator(`#f-${k}`).selectOption({ index: 1 }), refused = async re => { await p.click('#run'); await p.waitForSelector('#panel .msg.error'); assert.match((await p.locator('#panel .msg.error').allInnerTexts()).join(' '), re); };
  const cell = { model: 'interface', Rb: 'R1', Rp: 'R2', Q: 'CPE1', cell: 'symmetric', geo: 'stack', L: '2', A: '4', Rin: '10', T: '25', n: '1', c: '10', couple: 'redox' };
  await step('a fit made under EIS is listed, not chosen; nothing is calculated without a choice', async () => {
    await t.load([file('gel_cell.csv', csv(freqs(1e6, 0.1, 10), z))]); await p.click('#tab-fit'); await t.set('#fit-circuit', 'R1-p(R2,CPE1)'); await refit();
    await tech('piezo', 'pz-eis'); for (const k of ['fit', 'model', 'Rb', 'Q', 'okFit']) assert.equal(await p.locator(`#f-${k}`).inputValue(), '', k); await refused(/Choose: Fit of the spectrum/); });
  await step('chosen but not confirmed: refused; confirmed: the values written down above', async () => {
    await p.locator('#f-fit').selectOption({ index: 1 }); await form(cell); await refused(/I confirm this fit/); await confirm('okFit'); await t.tick(); await run();
    const col = async k => (await cells('How each value was obtained', k)), names = await col('Quantity'); near(await value(names[0]), 1e-3, 1e-4); assert.ok((await col('Value')).some(v => Math.abs(+v / 0.01 ** (1 / 0.9) - 1) < 1e-3)); assert.deepEqual(await cells('Taken from the fit', 'Parameter'), ['R1', 'R2', 'CPE1.Q', 'CPE1.n']); await shot('pz-eis'); });
  await step('another role voids the confirmation', async () => { await form({ Q: '' }); await form({ Q: 'CPE1' }); assert.notEqual(await p.locator('#f-okFit').inputValue(), ''); await form({ Rb: 'R2' }); assert.equal(await p.locator('#f-okFit').inputValue(), ''); assert.equal(await state(), 'out of date'); await form({ Rb: 'R1' }); assert.equal(await state(), 'current'); });
  await step('a time from a recording: chosen and confirmed by the user', async () => {
    await bring(files(demoPiezo).filter(q => /steps/.test(q)), facts(t, demoPiezo)); await p.click('#tab-pz-events'); await form({ model: 'rd' }); await run(); const td = await value('Decay time τ_d'); await p.click('#tab-pz-eis'); await t.tick();
    await form({ tauFrom: 'result' }); await p.locator('#f-tau').selectOption({ index: 1 }); await t.tick(); await form({ Lion: '2' }); await refused(/belongs to this cell/); await confirm('okTau'); await t.tick(); await run();
    const from = await cells('How each value was obtained', 'From'), v = await cells('How each value was obtained', 'Value'); near(+v[from.indexOf('transient')], 4e-6 / (Math.PI ** 2 * td), 1e-3); await shot('pz-eis-tau'); });
  await step('CSV and record name the fit, the file and the Library commit', async () => { const c = readFileSync(await save('#result-csv', 'pz_eis.csv'), 'utf8'); const pin = LIBRARY_PINS['toolbox/kpa_piezo_eis.mjs'], head = c.split('Setting,Value')[0]; assert.ok(head.includes(`KPA Library commit,${pin.commit}`) && head.includes(pin.blob) && !head.includes(LIBRARY_COMMIT)); assert.ok(c.split('Sources')[1].includes(LIBRARY_COMMIT)); assert.match(c, /gel_cell/); assert.match(c, /upper limit for any correlation/); const j = JSON.parse(readFileSync(await save('#result-json', 'pz_eis.json'), 'utf8')); assert.equal(j.status, 'current'); assert.equal(j.inputs.library, pin.commit); assert.equal(j.inputs.libraryFile.blob, pin.blob); assert.ok(j.inputs.linked.fit.sha256 && j.inputs.linked.tau.digest); });
  await step('save and reopen', async () => { await reopen(t, 'pz_eis.kpa.json'); f = `${process.env.E2E_OUT || fileURLToPath(new URL('../../e2e-output', import.meta.url))}/pz_eis.kpa.json`; });
  await step('a new fit under EIS: out of date, and it has to be confirmed again', async () => { await tech('eis'); await p.click('#tab-fit'); await t.set('#fit-fmin', '1'); await tech('piezo', 'pz-eis'); assert.equal(await state(), 'out of date'); await refused(/out of date/); await tech('eis'); await refit(); await tech('piezo', 'pz-eis'); assert.equal(await state(), 'out of date'); await refused(/I confirm this fit/); await confirm('okFit'); await t.tick(); await run(); assert.equal(await state(), 'current'); });
  await step('two arcs fitted with one: EIS shows the fit, Piezoionic refuses it with the reason; the fitting circuit is the choice of the user', async () => {
    p = await t.open(); const rc = (R, C) => q => { const x = w(q) * R * C; return [R / (1 + x * x), -R * x / (1 + x * x)]; }, make = (lead, ...a) => q => a.map(e => e(q)).reduce((u, v) => [u[0] + v[0], u[1] + v[1]], [lead, 0]), wide = freqs(1e6, 0.01, 10);
    await t.load([file('two_arcs.csv', csv(wide, make(50, rc(200, 1e-6), rc(5000, 2e-5)))), file('one_arc.csv', csv(wide, make(200, rc(5000, 2e-5))))]);
    for (const name of ['two_arcs', 'one_arc']) { await t.pick(name); await p.click('#tab-fit'); await t.set('#fit-circuit', 'R1-p(R2,CPE1)'); await refit(); if (name === 'two_arcs') assert.match(await text('#fit-verdicts'), /residual 20\.3 %/); }
    await tech('piezo', 'pz-eis'); await p.locator('#f-fit').selectOption({ index: 1 }); assert.match(await p.locator('#f-fit option').nth(1).innerText(), /cannot be used: the curve misses/); await form(cell); await confirm('okFit'); await t.tick(); await refused(/does not match its points.*20\.3 %.*your choice/); assert.equal(await p.locator('#suite-result').count(), 0); await shot('pz-eis-misfit');
    await tech('eis'); await t.pick('two_arcs'); await p.click('#tab-fit'); assert.equal(await p.locator('#fit-circuit').inputValue(), 'R1-p(R2,CPE1)'); assert.match(await text('#fit-verdicts'), /residual 20\.3 %/);
    await tech('piezo', 'pz-eis'); await p.locator('#f-fit').selectOption({ index: 2 }); await t.tick(); await confirm('okFit'); await t.tick(); await run(); near(await value('Ionic conductivity σ'), 2.5e-4, 1e-4); near(await value('Resistance of one interface times its area'), 1e4, 1e-4); assert.match(await text('#suite-result'), /is your statement/); });
  await step('a result of the first version: shown as saved, out of date, its CSV says which commit is meant', async () => {
    p = await t.open(); await p.setInputFiles('#project-input', fileURLToPath(new URL('../../fixtures/synthetic/project/saved_by_pz_eis_1.kpa.json', import.meta.url))); await p.waitForFunction(() => /Opened/.test(document.querySelector('#status').textContent)); await tech('piezo', 'pz-eis'); assert.equal(await state(), 'out of date'); assert.match(readFileSync(await save('#result-csv', 'pz_eis_old.csv'), 'utf8'), /Remark,.*is in 2f13b9f/); });
  await step('a fit changed in the project file is not used; a changed result is not opened', async () => {
    const o = JSON.parse(readFileSync(f, 'utf8')); o.spectra[0].fitResult.params[0].value *= 2; p = await t.open(); await p.setInputFiles('#project-input', file('pz_eis_fit.kpa.json', JSON.stringify(o))); await p.waitForFunction(() => /Opened/.test(document.querySelector('#status').textContent)); await tech('piezo', 'pz-eis'); assert.equal(await state(), 'out of date'); await confirm('okFit'); await t.tick(); await refused(/not verified/); await shot('pz-eis-edited');
    const b = JSON.parse(readFileSync(f, 'utf8')); b.results.find(r => r.workflow === 'pz-eis').values[0].value *= 2; p = await t.open(); await p.setInputFiles('#project-input', file('pz_eis_result.kpa.json', JSON.stringify(b))); await p.waitForFunction(() => /changed outside the app/.test(document.body.textContent)); });
  await step('the spectrum removed: the result stays, out of date', async () => { p = await t.open(); await p.setInputFiles('#project-input', f); await p.waitForFunction(() => /Opened/.test(document.querySelector('#status').textContent)); await tech('eis'); await p.click('#remove'); await p.locator('dialog button', { hasText: /^Remove/ }).last().click(); await tech('piezo', 'pz-eis'); assert.equal(await state(), 'out of date'); await refused(/Choose: Fit of the spectrum/); });
});

await check('suite: piezoionic simulation', async t => {
  const { step, tech, bring, form, run, value, cells, text, shot, save } = t; const p = t.p;
  await step('the benchmark, without any data: labelled as simulated everywhere', async () => { await tech('sim'); await p.click('#tab-sim-run'); await t.example('bench'); await t.tick(); assert.equal(await p.locator('#f-geo').inputValue(), '1d'); await form({ check: true }); await run(); near(await value('Voltage at the end of the first hold'), 0.835, 0.02); assert.match(await text('#suite-result'), /simulated/); await shot('sim-bench');
    const c = readFileSync(await save('#result-csv', 'sim.csv'), 'utf8'); assert.match(c, /SIMULATED \(model prediction, not a measurement\)/); assert.match(c, /KPA-PZSIM-01/); await p.click('#figure'); await p.waitForSelector('#export svg'); const s = readFileSync(await save('#exp-svg', 'sim.svg'), 'utf8'); assert.match(s, /\(simulated\)/); await p.click('#exp-close'); });
  await step('a disc in 2D', async () => { await t.example('charged'); await t.tick(); await form({ check: false }); await run(); near(await value('Largest voltage'), 1.7083, 1e-3); await shot('sim-disc'); });
  await step('a strip in 3D: progress, stop, nothing kept from the stopped run; then the full run', async () => {
    await t.example('plane'); await t.tick(); await p.click('#run'); await p.waitForFunction(() => /[1-9]\d* %/.test(document.querySelector('#progress')?.textContent || '')); await p.click('#stop'); await p.waitForFunction(() => !document.querySelector('#run').disabled); assert.equal((await text('#result-state')), 'out of date'); await run(); near(await value('Largest voltage'), 0.22992, 1e-3); await shot('sim-strip'); });
  await step('E, κ and the fixed charge come back from recordings', async () => { await bring(files(demoSim), facts(t, demoSim)); await p.click('#tab-sim-volt'); const { d_side, d_free, ...shown } = demoSimForm; await form({ ...shown, model: 'thin', eta: '0.05', c0: '1', phi0: '0.7', dp: '20', dm: '10', hp: '1' }); await p.click('#tab-sim-mech'); await run(); near(await value('Young’s modulus E (drained)'), 150, 0.02); await shot('sim-mech');
    await p.click('#tab-sim-volt'); await run(); near(await value('Fixed-charge density'), 0.3, 0.01); near(await value('Permeability κ'), 3e-16, 0.01); assert.match(await text('#suite-result'), /does not prove the mechanism/); await shot('sim-volt'); });
  await step('save and reopen', () => reopen(t, 'sim.kpa.json'));
});

await check('suite: unknown is said', async t => {
  const { step, tech, bring, form, run, cells, text, shot } = t; const p = t.p, state = () => text('#result-state');
  await step('results of rc.4 open unchanged and out of date', async () => { await p.setInputFiles('#project-input', fileURLToPath(new URL('../../fixtures/synthetic/project/saved_by_rc4.kpa.json', import.meta.url))); await p.waitForFunction(() => /Opened/.test(document.querySelector('#status').textContent)); await tech('gcd'); await p.click('#tab-gcd-rate'); await t.tick(); assert.equal(await state(), 'out of date'); near(+(await cells('Results at each current', 'ESR'))[0], 1.4, 1e-6); });
  await step('calculated again: limits instead of one charge and one ESR', async () => { await run(); assert.equal(await state(), 'current'); assert.ok(!(+(await cells('Results at each current', 'Discharge capacity'))[0] > 0)); const T = 'Limits from the unknown switch times'; for (const [c, want] of [['ESR (Ω)', 2], ['Discharge capacity (mAh)', 0.96 / 3.6]]) { const lo = +(await cells(T, `${c}, lowest`))[0], hi = +(await cells(T, `${c}, highest`))[0]; assert.ok(lo < want && want < hi, `${c}: ${lo} to ${hi}`); } assert.match(await text('#suite-result'), /does not say when the current switched/); await shot('gcd-limits'); });
  await step('flow battery: the same', async () => { await tech('rfb'); await p.click('#tab-rfb-cycling'); await t.tick(); assert.equal(await state(), 'out of date'); await run(); assert.match(await text('#result-values'), /between .* and/); await shot('rfb-limits'); });
  await step('charge–discharge without a current column, rests not found in every cycle: nothing is given, and the CSV says why', async () => {
    const L = ['time (s),V (V)']; for (let i = 0; ; i++) { const x = +(2.4 * i + (i % 2 ? 1.63 : 0)).toFixed(6); if (x > 448) break; let n = Math.floor(x / 112), u = x - n * 112; if (u < 1e-9 && x > 0) u = 112; const [s, q] = u <= 48 + 1e-9 ? [1, u] : u <= 56 + 1e-9 ? [0, 48] : u <= 104 + 1e-9 ? [-1, 104 - u] : [0, 0]; L.push(`${x},${(0.02 * q + 0.04 * s).toFixed(9)}`); }
    await tech('gcd'); await bring([file('no_current.csv', L.join('\n') + '\n')], async () => { await p.fill('#ds-meta-current', '20'); await p.selectOption('#ds-meta-currentUnit', 'mA'); }); await only(t, /no_current/); await p.click('#tab-gcd-rate'); await form({ type: 'cap', setup: '2E', per: 'none', rest: true }); await run();
    for (const c of ['Discharge capacity', 'Coulombic efficiency', 'Cell capacitance', 'ESR']) assert.ok(!(+(await cells('Results at each current', c))[0] > 0), c); for (const s of [await text('#suite-result'), readFileSync(await t.save('#result-csv', 'held.csv'), 'utf8')]) { assert.match(s, /not even limits are given/); assert.doesNotMatch(s, /R² 0|single capacitance|Consider "+battery/); } await shot('gcd-held');
  });
  await step('electrolyzer: refused below 0 °C, phase and reference stated at 80 °C', async () => { await tech('ely'); await p.click('#tab-ely-cell'); await t.tick(); assert.equal(await state(), 'out of date'); await p.click('#run'); await p.waitForFunction(() => /below 0 °C no phase/.test(document.body.textContent)); await form({ T: '80' }); await run(); assert.match(await text('#result-values'), /liquid water, gases at 1 bar/); assert.match(await text('#result-values'), /value at 25 °C, used at 80 °C/); await shot('ely-80'); });
  await step('piezoionic: peak of the fitted curve', async () => { await tech('piezo'); await bring(files(demoPiezo).filter(f => /steps/.test(f)), facts(t, demoPiezo)); await p.click('#tab-pz-events'); await form({ model: 'rd', peak: 'curve' }); await run(); assert.match(await text('#suite-result'), /Peak and time to peak: of the fitted curve/); assert.ok(!(+(await cells('Events', 'Points averaged'))[0] > 0)); });
});
await check('suite: mixed project', async t => {
  const { step, tech, text, shot, save } = t; const p = t.p, seen = {}, tables = async () => (await t.p.locator('#suite-result table').allTextContents()).join('\n'), ready = () => p.waitForFunction(() => !document.querySelector('#stop') && /calculated\./.test(document.querySelector('#status').textContent));
  // technique: [calculation, kinds of its examples it uses, settings the user has to choose]
  const PLAN = { cv: ['cv-dunn'], gcd: ['gcd-rate'], cat: ['cat-lsv'], ely: ['ely-cell'], rfb: ['rfb-pol'], piezo: ['pz-events', /steps/], sim: ['sim-mech', /displacement/] };
  await step('an impedance project saved by the first version opens; its results are shown as saved', async () => { await p.setInputFiles('#project-input', fileURLToPath(new URL('../../fixtures/synthetic/project/saved_by_m1.kpa.json', import.meta.url))); await p.waitForFunction(() => /Opened/.test(document.querySelector('#status').textContent)); seen.eis = await text('#panel'); await shot('mixed-eis'); });
  await step('every technique: Load demo, calculate one result', async () => { for (const [id, [wf, use]] of Object.entries(PLAN)) {
    await tech(id); await t.demo(); if (use) await only(t, use); await p.click(`#tab-${wf}`); await t.tick(); await p.click('#run'); await ready().catch(async e => { throw new Error(`${wf}: ${await text('#panel')} ${e.message}`); }); seen[id] = await tables(); assert.equal(await text('#result-state'), 'current', wf); assert.ok(seen[id].length > 50, wf); } await shot('mixed-sim'); });
  let f; await step('unsaved work is asked about; Cancel keeps it', async () => { await p.click('#new'); await p.locator('dialog', { hasText: 'not saved' }).waitFor(); await p.locator('dialog button', { hasText: 'Cancel' }).click(); assert.equal(await tables(), seen.sim); f = await save('#save', 'mixed.kpa.json'); assert.equal(await text('#unsaved'), '✓ saved'); });
  await step('opened in a new window: every result as before, current, nothing recalculated', async () => {
    const q = await t.open(); await q.setInputFiles('#project-input', f); await q.waitForFunction(() => /Opened/.test(document.querySelector('#status').textContent)); assert.match(await t.text('#status'), /not recalculated/);
    for (const [id, [wf]] of Object.entries(PLAN)) { await q.click(`#tech-${id}`); await q.click(`#tab-${wf}`); await t.tick(); assert.equal(await tables(), seen[id], wf); assert.equal(await t.text('#result-state'), 'current', wf); assert.equal(await q.locator('.chip.sim').count(), 0, wf); }
    await q.click('#tech-eis'); await t.tick(); assert.equal(await t.text('#panel'), seen.eis); });
  await step('one changed dataset: only the results made from it are out of date', async () => { const q = t.p; await q.click('#tech-cv'); await q.click('#tab-cv-dunn'); await q.click('#tab-data'); await q.fill('#exclude', '20'); await q.press('#exclude', 'Tab'); await t.tick(); await q.click('#tab-cv-dunn'); assert.equal(await t.text('#result-state'), 'out of date'); assert.equal(await tables(), seen.cv); await t.shot('mixed-stale'); await q.click('#tech-gcd'); await q.click('#tab-gcd-rate'); assert.equal(await t.text('#result-state'), 'current'); });
});
