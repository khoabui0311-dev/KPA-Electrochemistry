// batch: what the list says for each sample against what the run gives; ten samples, ten different situations, both ways
import { readFileSync } from 'node:fs'; const T=process.env.TREE; const { check, file } = await import(`${T}/app/e2e/driver.mjs`); const { freqs, csv } = await import(`${T}/app/tests/synthetic.mjs`);
const cell=(Rs,arcs,Cd=1e-4)=>f=>{const w=2*Math.PI*f;let re=Rs,im=-1/(w*Cd);for(const [R,C] of arcs){const x=w*R*C;re+=R/(1+x*x);im-=R*x/(1+x*x);}return [re,im];};
const ONE='R1-p(R2,C1)-C2',TWO='R1-p(R2,C1)-p(R3,C2)-C3', F=freqs(1e7,1,8);
await check('batch', async t=>{ const {p,set,step}=t; const S=['a_ok','b_two','c_nogeo','d_unticked','e_nofit','f_stale','g_badgeo','h_inplane','i_swap','j_nouncert'];
 await p.setViewportSize({width:1366,height:768});
 await t.load(S.map((n,i)=>file(n+'.csv',csv(F,cell(5,i===1||i===8?[[80,1e-9],[400,1e-6]]:[[100+i,1e-9]])))));
 const fit=async()=>{await p.click('#fit-run');await p.waitForFunction(()=>/fit.* finished|not fitted/i.test(document.querySelector('#status').textContent)&&!document.querySelector('#fit-cancel'));await t.tick();};
 const geo=async(k,o)=>{await p.selectOption('#geo-kind',k);for(const [a,v] of Object.entries(o))await set('#geo-'+a,v);};
 for(const n of S){ await t.pick(n); await p.click('#tab-fit'); await set('#fit-circuit',/two|swap/.test(n)?TWO:ONE); const use=n==='b_two'?['R2','R3']:n==='d_unticked'?[]:n==='i_swap'?['R3']:['R2']; for(const u of use) await p.check(`[id="use-${u}"]`);
  if(n==='h_inplane') await geo('in',{gap:'1',width:'1',thick:'50'}).catch(async e=>console.log('kinds',await p.locator('#geo-kind option').evaluateAll(l=>l.map(o=>o.value)),await p.locator('#panel input').evaluateAll(l=>l.map(o=>o.id)))); else if(n==='g_badgeo') await geo('through',{thick:'-50',area:'1'}); else if(n!=='c_nogeo') await geo('through',{thick:'50',area:n==='b_two'?'2':'1',...(n==='a_ok'?{dArea:'2',dThick:'3'}:{})});
  if(n!=='e_nofit') await fit(); if(n==='f_stale') await set('#fit-fmin','20'); }
 const see=async way=>{ await p.check(`#targets-way-${way}`); await p.click('#targets-all'); return { l:await p.locator('#targets li').evaluateAll(l=>l.map(e=>({name:e.querySelector('span').textContent,note:e.querySelector('small').textContent,lines:[...e.querySelectorAll('.foresee > span')].map(s=>s.textContent)}))), tally:await t.text('#targets-tally') }; };
 const table=()=>p.locator('#results-table tbody tr').evaluateAll(l=>l.map(r=>[...r.children].map(c=>c.textContent)));
 for(const round of [1,2]) for(const way of ['fit','graph']){
  if(round===2){ // every sample now holds a result; make some of them refuse
    if(way==='fit'){ await t.pick('a_ok'); await p.click('#tab-fit'); await set('#fit-fmax','1e6'); } else { await t.pick('a_ok'); await p.selectOption('#method','manual'); } }
  await p.click('#tab-results'); const old=await table(); await p.click('#calculate-all'); 
  if(round===1&&way==='fit') console.log('open: ticked',await p.locator('#targets li input:checked').count(),'button disabled',await p.isDisabled('#targets-ok'));
  const s=await see(way); await p.click('#targets-ok'); await t.tick(); const status=await t.text('#status'); await p.click('#tab-results'); const now=await table();
  console.log(`--- round ${round} ${way}: ${s.tally}\nstatus: ${status.slice(0,150)} … summary: ${(await t.text('#summary')).replace(/\s+/g,' ')}`);
  let wrong=0; const src=way==='fit'?/^Circuit fit/:/^Resistance panel/;
  for(const q of s.l){ const r=now.find(c=>c[1]===q.name&&src.test(c[5]||'')), was=old.find(c=>c[1]===q.name&&src.test(c[5]||'')), ref=now.find(c=>c[1]===q.name&&(way==='fit'?/^fit refused/:/^calculation refused/).test(c[2])), [R,sg,u]=q.lines.map(x=>/yes/.test(x));
   const newR=!!r&&!ref, real=[newR,newR&&r[9]!=='–',newR&&r[9]!=='–'&&r[11]!=='not given'], ok=R===real[0]&&sg===real[1]&&u===real[2]; if(!ok)wrong++; 
   const said=/result is replaced/.test(q.note),stays=/earlier result stays/.test(q.note),kept=false; const noteOk=was?(newR?said&&!stays:stays&&!said&&!/will lapse/.test(q.note)&&r?.[3]===was[3]):/no result yet/.test(q.note); if(!noteOk) wrong++; if(!noteOk)console.log('  NOTE WRONG',q.name,q.note,was?.[2],r?.[2]); console.log(ok?'  match':'  WRONG',q.name.padEnd(11),[R,sg,u].map(b=>b?'y':'n').join(''),`| ${q.lines[0].slice(0,120)} | ${R&&!sg?q.lines[1]:''} | note: ${q.note}${kept?'  <<< said "replaced", the old result is still there: '+r[2]:''}`, ref&&!q.lines[0].includes(ref[3])?'REASON DIFFERS '+ref[3]:''); }
  console.log('   mismatches',wrong);
 }
 // the source shown and σ by hand
 console.log((await table()).filter(c=>/^Circuit/.test(c[5]||'')).map(c=>[c[1],c[3],c[5],c[8],c[9],c[11]].join(' ; ')).join('\n')); await t.save('#save','batch.kpa.json');
});
