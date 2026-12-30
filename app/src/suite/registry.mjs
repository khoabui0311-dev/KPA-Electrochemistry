// The techniques next to EIS and their workflows. `kinds`: the datasets a technique can use.
import { CV, demoCv } from './cv.mjs';
import { GCDW, RFBW, demoGcd, demoRfb } from './gcd.mjs';
import { CAT, ELY, demoCat, demoEly } from './catalysis.mjs';
import { FILM, demoFilm } from './film.mjs';
import { PIEZO, demoPiezo } from './piezo.mjs';
import { HISTORY } from './piezo_history.mjs';
import { SYNC } from './piezo_sync.mjs';
import { SIM, demoSim, demoSimForm } from './simulation.mjs';
import { LAB, demoLabForm } from './simulation_lab.mjs';
import { VIRTUAL } from './simulation_virtual.mjs';

export const TECHS = [
  { id: 'cv', name: 'CV', kinds: ['cv'], workflows: CV, demo: demoCv, demoForms: { 'cv-cycles': { def: 'base' }, 'cv-kinetics': { def: 'base', system: 'solution', A: '1', C: '1' }, 'cv-storage': { setup: '3E', per: 'none' } } },
  { id: 'gcd', name: 'Charge–discharge', kinds: ['gcd', 'timeE'], workflows: GCDW, demo: demoGcd, demoForms: { 'gcd-rate': { type: 'cap', setup: '2E', per: 'mass', mass: '10' }, 'gcd-cycling': { type: 'cap', setup: '2E', per: 'mass', mass: '10' } } },
  { id: 'cat', name: 'Electrocatalysis', kinds: ['iv', 'cv', 'timeE', 'timeI'], workflows: CAT, demo: demoCat, demoForms: { 'cat-lsv': { rxn: 'HER', prod: 'H2', ir: 'take', lo: '1', hi: '10', eta: '50' }, 'cat-cdl': { Em: '0.15', cs: '40' }, 'cat-fe': { rows: [{ prod: 'CO', n: '2', amt: '45', q: '10' }, { prod: 'H₂', n: '2', amt: '5', q: '10' }] } } },
  { id: 'ely', name: 'Electrolyzer', kinds: ['iv', 'timeE'], workflows: ELY, demo: demoEly, demoForms: { 'ely-cell': { type: 'water', catP: 'H2', anP: 'O2', T: '80', feC: '100', feA: '100', jT: '1 2' } } },
  { id: 'rfb', name: 'Flow battery', kinds: ['gcd', 'iv', 'ocv', 'timeE'], workflows: RFBW, demo: demoRfb, demoForms: { 'rfb-cycling': { area: '5', n: '1', conc: '0.5', volCls: '10', volOther: '10', flow: '20' }, 'rfb-pseudo': { n: '1', conc: '0.5', volCls: '10' }, 'rfb-self': { area: '5', n: '1', conc: '0.5', volCls: '10', soc0: '95' } } },
  { id: 'film', name: 'Film conductivity', kinds: ['film'], workflows: FILM, demo: demoFilm, demoForms: {} },
  { id: 'piezo', name: 'Piezoionic', kinds: ['piezo', 'load', 'disp', 'iv', 'cv'], workflows: [...PIEZO, ...HISTORY, ...SYNC], demo: demoPiezo, demoForms: { pz: { model: 'rd', wmodel: 'rd', rmodel: 'M2' }, 'pz-bv': { cfg: 'three', Ae: '1', n: '1' }, 'pz-cv': { cfg: 'three', A: '1', n: '1', c: '1', Ru: '0' } } },
  { id: 'sim', name: 'Piezoionic simulation', play: true, kinds: ['disp', 'piezo', 'timeE', 'load'], workflows: [...VIRTUAL, ...SIM, ...LAB], demo: demoSim, demoForms: { sim: { ...demoSimForm, ...demoLabForm } } },
];
const all = TECHS.flatMap(t => t.workflows.map(w => Object.assign(w, { tech: t.id })));
export const workflow = id => all.find(w => w.id === id) || null;
export const tech = id => TECHS.find(t => t.id === id) || null;
export const workflows = all;
