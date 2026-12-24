// independent CV check: synthetic sweeps, reference extremum by dense evaluation of the formula itself
const T=process.argv[2]; const u=await import(`${T}/app/tests/suite_util.mjs`), o=await import(`${T}/app/src/suite/output.mjs`);
const G=(e,c,w)=>Math.exp(-(((e-c)/w)**2));
async function go(label,{m=0,b=0,sgn=1,w=.05,ca=.45,cc=.38,step=.002,cycles=2,noise=0,down=false,skew=0},form={}){
 let seed=1; const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647-.5};
 // same straight background on both sweeps (a tilted CV), plus capacitive offset b
 const up=e=>m*e+b+G(e,ca,w)+skew*e*e, dn=e=>m*e-b-.8*G(e,cc,w)+skew*e*e, E=[],I=[],N=Math.round(.8/step);
 for(let c=0;c<cycles;c++) for(const d of down?[-1,1]:[1,-1]) for(let k=0;k<N;k++){const e=d>0?step*k:.8-step*k;E.push(+e.toFixed(6));I.push(sgn*((d>0?up:dn)(e)+noise*rnd()))}
 E.push(down?.8:0);I.push(sgn*(down?up(.8):dn(0)));
 const p=u.newProject(); await u.add(p,'cv','cv','p.csv',u.csv(['E (V)','I (mA)'],E,I),{rate:'50'});
 const r=await u.run(p,'cv-cycles',form); if(r.errors) return console.log(label,'REFUSED',r.errors.join());
 const t=r.tables[0], c=n=>t.columns.findIndex(q=>q.startsWith(n)), S=r.figures[0].panels[0].series, mk=S.find(s=>/peaks/.test(s.name)), hb=S.find(s=>/baseline/.test(s.name));
 // stored <-> drawn
 const Es=[],Is=[]; for(const q of t.rows){ for(const [e,i] of [['E_pa','i_pa'],['E_pc','i_pc']]) if(q[c(e)]!==null){Es.push(q[c(e)]);Is.push(q[c(i)])} }
 if(!mk) return console.log(label.padEnd(34),"no peak drawn; peaks in table",Es.length,t.rows.at(-1).at(-1)); let dE=0,dh=0; mk.x.forEach((x,k)=>{dE=Math.max(dE,Math.abs(x-Es[k]))});
 if(hb){ let k=0; for(let i=0;i<hb.x.length;i++) if(i+2<hb.x.length&&hb.x[i]!==null&&hb.x[i]===hb.x[i+1]&&hb.y[i+2]===null){dh=Math.max(dh,Math.abs(Math.abs(hb.y[i+1]-hb.y[i])-Is[k])); if(Math.abs(hb.y[i+1]-mk.y[k])>1e-5)dh=9; k++} if(k!==Is.length)dh=NaN }
 const max=(f,l,h)=>{let a=l,v=-1e9;for(let e=l;e<=h;e+=1e-5)if(f(e)>v){v=f(e);a=e}return a};
 const q=t.rows.at(-1), top=max(up,ca-.02,ca+3*w), low=max(e=>-dn(e),cc-3*w,cc+.02);
 console.log(label.padEnd(34),'Epa',q[c('E_pa')]?.toFixed(4),'(height',ca,'top',top.toFixed(4)+')','ipa',q[c('i_pa')]?.toFixed(3),'| Epc',q[c('E_pc')]?.toFixed(4),'(height',cc,'top',low.toFixed(4)+')','ipc',q[c('i_pc')]?.toFixed(3),'dEp',q[c('ΔE_p')]?.toFixed(1),'| marks',mk.x.length,'peaks',Es.length,'max|dE|',dE.toExponential(0),'max|dh|',dh.toExponential(0),q.at(-1)||'');
}
for(const m of [0,5,12,18,-5,-12,-18]) await go('tilt '+m,{m});
for(const m of [0,5,12,18]) await go('by hand, tilt '+m,{m},{peaks:'hand',Ea:'0.45',Ec:'0.38'});
await go('oxidation negative, 12',{m:12,sgn:-1}); await go('oxidation negative, starts down',{m:12,sgn:-1,down:true}); await go('starts down, offset .3',{m:5,b:.3,down:true});
await go('zero baseline, 5',{m:5},{base:'none'}); await go('zero baseline, 0',{m:0,b:.2},{base:'none'}); await go('smoothing 15',{m:5},{smooth:'15'}); await go('hand, snap 0, off peak',{m:5},{peaks:'hand',Ea:'0.47',Ec:'0.36',snap:'0'});
await go('noise 2 %',{m:12,noise:.04}); await go('curved bg',{m:2,skew:4}); await go('0.5 mV step',{m:12,step:.0005,cycles:1}); await go('50 cycles',{m:5,cycles:50,step:.004}); await go('300 cycles',{m:5,cycles:300,step:.01});await go('range from peak',{m:0},{lo:'0.35',hi:'0.6'});
