// Files in and out in the real app: workbooks, batches, export and import again, damaged files, .mpr comparison page.
//   node app/e2e/io.mjs     (see driver.mjs for the options)
import { readFileSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { check, file, near, root } from './driver.mjs';
import { mprFile, mptFile, eisRows, EIS_IDS, EIS_HEAD, rawBook, rowsXml } from '../tests/io_util.mjs';

const fx = n => path.join(root, 'fixtures/synthetic/xlsx', n), BOOK = fx('techniques_openpyxl.xlsx'), FORM = fx('formulas_libreoffice.xlsx');
const sheets = async (p, names) => { await p.waitForSelector('#sheet-list'); assert.equal(await p.isEnabled('#sheets-ok'), false, 'nothing is ticked beforehand'); for (const n of names) await p.check(`[data-sheet="${n}"]`); await p.click('#sheets-ok'); };
const status = (p, re) => p.waitForFunction(r => new RegExp(r).test(document.querySelector('#status').textContent), re.source);
const report = async p => { await p.click('#import-details'); const t = await p.innerText('#import-report'); await p.click('#report-close'); return t; };

await check('io: workbooks', async t => {
  let { p } = t;
  await t.step('this reader and the Library reader give the same plain cells', async () => {
    const n = await p.evaluate(async list => {
      const { openWorkbook } = await import('./src/io/xlsx.mjs'), { XLSXIO } = await import('./lib/kpa_instrument_io.mjs'); let n = 0;
      for (const l of list) {
        const u8 = Uint8Array.from(atob(l), c => c.charCodeAt(0)), mine = await openWorkbook(u8), lib = await XLSXIO.read(u8);
        for (const a of lib) { const b = mine.sheets.find(s => s.name === a.name); if (b.error) continue; const rows = b.text.split('\n').map(r => r.split('\t')); a.rows.forEach((r, i) => r.forEach((v, k) => { if (v === null || v === undefined) return; const c = rows[i][k] ?? ''; if (typeof v === 'number' && /^[+-]?[.\d][^:]*$/.test(c) && !/^\d{4}-/.test(c)) { if (Number(c) !== v) throw new Error(`${a.name} ${i + 1}/${k + 1}: ${c} and ${v}`); n++; } else if (typeof v === 'string' && c.replace(/^=?'?/, '') !== v.trim()) throw new Error(`${a.name} ${i + 1}/${k + 1}: ${c} and ${v}`); })); }
      }
      return n;
    }, [BOOK, FORM].map(f => readFileSync(f).toString('base64')));
    assert.ok(n > 1900, `${n} numbers compared`);
  });
  await t.step('impedance: choose a sheet, see row numbers, title, sign; edit the mapping again', async () => {
    await p.setInputFiles('#file-input', BOOK); assert.match(await (async () => { await p.waitForSelector('#sheet-list'); return p.innerText('#sheet-list'); })(), /old run[\s\S]*hidden in Excel[\s\S]*empty[\s\S]*a chart, no cells/); await t.shot('io-1-sheets');
    await sheets(p, ['EIS 25C']); await p.waitForSelector('#im-ok'); assert.match(await t.text('dialog'), /merged/); assert.equal(await p.inputValue('#im-header'), '3'); assert.equal(await p.locator('#im-delim').count(), 0); await t.shot('io-2-import');
    await p.click('#im-ok:enabled'); await status(p, /Imported 2 spectra/); assert.equal(await p.locator('#datasets li').count(), 2); assert.match(await report(p), /22 rows used, 1 not usable/);
    await p.click('#edit-mapping'); assert.equal(await p.inputValue('#im-header'), '3'); await p.click('#im-cancel'); await status(p, /unchanged/);
  });
  await t.step('several sheets of a workbook for one technique; unclear columns are asked for', async () => {
    await t.tech('gcd'); await p.setInputFiles('#file-input', BOOK); await sheets(p, ['GCD']); await p.waitForSelector('#ds-ok'); await p.click('#ds-ok:enabled'); await status(p, /Imported 1 dataset/);
    await t.tech('cat'); await p.setInputFiles('#file-input', BOOK); await sheets(p, ['CV 50 mVs-1', 'Stability']);
    await p.locator('dialog h2', { hasText: 'CV 50' }).waitFor(); await p.selectOption('#ds-kind', 'cv'); assert.equal(await p.inputValue('#ds-meta-rate'), '50'); await p.click('#ds-ok:enabled');
    await p.locator('dialog h2', { hasText: 'Stability' }).waitFor(); await p.selectOption('#ds-kind', 'timeI'); await p.waitForSelector('#ds-ok:disabled'); await p.selectOption('#ds-t', '3'); await p.click('#ds-ok:enabled'); await status(p, /Imported 2 datasets/); assert.equal(await p.locator('#datasets li').count(), 2);
  });
  await t.step('formulas: a tick is needed before the saved numbers are used', async () => {
    await p.setInputFiles('#file-input', FORM); await p.waitForSelector('#ds-kind'); await p.selectOption('#ds-kind', 'iv'); await p.waitForSelector('#ds-ok:disabled'); await p.selectOption('#ds-I', '2');
    await p.waitForFunction(() => /does not calculate formulas/.test(document.querySelector('#ds-messages').textContent)); await p.waitForSelector('#ds-ok:disabled'); await p.check('[id^="ds-ack-formula:2:"]'); await t.shot('io-3-formulas'); await p.click('#ds-ok:enabled'); await status(p, /Imported 1 dataset/); assert.match(await report(p), /8 rows used, 2 not usable[\s\S]*hidden/);
  });
  await t.step('save and open: the same project; a cut-off project file changes nothing', async () => {
    const a = await t.save('#save', 'io.kpa.json'), before = await t.text('#datasets'); assert.equal(JSON.parse(readFileSync(a)).files.length, 2, 'the workbook is stored once');
    await p.setInputFiles('#project-input', { name: 'cut.kpa.json', mimeType: 'application/json', buffer: readFileSync(a).subarray(0, 30000) }); await status(p, /was not opened/); assert.equal(await t.text('#datasets'), before); assert.equal(await t.text('#unsaved'), '✓ saved');
    p = await t.open(); await p.setInputFiles('#project-input', a); await status(p, /Opened io/); const b = await t.save('#save', 'io-2.kpa.json'), [x, y] = [a, b].map(f => { const d = JSON.parse(readFileSync(f)); delete d.savedAt; delete d.view; return d; }); assert.deepEqual(y, x);
  });
});

await check('io: batch and round trip', async t => {
  const { p } = t, eis = k => file(`T${k}.csv`, `f/Hz,Re/Ohm,Im/Ohm\n${[1e5, 1e4, 1e3, 100, 10, 1].map(f => `${f},${20 + k},${-100 / f}`).join('\n')}\n`);
  await t.step('batch: one dialog for equal files, a report that names the broken ones', async () => {
    await p.setInputFiles('#file-input', [eis(1), eis(2), file('cut.xlsx', readFileSync(BOOK).subarray(0, 9000)), file('old.xls', Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1])), eis(3)]);
    await p.waitForSelector('#im-same'); await p.check('#im-same'); await p.click('#im-ok:enabled'); await status(p, /Imported 3 spectra.*cut\.xlsx.*damaged.*old\.xls/); const r = await report(p); assert.equal((r.match(/imported: 1 spectrum/g) || []).length, 3); assert.equal((r.match(/refused/g) || []).length, 2);
  });
  await t.step('cancel all remaining stops a batch', async () => { await p.setInputFiles('#file-input', [eis(4), eis(5), eis(6)]); await p.click('#im-stop'); await status(p, /3 files cancelled/); assert.equal(await p.locator('#datasets li').count(), 3); });
  await t.step('demo data of every technique, exported as one workbook, comes back with the same numbers', async () => {
    for (const id of ['cv', 'gcd', 'cat', 'ely', 'rfb', 'piezo', 'sim']) { await t.tech(id); await t.demo(); }
    await p.click('#export-data'); await p.selectOption('#xd-scope', 'project'); const n = +(await t.text('#xd-count')).split(' ')[0]; assert.ok(n > 15); await t.shot('io-4-export'); const book = await t.save('#xd-ok', 'all.xlsx'); await status(p, /Saved to your download folder as/);
    const same = await p.evaluate(async b64 => {
      const { openWorkbook } = await import('./src/io/xlsx.mjs'), u8 = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), w = await openWorkbook(u8); return { n: w.sheets.length, formulas: w.sheets.reduce((s, x) => s + (x.formulas || 0), 0), last: w.sheets.at(-1).name };
    }, readFileSync(book).toString('base64')); assert.deepEqual(same, { n: n + 1, formulas: 0, last: 'Provenance' });
    await t.tech('eis'); await p.setInputFiles('#file-input', book); await sheets(p, ['T1']); await p.click('#im-ok:enabled'); await status(p, /Imported 1 spectrum/); assert.equal(await p.locator('#datasets li').count(), 4);
  });
  await t.step('a result as an Excel sheet has the numbers on the screen', async () => {
    await t.tech('ely', 'ely-cell'); await t.run(); const v = await p.locator('#result-values tr').nth(1).innerText(), f = await t.save('#result-xlsx', 'cell.xlsx');
    const text = await p.evaluate(async b64 => (await (await import('./src/io/xlsx.mjs')).openWorkbook(Uint8Array.from(atob(b64), c => c.charCodeAt(0)))).sheets[0].text, readFileSync(f).toString('base64')); assert.match(text, /^Result\t/); assert.match(text, /KPA Library commit/); assert.ok(v.length > 3);
    const cells = v.split('\t').map(s => s.trim()), name = cells.find(c => text.includes(c) && c.length > 3), line = text.split('\n').find(l => l.split('\t').includes(name)).split('\t').map(Number).find(Number.isFinite), shown = cells.map(c => +c.replace(/−/g, '-')).find(c => Number.isFinite(c) && c !== 0); near(line, shown, 2e-3, name);
  });
  await t.step('CSV export as zip', async () => { await p.click('#export-data'); await p.selectOption('#xd-format', 'csvfr'); const z = readFileSync(await t.save('#xd-ok', 'all.zip')); assert.equal(z.subarray(0, 2).toString(), 'PK'); assert.ok(z.includes('Provenance.csv')); });
});

await check('io: findings of the review', async t => {
  const { p } = t, f = (r, v, type = '') => `<c r="${r}"${type}><f>Old!B2</f><v>${v}</v></c>`, ok = '#ds-ok:enabled', list = p.locator('#datasets li');
  await t.step('formula numbers are confirmed for each sheet and each file, also with the same mapping', async () => {
    const iv = (n, v) => rowsXml([['E (V)', 'I (A)'], ...[2, 3, 4].map(r => [r / 10, r < n + 2 ? f(`B${r}`, v, r === 2 ? ' t="str"' : '') : 5])]), one = file('batch.xlsx', await rawBook({ One: iv(1, 1), Two: iv(3, 999), Three: iv(0) })), two = file('second.xlsx', await rawBook({ One: iv(1, 1) }));
    await t.tech('cat'); await p.setInputFiles('#file-input', [one, two]); await sheets(p, ['One', 'Two', 'Three']); await p.locator('dialog h2', { hasText: '› One' }).waitFor(); await p.selectOption('#ds-kind', 'iv'); await p.waitForSelector('#ds-ok:disabled');
    await p.check('[id^="ds-ack-formula:1:"]'); await p.check('#ds-same'); await p.click(ok);
    await p.locator('dialog h2', { hasText: '› Two' }).waitFor(); await p.waitForSelector('#ds-ok:disabled'); assert.equal(await p.inputValue('#ds-kind'), 'iv'); assert.match(await t.text('#ds-messages'), /3 cells of "I \(A\)"/); await t.shot('io-6-confirm'); await p.check('[id^="ds-ack-formula:1:"]'); await p.click(ok);
    await p.locator('dialog h2', { hasText: 'second' }).waitFor(); await p.waitForSelector('#ds-ok:disabled'); await p.click('#ds-cancel'); await status(p, /Imported 3 datasets.*1 cancelled/); const r = await report(p); assert.match(r, /3 values of "I \(A\)" \(column B, rows 2-4\) were saved by Excel with formulas/);
  });
  await t.step('the same for a batch of impedance sheets', async () => {
    const z = v => rowsXml([['freq/Hz', 'Re(Z)/Ohm', 'Im(Z)/Ohm'], [100, f('B2', v), -1], [10, f('B3', v), -2]]), b = file('z.xlsx', await rawBook({ One: z(1), Two: z(999) }));
    await t.tech('eis'); await p.setInputFiles('#file-input', b); await sheets(p, ['One', 'Two']); await p.locator('dialog h2', { hasText: '› One' }).waitFor(); await p.check('[id^="im-ack-formula:1:"]'); await p.check('#im-same'); await p.click('#im-ok:enabled');
    await p.locator('dialog h2', { hasText: '› Two' }).waitFor(); await p.waitForSelector('#im-ok:disabled'); await p.check('[id^="im-ack-formula:1:"]'); await p.click('#im-ok:enabled'); await status(p, /Imported 2 spectra/); assert.match(await report(p), /saved by Excel with formulas/);
  });
  await t.step('scan rates written as numbers and as formulas: one dataset for each value, with its rate', async () => {
    const rows = Array.from({ length: 12 }, (_, i) => [i / 10, i < 6 ? 1 : -1, i % 6 ? f(`C${i + 2}`, i < 6 ? 10 : 20) : i < 6 ? 10 : 20]), b = file('rates.xlsx', await rawBook({ CV: rowsXml([['E (V)', 'I (A)', 'Scan rate (mV/s)'], ...rows]) }));
    await t.tech('cv'); await p.setInputFiles('#file-input', b); await p.waitForSelector('#ds-group'); await p.selectOption('#ds-group', '2'); await p.waitForFunction(() => /listed when you have confirmed/.test(document.querySelector('dialog').textContent)); await p.waitForSelector('#ds-ok:disabled');
    await p.check('[id^="ds-ack-formula:2:"]'); await p.waitForFunction(() => /2 datasets: 10, 20/.test(document.querySelector('dialog').textContent)); await t.shot('io-7-rates'); await p.click(ok); await status(p, /Imported 2 datasets/); assert.equal(await list.count(), 2); assert.match(await t.text('#datasets'), /10 mV\/s[\s\S]*20 mV\/s/);
  });
  await t.step('CSV export: dangerous text is literal, also names; a stale result is marked', async () => {
    await t.tech('cat'); await p.setInputFiles('#file-input', file('=1+1.csv', 'E (V),I (A)\n0.1,-1\n0.2,2\n=HYPERLINK("http://example.invalid";"x"),3\n@SUM(1+1),4\n')); await p.selectOption('#ds-kind', 'iv'); await p.click(ok); await status(p, /Imported 1 dataset/);
    await t.tech('ely'); await t.demo(); await t.tech('ely', 'ely-cell'); await t.run(); const tick = await p.locator('#datasets li input[type=checkbox]').first(); await tick.click(); await t.tick();
    for (const [fmt, name] of [['csv', 'safe.zip'], ['csvfr', 'safe-fr.zip']]) {
      await p.click('#export-data'); await p.selectOption('#xd-scope', 'project'); await p.selectOption('#xd-format', fmt); const z = readFileSync(await t.save('#xd-ok', name)).toString('utf8');
      assert.match(z, /'=HYPERLINK/); assert.match(z, /'@SUM/); assert.match(z, /'=1\+1\.csv/); assert.doesNotMatch(z, /(^|[\n,;"])[=@](1\+1|HYPER|SUM)/m); assert.match(z, fmt === 'csv' ? /\n0\.1,-1,/ : /\n0,1;-1;/); assert.match(z, /OUT OF DATE/); assert.match(z, /\[column C\] = 10/); assert.match(z, /confirmed: saved values of 10 formulas/);
    }
  });
  await t.step('saved and opened again: nothing is asked again, nothing changes', async () => { const a = await t.save('#save', 'rev.kpa.json'); const q = await t.open(); await q.setInputFiles('#project-input', a); await status(q, /Opened rev/); assert.doesNotMatch(await t.text('#status'), /check the mapping/); const [x, y] = [a, await t.save('#save', 'rev-2.kpa.json')].map(n => { const d = JSON.parse(readFileSync(n)); delete d.savedAt; delete d.view; return d; }); assert.equal(x.version, 4); assert.deepEqual(y, x); });
});

await check('io: cycles 1.1 and 1.10', async t => {
  const { p } = t, text = 'freq/Hz,Re(Z)/Ohm,-Im(Z)/Ohm,cycle number\n' + [['1.1', 10], ['1.10', 20]].flatMap(([c, R]) => [1e5, 1e4, 1e3, 100, 10, 1].map(f => `${f},${R},${1e3 / f},${c}`)).join('\n') + '\n';
  await t.step('the import asks, and as text both spectra stay apart', async () => {
    await t.tech('eis'); await p.setInputFiles('#file-input', file('two.csv', text)); await p.waitForSelector('#im-cycle-as'); assert.ok(await p.locator('#im-ok').isDisabled()); assert.match(await t.text('#im-messages'), /1\.1 and 1\.10/); assert.match(await t.text('#im-count'), /1 spectrum: 12 rows/);
    await p.selectOption('#im-cycle-as', 'label'); await p.waitForFunction(() => /2 spectra: 12 rows/.test(document.querySelector('#im-count').textContent)); await t.shot('io-cycles'); await p.click('#im-ok'); await p.waitForSelector('dialog', { state: 'detached' }); assert.match(await t.text('#datasets'), /cycle 1\.1\)[\s\S]*cycle 1\.10\)/);
  });
});

await check('io: a curve labelled "-"', async t => {
  const { p } = t, j = Array.from({ length: 12 }, (_, i) => +(0.01 + 0.18 * i).toFixed(3)), rows = [['A', 0], ['B', 0.08], ['-', 0.216]].flatMap(([s, a]) => j.map(x => [+(1.48 + 0.05 * Math.log10(x / 0.01) + (0.13 + a) * x).toFixed(4), x, s]));
  const table = [['Cell voltage (V)', 'Current density (A/cm2)', 'Sample'], ...rows], book = file('dash.xlsx', await rawBook({ Cell: rowsXml(table) })), csv = file('dash.csv', table.map(r => r.join(',')).join('\n')), names = f => p.locator('#datasets li', { hasText: f });
  const form = { type: 'water', catP: 'H2', anP: 'O2', T: '80', feC: '100', feA: '100', jT: '1' }, volts = async () => +(await t.cells('At the chosen currents', 'U (V)'))[0];
  await t.step('workbook and CSV file give each curve its own rows and the same electrolyzer result', async () => {
    await t.tech('ely'); const got = [];
    for (const f of [book, csv]) { await p.setInputFiles('#file-input', f); await p.selectOption('#ds-group', '2'); await p.waitForFunction(() => /3 datasets: A, B, -/.test(document.querySelector('dialog').textContent)); await p.click('#ds-ok:enabled'); await status(p, /Imported 3 datasets/); assert.match(await report(p), /36 rows used, 0 not usable/); await t.tech('ely', 'data'); await names(f === book ? 'Cell (Sample A)' : 'dash (Sample A)').locator('.pick').click(); assert.match(await t.text('#center, main'), /12 rows used by calculations/); }
    for (const n of ['Cell (Sample A)', 'dash (Sample A)']) { await t.tech('ely', 'ely-cell'); await p.click('#tick-none'); await t.tick(); await names(n).locator('input').click(); await t.tick(); if (!got.length) await t.form(form); await t.run(); got.push(await volts()); }
    near(got[0], 1.70995, 1e-3); assert.equal(got[0], got[1]); await t.shot('io-8-dash');
  });
  await t.step('CSV export with numbers followed by a word takes no time', async () => {
    const note = Array.from({ length: 40 }, (_, i) => 20261201 + i).join(' ') + ' operator KB'; await t.tech('cat'); await p.setInputFiles('#file-input', file('note.csv', `E (V),I (A),Note\n0.1,1,x\n0.2,2,x\n0.3,bad,${note}\n`)); await p.selectOption('#ds-kind', 'iv'); await p.click('#ds-ok:enabled'); await status(p, /Imported 1 dataset/);
    await p.click('#export-data'); await p.selectOption('#xd-scope', 'project'); await p.selectOption('#xd-format', 'csv'); const z = readFileSync(await t.save('#xd-ok', 'note.zip')).toString('utf8'); assert.ok(z.includes(note)); assert.equal((z.match(/only rows with Sample \[column (C|3)\] = A/g) || []).length, 2);
  });
  await t.step('a project of the draft that mixed the rows: note, own rows, result out of date until calculated again', async () => {
    const q = await t.open(); await q.setInputFiles('#project-input', path.join(root, 'fixtures/synthetic/project/draft_91a09b7.kpa.json')); await status(q, /Sample A\): uses the 12 rows with Sample = A[\s\S]*may come from other rows of the sheet/);
    await t.tech('ely', 'ely-cell'); assert.match(await t.text('#result-state'), /out of date/i); await t.shot('io-9-draft'); await t.run(); near(+(await t.cells('At the chosen currents', 'U (V)'))[0], 1.70995, 1e-3);
  });
});

await check('io: .mpr comparison', async t => {
  const { p } = t, pair = (k, cycles, change = r => r) => { const rows = eisRows(k, cycles); return [file(`run${k}.mpr`, mprFile({ ids: EIS_IDS, rows })), file(`run${k}.mpt`, mptFile(EIS_HEAD, change(rows.map(r => r.slice(1)))))]; };
  const all = [pair(1, 2), pair(2, 1), pair(3, 1)], state = () => p.innerText('#versions');
  await t.step('a .mpr opens like its .mpt, with the warning in the dialog and on the sample', async () => {
    await p.setInputFiles('#file-input', all[0][0]); await p.waitForSelector('#im-ok:enabled'); assert.match(await t.text('dialog'), /binary \(\.mpr\)[\s\S]*has not been compared with an EC-Lab text export/); await t.shot('io-4-mpr'); await p.click('#im-ok'); await status(p, /Imported/); const n = await p.locator('#datasets li').count(); assert.ok(n > 0); assert.match(await t.text('#panel'), /has not been compared/);
    const dots = () => p.locator('#plot-nyquist [data-series]').first().innerHTML(), a = await dots(); await p.click('#new'); await p.locator('dialog button', { hasText: 'without saving' }).click(); await p.setInputFiles('#file-input', all[0][1]); await p.click('#im-ok:enabled'); await status(p, /Imported/); assert.equal(await p.locator('#datasets li').count(), n); assert.equal((await dots()).replace(/L\d+/g, ''), a.replace(/L\d+/g, '')); assert.doesNotMatch(await t.text('#panel'), /has not been compared/);
  });
  await t.step('pairs by name, what is missing, records without names', async () => {
    await p.goto(new URL('mpr_check.html', p.url()).href); await p.setInputFiles('#mpr', all.map(x => x[0])); await p.setInputFiles('#mpt', all.map(x => x[1])); await p.click('#compare'); await p.waitForSelector('#versions'); assert.match(await state(), /3 pairs are not stated to be real/);
    await p.check('#real'); await p.click('#compare'); await p.waitForFunction(() => /nothing: send/.test(document.querySelector('#versions').textContent)); await t.shot('io-5-mpr');
    const f = await t.save('#save', 'records.json'), s = readFileSync(f, 'utf8'); assert.equal(JSON.parse(s).length, 3); assert.ok(!/run1/.test(s));
    const [a, b] = pair(4, 1, r => { r[2][1] += 0.01; return r; }); await p.setInputFiles('#mpr', a); await p.setInputFiles('#mpt', b); await p.click('#compare'); await p.waitForFunction(() => /does not agree/.test(document.querySelector('#versions').textContent)); assert.match(await t.text('#report'), /DO NOT AGREE[\s\S]*record 3/);
  });
  await t.step('a comparison alone does not take the warning away', async () => { await p.goto(t.url); await p.setInputFiles('#file-input', all[0][0]); await p.waitForSelector('#im-ok:enabled'); assert.match(await t.text('dialog'), /has not been compared/); });
});
