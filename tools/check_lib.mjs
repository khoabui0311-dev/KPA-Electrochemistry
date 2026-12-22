// Check that app/lib/ is byte-for-byte the Library commit in library.lock.json (needs internet; used by CI).
import { readFile } from 'node:fs/promises';
const root = new URL('../', import.meta.url);
const lock = JSON.parse(await readFile(new URL('library.lock.json', root), 'utf8'));
let bad = 0;
for (const f of lock.files) {
  const name = f.split('/').pop();
  const r = await fetch(`https://raw.githubusercontent.com/${lock.repository}/${lock.commit}/${f}`);
  if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`);
  const same = Buffer.from(await r.arrayBuffer()).equals(await readFile(new URL(`${lock.copied_to}${name}`, root)));
  console.log(same ? 'same     ' : 'DIFFERENT', name);
  if (!same) bad++;
}
process.exit(bad ? 1 : 0);
