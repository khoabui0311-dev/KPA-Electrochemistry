// Text files as other instruments write them (made-up numbers): what is found alone, and what the user must choose.
import test from 'node:test';
import assert from 'node:assert/strict';
import { suggest, review } from '../src/importer.mjs';
import { suggestMapping, readColumns } from '../src/suite/columns.mjs';

const EIS = {
  Gamry: 'EXPLAIN\nTAG\tEISPOT\nZCURVE\tTABLE\n\tPt\tTime\tFreq\tZreal\tZimag\tZsig\tZmod\tZphz\n\t#\ts\tHz\tohm\tohm\tV\tohm\t°\n\t0\t1\t100000\t10\t-1\t1\t10\t-5\n\t1\t2\t10000\t11\t-2\t1\t10\t-5\n',
  CHI: 'A.C. Impedance\nInit E (V) = 0\n\nFreq/Hz, Z\'/ohm, Z"/ohm, Z/ohm, Phase/deg\n\n1e5, 10, -1, 10, -5\n1e4, 11, -2, 11, -6\n',
};
const OTHER = {
  Gamry: ['cv', 'EXPLAIN\nTAG\tCV\nCURVE1\tTABLE\t2\n\tPt\tT\tVf\tIm\tVu\n\t#\ts\tV vs. Ref.\tA\tV\n\t0\t0.1\t0.0\t1e-3\t0\n\t1\t0.2\t0.1\t2e-3\t0\n', []],
  CHI: ['cv', 'Dec. 17, 2026   10:00:00\nCyclic Voltammetry\nScan Rate (V/s) = 0.1\n\nPotential/V, Current/A\n\n0.000, 1.0e-3\n0.100, 2.0e-3\n', []],
  Arbin: ['gcd', 'Data_Point,Test_Time(s),Step_Time(s),Cycle_Index,Current(A),Voltage(V)\n1,0,0,1,0.001,0.1\n2,1,1,1,0.002,0.2\n', []],
  Nova: ['cv', 'Potential applied (V)\tTime (s)\tWE(1).Current (A)\tWE(1).Potential (V)\tScan\n0\t0\t1e-3\t0.001\t1\n0.1\t1\t2e-3\t0.101\t1\n', [/Choose the potential column/]],
  Neware: ['gcd', 'Record ID,Time(h:min:s),Voltage(V),Current(mA),Cycle ID\n1,00:00:00,0.1,1,1\n2,00:00:10,0.2,2,1\n', [/Choose the unit of "Time/]],
};
test('impedance text files of Gamry and CHI', () => { for (const [k, x] of Object.entries(EIS)) { const r = review(x, suggest(x)); assert.ok(r.ready, k); assert.equal(r.nOk, 2, k); assert.equal(r.nBad, 0, k); } });
test('other techniques: columns found, or a question instead of a guess', () => {
  for (const [k, [kind, x, asks]] of Object.entries(OTHER)) {
    const r = readColumns(x, suggestMapping(x, kind)); assert.equal(r.problems.length, asks.length, k); asks.forEach((re, i) => assert.match(r.problems[i].text, re, k));
    if (!asks.length) { assert.ok(r.ready, k); assert.equal(r.n.bad, 0, k); assert.equal([...r.cols.I][1] > [...r.cols.I][0], true, k); }
  }
});
