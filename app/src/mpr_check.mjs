// The page mpr_check.html: compare one .mpr file with its .mpt export.
import { decodeBytes } from './importer.mjs';
import { pairReport } from './mpr.mjs';
import { APP_VERSION } from './version.mjs';

const $ = id => document.getElementById(id), bytes = async id => { const f = $(id).files[0]; return f ? { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) } : null; };
$('compare').addEventListener('click', async () => {
  const a = await bytes('mpr'), b = await bytes('mpt');
  if (!a || !b) { $('report').textContent = 'Choose both files.'; return; }
  try { $('report').textContent = pairReport(a.bytes, decodeBytes(b.name, b.bytes), APP_VERSION); } catch (e) { $('report').textContent = `Not compared: ${e.message}`; }
});
