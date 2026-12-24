// From the saved records of app/mpr_check.html to an entry of QUALIFIED (app/src/mpr.mjs). Prints; changes no file.
//   node tools/mpr_qualify.mjs --owner "whose files" --checked-by "who repeated the comparison" records.json [more.json]
// Keep the records private. Exit code 0 only when every version in them is complete.
import { readFile } from 'node:fs/promises';
import { qualify, entryProblem } from '../app/src/io/mpr_pairs.mjs';

const args = process.argv.slice(2), take = k => { const i = args.indexOf(k); return i < 0 ? '' : args.splice(i, 2)[1] || ''; };
const owner = take('--owner'), checkedBy = take('--checked-by'), records = [];
if (!args.length) { console.log('usage: node tools/mpr_qualify.mjs --owner NAME --checked-by NAME records.json …'); process.exit(2); }
for (const f of args) records.push(...[JSON.parse(await readFile(f, 'utf8'))].flat());
const { list, bad } = qualify(records);
let ok = list.length > 0 && !bad;
if (bad) console.log(`${bad} entries are not comparison records.`);
for (const q of list) {
  const entry = q.entry && { ...q.entry, owner, checkedBy, date: new Date().toISOString().slice(0, 10) }, why = [...q.missing, entry && entryProblem(entry)].filter(Boolean);
  console.log(`\nData version ${q.data}, ${q.kind}: ${q.pairs} agreeing pairs. ${why.length ? `NOT READY: ${why.join('; ')}` : 'Complete. Entry for QUALIFIED:'}`);
  if (why.length) ok = false; else console.log(JSON.stringify(entry));
}
process.exit(ok ? 0 : 1);
