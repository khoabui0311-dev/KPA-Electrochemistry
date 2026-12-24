// same journey on either tree: TREE=<dir> OUT
import { writeFileSync, readFileSync } from 'node:fs';
const T=process.env.TREE, D=await import(`${T}/app/e2e/driver.mjs`), Y=await import(`${T}/app/tests/synthetic.mjs`);
const {check,file}=D, {freqs,blocking,csv}=Y, isHead=!/base$/.test(T);
const part=process.env.PART;
await check('journey '+part, async t=>{ const p=t.p, res={};
  const dl=async(sel,name)=>{const f=await t.save(sel,name);return f};
  if(part==='eis'){
    await t.load([10,20,30].map(R=>file(`gel_${R}.csv`,csv(freqs(1e5,1,6),blocking(R,2e-3)))));
    for(const [n,th] of [['gel_10','50'],['gel_20','80'],['gel_30','100']]){ await t.pick(n); await p.selectOption('#geo-kind','through'); await t.set('#geo-thick',th); await t.set('#geo-area','1.5'); }
    if(isHead) await t.targets('#calculate-all'); else await p.click('#calculate-all'); await t.tick();
    res.status=await t.text('#status');
    await p.click('#tab-fit'); await p.waitForTimeout(100);
    res.fitsheet=(await t.text('#fit-sheet')).length>0;
    await dl('#save','j-eis.json'); 
    await p.click('#tab-results'); const [d]=await Promise.all([p.waitForEvent('download'),p.locator('button:visible',{hasText:/CSV|Export/}).filter({hasNotText:/data|figure/i}).first().click()]); await d.saveAs(`${process.env.E2E_OUT}/res.csv`);
  } else {
    await p.click(`#tech-${part}`); await p.click('#demo'); await p.waitForFunction(()=>/Demo loaded/.test(document.querySelector('#status').textContent));
    const tabs=await p.$$eval('#tabs [role=tab]',l=>l.map(e=>e.id).filter(i=>!['tab-data','tab-compare'].includes(i)));
    for(const id of tabs){ await p.click('#'+id); await t.tick(); await p.click('#run'); 
      await p.waitForFunction(()=>!document.querySelector('#stop'),null,{timeout:50000}); await p.waitForTimeout(150); res[id]=(await t.text('#status')).slice(0,300); }
    await dl('#save',`j-${part}.json`);
  }
  writeFileSync(`${process.env.E2E_OUT}/j-${part}.status.json`,JSON.stringify(res,null,1));
});
