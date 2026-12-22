// The techniques next to EIS and their workflows. `kinds`: the datasets a technique can use.
import { CV, demoCv } from './cv.mjs';

export const TECHS = [
  { id: 'cv', name: 'CV', kinds: ['cv'], workflows: CV, demo: demoCv, demoForms: { 'cv-kinetics': { system: 'solution', A: '1', C: '1' }, 'cv-storage': { setup: '3E', per: 'none' } } },
];
const all = TECHS.flatMap(t => t.workflows.map(w => Object.assign(w, { tech: t.id })));
export const workflow = id => all.find(w => w.id === id) || null;
export const tech = id => TECHS.find(t => t.id === id) || null;
export const workflows = all;
