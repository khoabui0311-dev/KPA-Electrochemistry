export const APP_VERSION = '2.1.1';
export const LIBRARY_COMMIT = '499e6c1ce234b2659279b90aa057faf85705392a';   // must equal library.lock.json (tested)
/* files of another Library commit, with the git hash of the copy; must equal library.lock.json (tested) */
export const LIBRARY_PINS = {
  'toolbox/kpa_instrument_io.mjs': { commit: '5c2202c97585c692e278f28805c5a2a6e95d964f', blob: 'cafd7fd74f95276739a320887be5f4046186c3c8' },
  'toolbox/kpa_membrane.mjs': { commit: '287bad366790eac2f6f2d2be802410d0ddb086f3', blob: 'b9c0d569c2c74ad6932478e9638d7fd4deb277f4' },
  'toolbox/kpa_cv.mjs': { commit: '287bad366790eac2f6f2d2be802410d0ddb086f3', blob: '3b5b0f983f9913ff30112b64715e00cb4c78a71b' },
  'toolbox/kpa_gcd.mjs': { commit: '287bad366790eac2f6f2d2be802410d0ddb086f3', blob: 'e34f626aae30efef4e34884a3b43489c7d3c01e4' },
};
/* the calculations of these four files name their own commit, so that results of the other, unchanged tools stay current */
const of = f => LIBRARY_PINS[`toolbox/${f}.mjs`].commit;
export const MEMBRANE_COMMIT = of('kpa_membrane'), CV_COMMIT = of('kpa_cv'), GCD_COMMIT = of('kpa_gcd'), IO_COMMIT = of('kpa_instrument_io');
