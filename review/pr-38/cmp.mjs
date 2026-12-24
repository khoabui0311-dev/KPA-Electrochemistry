import {readFileSync as r,existsSync as e} from 'node:fs';
const S=process.argv[2]; 
const VOL=new Set(['savedAt','computedAt','app','seals','seal','checksum','at','fitAt','view']);
const diffs=(a,b,p='')=>{ if(JSON.stringify(a)===JSON.stringify(b)) return []; if(a&&b&&typeof a==='object'&&typeof b==='object'){ return [...new Set([...Object.keys(a),...Object.keys(b)])].flatMap(k=>diffs(a[k],b[k],p+'/'+k)); } return [[p,JSON.stringify(a)?.slice(0,90),JSON.stringify(b)?.slice(0,90)]]; };
for(const q of ['eis','cv','gcd','cat','ely','rfb','piezo','sim']){ const f=w=>`${S}/out/${w}/j-${q}.json`; if(!e(f('base'))||!e(f('head'))){console.log(q,'MISSING');continue;}
 const a=JSON.parse(r(f('base'))),b=JSON.parse(r(f('head'))); const d=diffs(a,b); const real=d.filter(([p])=>!p.split('/').some(k=>VOL.has(k)));
 const sa=JSON.parse(r(f('base').replace('.json','.status.json'))),sb=JSON.parse(r(f('head').replace('.json','.status.json')));
 console.log(q,'keys same',JSON.stringify(Object.keys(a))===JSON.stringify(Object.keys(b)),'results',a.results?.length,b.results?.length,'spectraResults',a.spectra?.map(x=>x.result?.R).join(), b.spectra?.map(x=>x.result?.R).join(),'nonvolatile diffs',real.length,real.slice(0,6),'volatile',[...new Set(d.map(x=>x[0].replace(/\d+/g,'#')))].join(' ').slice(0,400));
 console.log('  status diff', diffs(sa,sb)); console.log('  view',JSON.stringify(a.view).slice(0,200),'||',JSON.stringify(b.view).slice(0,200)); }
