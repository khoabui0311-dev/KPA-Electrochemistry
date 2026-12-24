export const APP_VERSION = '1.2.0-beta.1+trial.1';
export const LIBRARY_COMMIT = '499e6c1ce234b2659279b90aa057faf85705392a';   // must equal library.lock.json (tested)
/* files of another Library commit, with the git hash of the copy; must equal library.lock.json (tested) */
export const LIBRARY_PINS = {
  'toolbox/kpa_piezo_eis.mjs': { commit: '7fd9610b4a87e74d60072bab5bd8ae77c14e94a3', blob: '7a512e1cc92244698bcd1b4aacf699e3c7d090e4' },
  'toolbox/kpa_pzsim_analysis.mjs': { commit: '6b7188a4bdc7107299156e25a2b9d6ea0acf854d', blob: '033c25aee13c9ffafc8574414a1815b07f4e943f' },
};
/* the simulation calls kpa_pzsim.mjs too; that file is the same in this commit and in LIBRARY_COMMIT */
export const SIM_LIBRARY_COMMIT = LIBRARY_PINS['toolbox/kpa_pzsim_analysis.mjs'].commit;
