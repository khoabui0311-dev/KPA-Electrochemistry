import test from 'node:test';
import assert from 'node:assert/strict';
import { suggest, suggestColumns, review } from '../src/importer.mjs';
import { newProject, addImport } from '../src/project.mjs';
import { calculate } from '../src/analysis.mjs';
import { resultRows, resultsCsv } from '../src/results.mjs';
import { freqs, blocking, csv } from './synthetic.mjs';

test('CSV: exact numbers, units, stale mark, safe text', async () => {
  const p = newProject(), text = csv(freqs(1e5, 1, 8), blocking(25, 1e-3));
  const [x] = await addImport(p, { name: 'a;b.csv', bytes: new TextEncoder().encode(text), source: 'file', settings: suggest(text) });
  assert.equal(resultRows(p).length, 1, 'only samples with results');
  Object.assign(x.analysis, { method: 'hf' }); Object.assign(x.analysis.geometry, { kind: 'through', thick: '50', area: '2', dArea: '3' });
  x.result = calculate(p, x).result; x.name = '=1+1';
  const [head, row] = resultRows(p), get = n => row[head.indexOf(n)];
  assert.equal(get('Sample'), "'=1+1"); assert.equal(get('Status'), 'current'); assert.equal(get('Kind of value'), 'graphical estimate');
  assert.equal(get('Conductivity (S/cm)'), x.result.sigma); assert.equal(get('Conductivity (S/m)'), x.result.sigma * 100); assert.equal(get('File SHA-256'), p.files[0].sha256);
  x.analysis.fmin = '10';
  const lines = resultsCsv(p, ';').split('\r\n');
  assert.equal(lines[0].charCodeAt(0), 0xfeff);
  assert.match(lines[1], /OUT OF DATE;25(,0*\d*)?;/); assert.match(lines[1], /^'=1\+1;"a;b\.csv";/);
});
