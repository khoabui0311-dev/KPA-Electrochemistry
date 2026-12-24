// every calculation of every technique on its demo, in the real app of TREE; the saved project and all exports are kept
import { writeFileSync, mkdirSync } from 'node:fs'; const T=process.env.TREE,O=process.env.E2E_OUT; mkdirSync(O,{recursive:true});
const { check } = await import(`${T}/app/e2e/driver.mjs`); const tech=process.argv[2];
const forms={cv:{'cv-kinetics':{system:'solution',model:'rev',A:'1',C:'1'},'cv-storage':{setup:'3E',per:'none'}},gcd:{'*':{type:'cap',setup:'2E',per:'mass',mass:'10'}},rfb:{'*':{area:'5',n:'1',conc:'0.5',volCls:'10'}}};
await check('parity '+tech, async t=>{ const {p}=t; const log={};
 if(tech==='eis'){ await t.demo(); const names=await p.locator('#datasets .pick').allInnerTexts();
  await t.targets('#calculate-all'); await p.click('#tab-fit');
  for(let i=0;i<names.length;i++){ await p.locator('#datasets .pick').nth(i).click(); await t.set('#fit-circuit',i===1||i===0?'R1-CPE1':'R1-p(R2,CPE1)'); await p.check(i<2?'[id="use-R1"]':'[id="use-R2"]').catch(()=>{}); await p.click('#fit-run'); await p.waitForFunction(()=>/fit.* finished|not fitted/i.test(document.querySelector('#status').textContent)); if(await p.isEnabled('#fit-sigma').catch(()=>false)) await p.click('#fit-sigma'); await t.tick(); }
  await t.save('#save','p-eis.kpa.json'); await p.click('#tab-results'); await t.save('#export-csv','eis.csv'); await t.save('#export-csv-semi','eis-semi.csv'); return; }
 await t.tech(tech); await t.demo(); const ids=(await p.locator('#tabs [role=tab]').evaluateAll(l=>l.map(e=>e.id))).filter(i=>!/tab-(data|compare)$/.test(i));
 for(const id of ids){ await p.evaluate(i=>document.getElementById(i).click(),id); await t.tick(); const w=id.slice(4),f=forms[tech]?.[w]||forms[tech]?.['*'];
  if(f) for(const [k,v] of Object.entries(f)) { if(await p.locator('#groups-all',{hasText:'Open all'}).count()) await p.click('#groups-all'); const e=p.locator(`[id="f-${k}"]`); if(await e.count()&&await e.isVisible()) { if(await e.evaluate(n=>n.tagName)==='SELECT') await e.selectOption(v).catch(()=>{}); else {await e.fill(v); await e.press('Tab');} await t.tick(); } }
  await p.click('#run'); await p.waitForFunction(()=>!document.querySelector('#stop')&&/calculated|not |error|Choose/i.test(document.querySelector('#status').textContent),null,{timeout:60000}).catch(()=>{}); await t.tick(); log[w]=await t.text('#status'); }
 writeFileSync(`${O}/status-${tech}.json`,JSON.stringify(log,null,1)); await t.save('#save',`p-${tech}.kpa.json`);
});
