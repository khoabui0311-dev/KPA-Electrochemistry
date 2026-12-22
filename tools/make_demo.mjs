// Writes the synthetic demo files in app/demo/ from closed-form impedances (no app or Library code is used).
//   node tools/make_demo.mjs
import { writeFileSync } from 'node:fs';
const out = (n, t) => writeFileSync(new URL(`../app/demo/${n}`, import.meta.url), t);
const freqs = (hi, lo, perDecade) => Array.from({ length: Math.round(Math.log10(hi / lo) * perDecade) + 1 }, (_, k) => hi / 10 ** (k / perDecade));
// membrane between blocking electrodes: Z = R - j/(wC)
const blocking = (R, C) => f => [R, -1 / (2 * Math.PI * f * C)];
// Z = Rs + Rb/(1 + jwRbCb) - j/(wCd): bulk arc followed by the electrode line
const arc = (Rs, Rb, Cb, Cd) => f => { const w = 2 * Math.PI * f, x = w * Rb * Cb; return [Rs + Rb / (1 + x * x), -Rb * x / (1 + x * x) - 1 / (w * Cd)]; };
const e = v => v.toExponential(9).replace(/e([+-])(\d+)$/, (_, s, d) => `E${s}${d.padStart(3, '0')}`);

// A: EC-Lab layout, two cycles, R = 25 ohm then 20 ohm
const head = ['EC-Lab ASCII FILE', 'Nb header lines : 9', '', 'Potentio Electrochemical Impedance Spectroscopy', '', 'SYNTHETIC DEMO DATA - calculated, not measured', 'Z = R - j/(wC); cycle 1: R = 25 ohm, cycle 2: R = 20 ohm, C = 1e-3 F', ''];
const rowsA = [25, 20].flatMap((R, c) => freqs(1e5, 1, 8).map(f => { const [re, im] = blocking(R, 1e-3)(f); return [e(f), e(re), e(-im), e(Math.hypot(re, im)), e(Math.atan2(im, re) * 180 / Math.PI), e(c + 1)].join('\t'); }));
out('demo_A_blocking_2cycles.mpt', [...head, 'freq/Hz\tRe(Z)/Ohm\t-Im(Z)/Ohm\t|Z|/Ohm\tPhase(Z)/deg\tcycle number\t', ...rowsA].join('\r\n') + '\r\n');
// B: CSV with decimal commas; Rs = 5 ohm, Rb = 100 ohm, Cb = 1e-8 F, Cd = 1e-4 F
const rowsB = freqs(1e7, 10, 10).map(f => { const [re, im] = arc(5, 100, 1e-8, 1e-4)(f); return [f, re, -im].map(v => v.toPrecision(10).replace('.', ',')).join(';'); });
out('demo_B_arc.csv', ['Frequency (Hz);Re(Z) (ohm);-Im(Z) (ohm)', ...rowsB].join('\r\n') + '\r\n');
