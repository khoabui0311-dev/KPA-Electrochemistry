// The page mpr_check.html: compare .mpr files with their .mpt exports, and say what is missing before import can be switched on.
import { decodeBytes } from './importer.mjs';
import { checkPair } from './mpr.mjs';
import { pairUp, qualify } from './io/mpr_pairs.mjs';
import { h, fill } from './dom.mjs';
import { APP_VERSION } from './version.mjs';

const $ = id => document.getElementById(id), read = f => f.arrayBuffer().then(b => new Uint8Array(b));
let records = [];
const show = () => {
  const { list, bad } = qualify(records);
  fill($('state'), !records.length ? null : h('table', { id: 'versions' }, h('thead', {}, h('tr', {}, ['Data version', 'Kind', 'Agreeing pairs', 'Still missing'].map(t => h('th', {}, t)))),
    h('tbody', {}, list.map(q => h('tr', {}, h('td', {}, q.data ?? 'unknown'), h('td', { class: 'left' }, { eis: 'impedance', table: 'time, potential, current' }[q.kind] || 'not read'), h('td', {}, q.pairs), h('td', { class: 'left wrap' }, q.missing.join('; ') || 'nothing: send the records for the independent check'))))),
    bad > 0 && h('p', { class: 'msg warn' }, `${bad} file${bad > 1 ? 's are' : ' is'} not a comparison record.`));
  $('save').disabled = !records.length;
};
$('compare').addEventListener('click', async () => {
  const files = [...$('mpr').files, ...$('mpt').files], { pairs, alone } = pairUp(files), out = [];
  if (!pairs.length) { $('report').textContent = files.length ? 'No pair: the two files of a pair need the same name before .mpr and .mpt.' : 'Choose both files.'; return; }
  for (const [i, [a, b]] of pairs.entries()) {
    if (pairs.length > 1) out.push(`===== Pair ${i + 1} =====`);
    try {
      const x = await read(a), y = await read(b), r = await checkPair(x, y, decodeBytes(b.name, y), APP_VERSION, { real: $('real').checked });
      out.push(r.text); records = [...records.filter(q => q.sha256?.mpr !== r.record.sha256.mpr), r.record];
    } catch (e) { out.push(`Not compared: ${e.message}`); }
  }
  if (alone.length) out.push(`${alone.length} file${alone.length > 1 ? 's have' : ' has'} no partner of the same name and ${alone.length > 1 ? 'were' : 'was'} not compared.`);
  $('report').textContent = out.join('\n\n'); show();
});
$('load').addEventListener('change', async e => {
  for (const f of [...e.target.files]) { let d; try { d = JSON.parse(await f.text()); } catch { d = null; } for (const r of Array.isArray(d) ? d : [d]) records = [...records.filter(q => !q?.sha256 || q.sha256.mpr !== r?.sha256?.mpr), r]; }
  e.target.value = ''; show();
});
$('save').addEventListener('click', () => {
  const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(records, null, 1)], { type: 'application/json' })), download: `mpr_records_${new Date().toISOString().slice(0, 10)}.json` });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
});
