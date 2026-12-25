export const APP_VERSION = '2.0.0-beta.6';
export const LIBRARY_COMMIT = '499e6c1ce234b2659279b90aa057faf85705392a';   // must equal library.lock.json (tested)
/* files of another Library commit, with the git hash of the copy; must equal library.lock.json (tested) */
export const LIBRARY_PINS = {
  'toolbox/kpa_instrument_io.mjs': { commit: '5c2202c97585c692e278f28805c5a2a6e95d964f', blob: 'cafd7fd74f95276739a320887be5f4046186c3c8' },
  'toolbox/kpa_membrane.mjs': { commit: '287bad366790eac2f6f2d2be802410d0ddb086f3', blob: 'b9c0d569c2c74ad6932478e9638d7fd4deb277f4' },
  'toolbox/kpa_cv.mjs': { commit: '287bad366790eac2f6f2d2be802410d0ddb086f3', blob: '3b5b0f983f9913ff30112b64715e00cb4c78a71b' },
  'toolbox/kpa_gcd.mjs': { commit: '287bad366790eac2f6f2d2be802410d0ddb086f3', blob: 'e34f626aae30efef4e34884a3b43489c7d3c01e4' },
  'toolbox/kpa_piezo.mjs': { commit: '287bad366790eac2f6f2d2be802410d0ddb086f3', blob: '56b68f54f1443f03f1871ba4696e2ea0313daf69' },
  'toolbox/kpa_piezo_eis.mjs': { commit: '7fd9610b4a87e74d60072bab5bd8ae77c14e94a3', blob: '7a512e1cc92244698bcd1b4aacf699e3c7d090e4' },
  'toolbox/kpa_pzsim_analysis.mjs': { commit: '6b7188a4bdc7107299156e25a2b9d6ea0acf854d', blob: '033c25aee13c9ffafc8574414a1815b07f4e943f' },
};
/* the simulation calls kpa_pzsim.mjs too; that file is the same in this commit and in LIBRARY_COMMIT */
export const SIM_LIBRARY_COMMIT = LIBRARY_PINS['toolbox/kpa_pzsim_analysis.mjs'].commit;
/* the calculations of these four files name their own commit, so that results of the other, unchanged tools stay current */
const of = f => LIBRARY_PINS[`toolbox/${f}.mjs`].commit;
export const MEMBRANE_COMMIT = of('kpa_membrane'), CV_COMMIT = of('kpa_cv'), GCD_COMMIT = of('kpa_gcd'), PIEZO_COMMIT = of('kpa_piezo'), IO_COMMIT = of('kpa_instrument_io');
