// Closed-form impedances for known-answer tests (written out here, not taken from the tools under test).
export const freqs = (hi, lo, n) => Array.from({ length: Math.round(Math.log10(hi / lo) * n) + 1 }, (_, k) => hi / 10 ** (k / n));
export const blocking = (R, C, L = 0) => f => [R, 2 * Math.PI * f * L - 1 / (2 * Math.PI * f * C)];
export const arc = (Rs, Rb, Cb, Cd = Infinity) => f => { const w = 2 * Math.PI * f, x = w * Rb * Cb; return [Rs + Rb / (1 + x * x), -Rb * x / (1 + x * x) - 1 / (w * Cd)]; };
export const csv = (f, z) => 'f/Hz,Re/Ohm,Im/Ohm\n' + f.map(v => [v, ...z(v)].join(',')).join('\n') + '\n';
