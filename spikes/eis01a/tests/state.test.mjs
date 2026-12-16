import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadWorkbook, selectDataset, activeDataset, selectRow, changeTab } from '../web/state.mjs';
const oracle = JSON.parse(readFileSync(new URL('../../../fixtures/spec/eis_v01_known_answers.json', import.meta.url)));
const mock=()=>({schema:'eis01a.mock.v1',source:'synthetic-only',datasets:['F05','F01'].map(id=>({id,rows:structuredClone(oracle.cases.find(c=>c.id===id).rows)}))});
function freeze(x){Object.freeze(x);for(const v of Object.values(x))if(v&&typeof v==='object'&&!Object.isFrozen(v))freeze(v);return x;}
test('loads mock preserving input rows in unchanged original order',()=>{
 const payload=freeze(mock());const s=loadWorkbook(payload);assert.equal(s.activeId,'F05');assert.equal(s.tab,'workbook');assert.deepEqual(activeDataset(s).rows,oracle.cases.find(c=>c.id==='F05').rows);
});
test('source rows with duplicate frequency retain unique selectable row IDs',()=>{
 const s=selectDataset(loadWorkbook(freeze(mock())),'F01');assert.deepEqual(activeDataset(s).rows.map(r=>r.f_Hz),[100,1,10,10]);const a=selectRow(s,'r3'),b=selectRow(a,'r4');assert.notDeepEqual(a.selected,b.selected);assert.deepEqual(b.selected,{datasetId:'F01',rowId:'r4'});assert.equal(s.selected,null);
});
test('tab changes never mutate data, dataset or selection',()=>{
 const p=freeze(mock());const s=selectRow(loadWorkbook(p),'r1');const t=changeTab(s,'graph');assert.equal(t.datasets,s.datasets);assert.equal(t.selected,s.selected);assert.equal(t.activeId,s.activeId);assert.equal(s.tab,'workbook');assert.deepEqual(p,mock());
});
test('dataset switch clears view selection without modifying original',()=>{
 const s=selectRow(loadWorkbook(freeze(mock())),'r1');const t=selectDataset(s,'F01');assert.equal(t.selected,null);assert.deepEqual(s.selected,{datasetId:'F05',rowId:'r1'});
});
test('invalid contract, duplicate IDs and invalid selection fail explicitly',()=>{
 assert.throws(()=>loadWorkbook({schema:'unknown'}));const d=mock();d.datasets[0].rows[1].row_id=d.datasets[0].rows[0].row_id;assert.throws(()=>loadWorkbook(d));const s=loadWorkbook(mock());assert.throws(()=>selectDataset(s,'invalid'));assert.throws(()=>selectRow(s,'invalid'));assert.throws(()=>changeTab(s,'invalid'));
});
