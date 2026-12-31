// "Oven program or log": which spectra were measured while the oven went through its steps, when, and how warm it was then.
// Everything that will be written is shown before: the temperature of each spectrum, and the program as a curve.
import { h, fill, afterPointer, keepFocus } from '../dom.mjs';
import { spectrumTimes, timeAxis, programOf, logOf, temperaturesAt } from '../program.mjs';
import { figure } from '../figure.mjs';
import { svgNode } from '../fit_view.mjs';
import { show } from '../scale.mjs';

/* what was typed last time in this window, for the next series */
let last = null;
const first = { mode: 'oven', way: 'steps', list: '', T0: '', T1: '', step: '', back: false, hold: '', rate: '', cool: 'rate', rateDown: '', zero: 'first', start: '', delay: '0', offset: '0' };
const minutes = s => (s === null ? '' : String(+(s / 60).toFixed(2)));

/* open(file) -> {name, text, sheet} or null. -> {group, from: 'program' | 'log', spectra: [{id, C or null, at (s) or null}]} or null */
export function programDialog(project, { group, open }) {
  const f = last?.project === project ? last.form : { ...first }, list = project.spectra, axis = timeAxis(spectrumTimes(project)), typed = new Map(), at = new Map();
  const inGroup = list.filter(x => x.group && x.group === group), on = new Set((inGroup.length ? inGroup : list).map(x => x.id));
  let name = group || 'Membrane', log = last?.project === project ? last.log : null, trouble = '', result = null, ask = null;
  const value = x => { const x2 = x.fitSigma || x.result; return x2?.sigma > 0 ? 1 / x2.sigma : null; };
  const calc = () => {
    at.clear(); for (const x of list) { const t = typed.get(x.id), own = axis.at.get(x.id); at.set(x.id, t === undefined ? own : t.trim() === '' || !Number.isFinite(+t) ? null : +t * 60); }
    if (f.mode === 'log') { if (!log) return ask ? { error: '', wait: true } : { error: 'Choose the file of the temperature log.' }; const n = +f.offset; if (!Number.isFinite(n) || String(f.offset).trim() === '') return { error: 'Type at how many minutes of the log the first spectrum was measured.' }; return { log: log.log, C: temperaturesAt(log.log, at, { zero: axis.zero, offset: n * 60 }), offset: n * 60 }; }
    const need = f.way === 'list' ? !f.list.trim() : [f.T0, f.T1].some(v => !String(v).trim()); if (need) return { error: '', wait: true };
    const series = list.filter(x => on.has(x.id) && at.get(x.id) !== null && value(x) !== null).map(x => ({ t: at.get(x.id), v: value(x) }));
    if (f.cool === 'natural' && series.length < 4) return { error: 'Natural cooling is read from the conductivity of the spectra. Calculate their conductivities first.' };
    const r = programOf(f, { series, zero: axis.zero }); if (r.error) return r;
    return { program: r.program, log: r.program.log, C: temperaturesAt(r.program.log, at, { zero: axis.zero, offset: 0 }), offset: r.program.log.abs !== null && axis.zero !== null ? (axis.zero - r.program.log.abs) / 1000 : 0 };
  };
  return new Promise(resolve => {
    const body = h('div'), dlg = h('dialog', { class: 'program', id: 'program', 'aria-label': 'Temperatures from an oven program or a log' }, body);
    const close = v => { last = { project, form: f, log }; dlg.remove(); resolve(v); };
    dlg.addEventListener('cancel', e => { e.preventDefault(); close(null); });
    const redraw = () => { if (dlg.isConnected) keepFocus(draw); }, set = (k, v) => { f[k] = v; afterPointer(redraw); };
    const input = (k, label, unit = '', ph = '', extra = {}) => h('label', { class: 'field' }, h('span', {}, label), h('input', { id: `pr-${k}`, value: f[k], placeholder: ph, onchange: e => set(k, e.target.value.trim()), ...extra }), h('span', { class: 'unit' }, unit));
    const pick = (k, label, options) => h('label', { class: 'field wide' }, h('span', {}, label), h('select', { id: `pr-${k}`, value: f[k], onchange: e => set(k, e.target.value) }, options.map(([v, t]) => h('option', { value: v }, t))));
    /* a column without a time unit is used only after the user says what it is */
    const take = (name, t, unit = null, order = null) => { const r = logOf(t.text, t.sheet, unit, order); if (r.ask) { ask = { name, t, column: r.ask, date: r.date }; log = null; } else if (r.error) { trouble = `${name}: ${r.error}`; ask = null; } else { log = { name, log: r.log }; ask = null; } };
    const file = h('input', { type: 'file', id: 'pr-file', hidden: true, accept: '.csv,.txt,.tsv,.dat,.xlsx,.xlsm', onchange: async e => { const q = e.target.files[0]; e.target.value = ''; if (!q) return; trouble = ''; try { const t = await open(q); if (t) { ask = null; take(q.name, t); } } catch (err) { trouble = err.message; } redraw(); } });
    const oven = () => [pick('way', 'Steps', [['steps', 'from, to, every … °C'], ['list', 'a list of temperatures']]),
      f.way === 'list' ? h('label', { class: 'field long' }, h('span', {}, 'Temperatures'), h('input', { id: 'pr-list', value: f.list, placeholder: '30; 40; 50; 60', onchange: e => set('list', e.target.value.trim()) }), h('span', { class: 'unit' }, '°C')) : [input('T0', 'From', '°C'), input('T1', 'To', '°C'), input('step', 'Every', '°C'), h('label', { class: 'tick' }, h('input', { type: 'checkbox', id: 'pr-back', checked: f.back, onchange: e => set('back', e.target.checked) }), 'and back down the same steps')],
      input('hold', 'Hold at each step', 'min', '', { title: 'One time for all steps, or one for each: 60; 30; 30' }), input('rate', 'Heating rate', '°C/min'), pick('cool', 'Cooling', [['rate', 'at a set rate'], ['natural', 'by itself (read from the spectra)']]), f.cool === 'rate' && input('rateDown', 'Cooling rate', '°C/min', 'as heating'),
      pick('zero', 'Program started', [['first', 'with the first spectrum'], ['clock', 'at a clock time']]), f.zero === 'clock' ? h('label', { class: 'field wide' }, h('span', {}, 'Date and time'), h('input', { type: 'datetime-local', id: 'pr-start', value: f.start, onchange: e => set('start', e.target.value) })) : input('delay', 'Delay after it', 'min')];
    const logForm = () => { const clock = log && log.log.abs !== null && axis.zero !== null;
      return [h('p', { class: 'actions' }, h('button', { type: 'button', id: 'pr-choose', onclick: () => file.click() }, log || ask ? 'Choose another file…' : 'Choose the log…')),
        ask?.date && h('div', { class: 'msg warn', id: 'pr-ask' }, h('p', {}, `${ask.name}: the date ${ask.date} in "${ask.column}" can be read in two ways.`), h('label', { class: 'field wide' }, h('span', {}, 'The file writes'), h('select', { id: 'pr-order', value: '', onchange: e => { const { name, t } = ask; trouble = ''; take(name, t, null, e.target.value); afterPointer(redraw); } }, [['', 'choose…'], ['dmy', 'the day first'], ['mdy', 'the month first']].map(([v, q]) => h('option', { value: v }, q))))),
        ask && !ask.date && h('div', { class: 'msg warn', id: 'pr-ask' }, h('p', {}, `${ask.name}: the file does not say that "${ask.column}" is a time, or in which unit. If it is a time, choose the unit. If it only counts the rows, choose another file.`), h('label', { class: 'field wide' }, h('span', {}, `"${ask.column}" is a time in`), h('select', { id: 'pr-unit', value: '', onchange: e => { const { name, t } = ask; trouble = ''; take(name, t, +e.target.value); afterPointer(redraw); } }, [['', 'choose…'], ['1', 'seconds'], ['60', 'minutes'], ['3600', 'hours']].map(([v, q]) => h('option', { value: v }, q))))), log && h('p', { class: 'meta', id: 'pr-log' }, `${log.name}: ${log.log.t.length} rows, "${log.log.names.t}"${log.log.stated ? ` (in ${{ 1: 'seconds', 60: 'minutes', 3600: 'hours' }[log.log.stated]}, as you stated)` : ''} and "${log.log.names.T}".`), !log && !ask && h('p', { class: 'help' }, 'A table with one column for time with its unit, such as time/s (or date and time) and one for temperature: CSV, text or Excel.'),
        log && (clock ? h('p', { class: 'help' }, 'Both have clock times, so they are matched by the clock. Both clocks must have been right.') : input('offset', 'First spectrum at', 'min', '', { title: 'Minutes on the time column of the log' }))]; };
    function draw() {
      result = calc(); const C = result.C || new Map(), chosen = list.filter(x => on.has(x.id)), known = chosen.filter(x => Number.isFinite(C.get(x.id))), noTime = chosen.filter(x => at.get(x.id) === null), P = result.program, top = body.querySelector('.program-list')?.scrollTop || 0;
      const say = trouble || result.error;
      fill(body, h('h2', {}, 'Temperatures from an oven program or a log'), h('p', { class: 'help' }, 'For spectra measured one after another while the oven went through its steps. The app then finds the stable points at each temperature.'),
        h('div', { class: 'program-cols' }, h('div', {}, h('div', { class: 'segmented', role: 'group', 'aria-label': 'Source of the temperatures' }, [['oven', 'Oven program'], ['log', 'Temperature log']].map(([k, t]) => h('button', { type: 'button', id: `pr-mode-${k}`, 'aria-pressed': String(f.mode === k), onclick: () => { f.mode = k; trouble = ''; redraw(); } }, t))), f.mode === 'oven' ? oven() : logForm(), file),
          h('div', {}, curve(result, chosen, at, C), say ? h('p', { class: 'msg error', id: 'pr-error' }, say) : P && h('p', { class: 'meta', id: 'pr-says' }, `${P.sp.length} steps: ${steps(P.sp)} °C. The program ends after ${show(+((P.t1 - P.t0) / 60).toPrecision(4))} min.`),
            P?.cut && h('p', { class: 'msg warn' }, `The spectra do not show when ${P.cut.T} °C was reached. Spectra after that get no temperature.`),
            noTime.length > 0 && h('p', { class: 'msg warn', id: 'pr-notime' }, `The files do not say when ${noTime.length === 1 ? noTime[0].name : `${noTime.length} spectra`} ${noTime.length === 1 ? 'was' : 'were'} measured. Type the minutes after the first spectrum.`),
            h('div', { class: 'table-wrap program-list' }, h('table', { id: 'pr-table' }, h('thead', {}, h('tr', {}, h('th', {}, h('input', { type: 'checkbox', id: 'pr-all', 'aria-label': 'Use all spectra', checked: chosen.length === list.length, onchange: e => { on.clear(); if (e.target.checked) list.forEach(x => on.add(x.id)); redraw(); } })), ['Spectrum', 'Measured at (min)', 'Temperature (°C)'].map(t => h('th', {}, t)))),
              h('tbody', {}, list.map(x => h('tr', { class: on.has(x.id) ? '' : 'dim' }, h('td', {}, h('input', { type: 'checkbox', id: `pr-on-${x.id}`, checked: on.has(x.id), 'aria-label': `Use ${x.name}`, onchange: e => { if (e.target.checked) on.add(x.id); else on.delete(x.id); afterPointer(redraw); } })), h('td', { class: 'left' }, x.name),
                h('td', {}, h('input', { class: 'num', id: `pr-at-${x.id}`, value: typed.get(x.id) ?? minutes(axis.at.get(x.id)), 'aria-label': `Minutes of ${x.name}`, onchange: e => { typed.set(x.id, e.target.value.trim().replace(',', '.')); afterPointer(redraw); } })), h('td', {}, C.get(x.id) === undefined ? '' : C.get(x.id) === null ? 'not known' : show(+C.get(x.id).toFixed(2)))))))))),
        h('div', { class: 'buttons' }, h('label', {}, 'Name of the series ', h('input', { id: 'pr-group', value: name, onchange: e => { name = e.target.value.trim(); afterPointer(redraw); } })), h('span', { class: 'gap' }), h('button', { type: 'button', id: 'pr-cancel', onclick: () => close(null) }, 'Cancel'),
          h('button', { type: 'button', id: 'pr-ok', class: 'primary', disabled: !known.length || !name || !!say, onclick: () => close({ group: name, from: f.mode === 'log' ? 'log' : 'program', spectra: chosen.map(x => ({ id: x.id, C: C.get(x.id) ?? null, at: at.get(x.id) })) }) }, `Give ${known.length} spectr${known.length === 1 ? 'um' : 'a'} ${known.length === 1 ? 'its' : 'their'} temperature${known.length === 1 ? '' : 's'}`)));
      const box = body.querySelector('.program-list'); if (box) box.scrollTop = top;
    }
    draw(); document.body.append(dlg); dlg.showModal();
  });
}
const steps = sp => (sp.length <= 12 ? sp.join(', ') : `${sp.slice(0, 6).join(', ')} … ${sp.slice(-3).join(', ')}`);
/* the temperature over time with the spectra on it */
function curve({ log, program, offset = 0 }, chosen, at, C) {
  if (!log) return h('p', { class: 'empty small program-empty' }, 'The temperature over time appears here.');
  const T = chosen.map(x => at.get(x.id)).filter(v => v !== null), end = Math.max(...T, program ? program.t1 - offset : -Infinity), start = Math.min(0, ...T), pts = log.t.map((t, i) => [t - offset, log.T[i]]).filter(([t]) => t >= start - 1 && t <= end + 1);
  const thin = Math.max(1, Math.ceil(pts.length / 1500)), line = (program ? [[start, log.T[0]], ...pts] : pts.filter((_, i) => i % thin === 0)).filter(q => Number.isFinite(q[1]));
  const marks = chosen.filter(x => Number.isFinite(C.get(x.id))).map(x => ({ x: at.get(x.id) / 60, y: C.get(x.id) }));
  if (!line.length && !marks.length) return h('p', { class: 'msg warn' }, 'The log and the spectra do not overlap in time.');
  return h('div', { class: 'figure', id: 'pr-curve' }, svgNode(figure({ id: 'program', panels: [{ x: { label: 'Time after the first spectrum (min)', scale: 'linear' }, y: { label: 'Temperature (°C)', scale: 'linear' }, series: [{ id: 'l', name: program ? 'oven program' : 'log', slot: 0, markers: false, line: true, points: line.map(([t, v]) => ({ x: t / 60, y: v })) }, { id: 's', name: 'spectra', slot: 1, line: false, points: marks }] }] }, { widthMm: 150, heightMm: 58, font: 'system-ui, sans-serif', grid: true }).svg));
}
