// How the screens of the simulation are ordered: Input, Run / compare, Validation. Only the order: every field, table and
// warning of a calculation is shown, and one that is not named here is shown under "Run / compare".
export const PARTS = ['Input', 'Run / compare', 'Validation'];
const TABS = { sim: { data: 0, 'sim-mech': 0, 'sim-conv': 2 } };
export const grouped = tech => Object.hasOwn(TABS, tech);
export const partOfTab = (tech, id) => TABS[tech][id] ?? 1;

const INPUT_HEADS = ['Cell', 'Load', 'Gel and liquid', 'Ions', 'Electrodes', 'Mesh'], CHECKS = ['check'];
/* fields as shown -> {intro, input: [{label, fields}], run: [...], validation: [...]}; loadless: fields before the first heading */
export function partsOfForm(wf, fields) {
  const out = { intro: [], input: [], run: [], validation: [] }; let to = out.run;
  for (const f of fields) {
    if (f.type === 'head') { const inp = INPUT_HEADS.includes(f.label); if (inp) { const g = { label: f.label, fields: [] }; out.input.push(g); to = g.fields; continue; } to = wf.id === 'sim-conv' ? out.validation : out.run; to.push(f); continue; }
    if (f.type === 'presets' || (f.type === 'note' && /example gel/.test(f.label))) { out.intro.push(f); to = wf.id === 'sim-conv' ? out.validation : out.run; continue; }
    (CHECKS.includes(f.k) ? out.validation : to).push(f);
  }
  return out;
}
const INPUT_TABLES = ['Inputs of the model'], CHECK_TABLES = ['Solver', 'Characteristic times and lengths', 'Balances of the simulation', 'Mesh and steps', 'Left-out push of the electric field on the liquid'];
export const partOfTable = title => (INPUT_TABLES.includes(title) ? 0 : CHECK_TABLES.includes(title) ? 2 : 1);
