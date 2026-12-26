// Check app/lib/ against library.lock.json: the git blob hash of every copy, then byte for byte against the Library commit
// on GitHub (needs internet; used by CI). --offline: hashes only. --write: record the hashes of the present copies.
// `pins`: files taken from a commit of their own.
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
const root = new URL('../', import.meta.url), at = new URL('library.lock.json', root);
const lock = JSON.parse(await readFile(at, 'utf8')), name = f => f.split('/').pop();
const blob = b => createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex');
let bad = 0;
const extra = (await readdir(new URL(lock.copied_to, root))).filter(n => !lock.files.some(f => name(f) === n));
if (extra.length) { console.log('not in the lock file:', extra.join(', ')); bad++; }
if (process.argv.includes('--write')) lock.blobs = {};
for (const f of lock.files) {
  const copy = await readFile(new URL(`${lock.copied_to}${name(f)}`, root)), id = blob(copy);
  if (process.argv.includes('--write')) { lock.blobs[f] = id; continue; }
  let same = id === lock.blobs[f];
  if (!process.argv.includes('--offline')) {
    const r = await fetch(`https://raw.githubusercontent.com/${lock.repository}/${lock.pins?.[f] || lock.commit}/${f}`);
    if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`);
    same &&= Buffer.from(await r.arrayBuffer()).equals(copy);
  }
  console.log(same ? 'same     ' : 'DIFFERENT', id, name(f));
  if (!same) bad++;
}
if (process.argv.includes('--write')) await writeFile(at, `${JSON.stringify(lock, null, 2)}\n`);
process.exit(bad ? 1 : 0);
