import {readFileSync as r} from 'node:fs'; import {execFileSync} from 'node:child_process';
const T=process.env.TREE,tag=T.split('/').pop(),D=await import(`${T}/app/e2e/driver.mjs`),Y=await import(`${T}/app/tests/synthetic.mjs`); const {file,check}=D,{freqs,blocking,csv}=Y,head=tag!=='base';
await check('confirm '+tag,async t=>{const p=t.p; await p.setViewportSize({width:1366,height:768});
 await t.load(['shown','hidden_a','hidden_b'].map((n,i)=>file(`${n}.csv`,csv(freqs(1e5,1,6),blocking(10*(i+1),2e-3)))));
 if(head) await t.targets('#calculate-all'); else await p.click('#calculate-all'); await t.tick();
 for(const i of [1,2]){ const li=p.locator('#datasets li').nth(i); await (head?li.locator('.eye').click():li.locator('input').uncheck()); }
 await t.tick(); await p.click('#export-data'); await p.waitForTimeout(80); console.log(tag,'F1 label:',await p.locator('#xd-scope option:checked').innerText(),'|',await t.text('#xd-count'),'||',(await t.text('dialog')).replace(/\n/g,' ')); await t.shot(`F1-${tag}`);
 const f=await t.save('#xd-ok',`F1-${tag}.xlsx`); console.log(tag,'F1 names in the file:',execFileSync('python3',['-I','-c',`import zipfile,re,sys
z=zipfile.ZipFile(sys.argv[1])
print(re.findall('<sheet name="([^"]*)"',z.read('xl/workbook.xml').decode()))
for n in z.namelist():
  if 'worksheets/sheet' in n: print(n,sorted(set(re.findall(r'>((?:shown|hidden_[ab]))<',z.read(n).decode()))))`,f]).toString().replace(/\n/g,' '));
 if(!head) return;
 // F2 with and without scroll-padding, 1366x768 @1 and 911x512 (150 %)
 await t.tech('gcd'); await t.demo(); await p.click('#tab-gcd-rate').catch(()=>{}); for(const [w,h] of [[1366,768],[911,512]]) for(const fix of [false,true]){ await p.setViewportSize({width:w,height:h}); if(fix) await p.evaluate(()=>{const g=document.querySelector('.run').offsetHeight; document.querySelector('#panel').style.scrollPaddingBottom=`${g+8}px`;}); else await p.evaluate(()=>{document.querySelector('#panel').style.scrollPaddingBottom='';}); await p.evaluate(()=>{document.querySelector('#panel').scrollTop=0}); await p.locator('#panel input').first().focus(); const hid=[]; for(let i=0;i<17;i++){ await p.keyboard.press('Tab'); await p.waitForTimeout(25); const x=await p.evaluate(()=>{const e=document.activeElement,q=e.getBoundingClientRect(); if(e.closest('.run')||!e.closest('#panel'))return null; const n=[.15,.5,.85].filter(c=>{const t=document.elementFromPoint(q.left+q.width/2,q.top+q.height*c);return t&&e.contains(t)}).length; return n?null:e.id;}); if(x){hid.push(x); if(hid.length===2&&!fix) await t.shot(`F2-${w}`);} } console.log('F2',w,'x',h,'scroll-padding',fix,'covered',JSON.stringify(hid)); }
 // F2b does a typed value land in the covered field
 await p.setViewportSize({width:911,height:512}); 
 // F3
 await p.setViewportSize({width:1366,height:768}); await t.tech('cv'); await t.demo(); await p.click('#tab-cv-kinetics').catch(()=>{}); for(const i of [0,1,2]) await p.locator('#datasets li').nth(i).locator('.eye').click(); await t.tick(); console.log('F3',(await t.text('#summary')).replace(/\n/g,' '),'| drawn',await p.$$eval('#center .figs.raw [data-series]',l=>new Set(l.map(e=>e.dataset.series)).size)); await t.shot('F3');
 // F7: eye-only change then New: asked?
 await t.save('#save','F7.json'); await p.locator('#datasets li').nth(4).locator('.eye').click(); await t.tick(); await p.click('#new'); await p.waitForTimeout(150); console.log('F7 asked before New after only eye change:',await p.locator('dialog.ask').count());
});
