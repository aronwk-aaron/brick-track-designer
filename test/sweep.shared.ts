// @ts-nocheck
// (scratch: a sweep of settings away from the defaults, what's found printed in the log)
import { expect, it } from 'vitest';
import { OPTION_DEFAULTS, TEMPLATES, toRoutes, type Design } from '../src/app/design';
import { DEFAULTS as TD } from '../src/geom/track'; import { CROSSING_DEFAULTS as CD } from '../src/geom/crossing'; import { BASE_DEFAULTS as BD } from '../src/switch/base';
import { kernel, arena } from '../src/geom/kernel';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { routeLength, routePose } from '../src/route/route';
import { assembledProblems, railFaults, solid } from './assembled.shared';
import { stlSolid } from '../scripts/printability';
import { sharedEdges, stlPositions } from './assembly.shared';
const APP_DEFAULTS=(globalThis as any).APP_DEFAULTS; Object.assign(OPTION_DEFAULTS,APP_DEFAULTS); Object.assign(TD,{axleStuds:2}); for(const q of [TD,CD,BD]) delete (q as any).antistudFit;
const w = await kernel(); const say=(s:string)=>process.stdout.write('SWEEP '+s+'\n');
function islandsOf(w:any,m:any){ const bb=m.boundingBox(),out:any[]=[]; let prev=m.slice(bb.min[2]+0.1);
 for(let z=bb.min[2]+0.3;z<bb.max[2];z+=0.2){ const cur=m.slice(z), un=cur.subtract(prev);
  if(un.area()>0.05){ const old=prev; for(const part of cur.decompose()){ if(part.area()<=0.05) continue; if(part.intersect(old).area()<0.01&&part.intersect(old.offset(0.3,'Round',2,16)).area()<0.01){const q=part.bounds();out.push({z:z-bb.min[2],area:part.area(),x:q.min[0],y:q.min[1]});} } }
  prev=cur; } return out; }

function wheels(b:any,d:Design){ const out:string[]=[]; const rts=toRoutes(d).filter((_,i)=>d.routes[i].system!=='monorail');
  const G0=(d.gaugeStuds+1)*4;
  const isMov=(n:string)=>/points|throw|lever|bracket|spring/.test(n)&&!/^monorail/.test(n);
  const W=w.CrossSection;
  const st=b.pieces.filter((p:any)=>!p.lift&&!isMov(p.name)&&!/^(track-support|monorail)/.test(p.name)).map((p:any)=>({p,m:solid(w,p.positions)})).filter((q:any)=>q.m);
  const mv=b.pieces.filter((p:any)=>!p.lift&&isMov(p.name)).map((p:any)=>({p,m:solid(w,p.positions)})).filter((q:any)=>q.m);
  if(rts.some(r=>(r as any).grade)) return out;
  const cs=(L:any[],z:number)=>W.union([W.square([0.001,0.001]).translate([1e5,1e5]),...L.map((q:any)=>q.m.slice(z))]);
  const turned=(q:any,f:number)=>{const p=q.p; if(p.turn?.swing) return q.m.translate([-p.turn.at[0],-p.turn.at[1],0]).rotate([0,0,p.turn.swing*f]).translate([p.turn.at[0],p.turn.at[1],0]); if(p.slide) return q.m.translate([p.slide.dir[0]*p.slide.by*f,p.slide.dir[1]*p.slide.by*f,0]); return q.m;};
  const blades=[0,1].flatMap(f=>mv.filter((q:any)=>q.p.turn).map((q:any)=>({p:q.p,m:turned(q,f)})));
  const top=cs([...st,...blades],9.1);
  const rects=(rt:any,o:number,wd:number,step:number,ln:number)=>{const L=routeLength(rt),r:any[]=[];for(let s=step/2;s<L;s+=step){const q=routePose(rt,s);r.push({s,q,c:W.square([wd,ln],true).translate([o,0]).rotate(q[2]).translate([q[0],q[1]])});}return r;};
  const flLev=[6.75,7.6,8.8].map(z=>[z,cs(st,z)] as const);
  const trLev=[10.4,14,20,30].map(z=>[z,cs([...st,...mv,...mv.map((q:any)=>({p:q.p,m:turned(q,1)}))],z)] as const);
  rts.forEach((rt:any,ri)=>{ const G=rt.gauge?rt.gauge/2:G0;
    for(const sg of [-1,1]){ let run=0,worst=0,ws=0; 
      const R=rects(rt,sg*G,0.6,2,0.6);
      for(const {s,q,c} of R){ const ok=c.intersect(top).area()>0.18; run=ok?0:run+2; if(run>worst){worst=run;ws=s;} }
      if(worst>9){ const q=routePose(rt,ws); out.push(`RAILGAP ${rt.id} ${sg<0?'left':'right'} ${worst} mm to s=${(ws/8).toFixed(1)} studs at ${q[0].toFixed(0)},${q[1].toFixed(0)}`);}
      for(const [z,c2] of flLev){ const band=W.union(rects(rt,sg*(G-1.25-0.15-0.6),1.2,2,2.05).map(x=>x.c)); const x=band.intersect(c2); const bad=x.decompose().filter((a:any)=>a.area()>0.4); for(const a of bad.slice(0,3)){const bb=a.bounds(); out.push(`FLANGE ${rt.id} ${sg<0?'left':'right'} z${z} ${a.area().toFixed(1)} mm2 at ${((bb.min[0]+bb.max[0])/2).toFixed(0)},${((bb.min[1]+bb.max[1])/2).toFixed(0)}`);} }
    }
    const body=W.union(rects(rt,0,2*G+16,8,8.1).map(x=>x.c));
    for(const [z,c2] of trLev){ const x=body.intersect(c2); for(const a of x.decompose().filter((a:any)=>a.area()>0.3).slice(0,3)){const bb=a.bounds(); out.push(`TRAIN ${rt.id} z${z} ${a.area().toFixed(1)} mm2 at ${((bb.min[0]+bb.max[0])/2).toFixed(0)},${((bb.min[1]+bb.max[1])/2).toFixed(0)}`);} }
  });
  return out; }
/** parts of a layer that nothing holds: islands, and thin material */
function prints2(p:any){ const out:string[]=[]; const m=stlSolid(w,p.stl); if(!m) return [`NOTSOLID ${p.name}`];
  const isl=islandsOf(w,m); if(isl.length){const t=isl.sort((a,b)=>b.area-a.area); out.push(`ISLAND ${p.name} ${isl.length}: ${t.slice(0,3).map(i=>`z${i.z.toFixed(1)} ${i.area.toFixed(2)}mm2 at ${i.x.toFixed(1)},${i.y.toFixed(1)}`).join('; ')}`);}
  return out; }
export function run(c:any){ clearBuildCache(); const t0=Date.now();
  const d:Design=structuredClone(c.d??TEMPLATES[c.t]); if(!d){say(JSON.stringify({n:c.n??c.t,err:'no template'}));return;} d.options={...d.options,...c.o}; if(c.expert) (d as any).expert=c.expert;
  try{ const b=buildDesign(w,structuredClone(d)); clearBuildCache(); const t1=Date.now(); const T:any={}; let tt=t1; const tick=(k:string)=>{const n=Date.now();T[k]=+((n-tt)/1000).toFixed(1);tt=n;};
    const o={...APP_DEFAULTS,...d.options} as any;
    const P=[...assembledProblems(w,b.pieces,o)]; tick('asm'); P.push(...railFaults(w,b.pieces,(b as any).overlay?.checkRails)); tick('rail');
    P.push(...arena(w,()=>wheels(b,d),()=>[])); tick('wheels');
    if(c.edges) P.push('EDGES '+b.pieces.filter(p=>!p.lego&&p.stl.length).map(p=>[p.name,sharedEdges(stlPositions(p.stl)).length]).filter(q=>q[1]).join(' ')+' bed '+b.pieces.length);
    if(!c.fast) for(const p of b.pieces) if(!p.lego&&p.stl.length) P.push(...arena(w,()=>prints2(p),()=>[]));
    tick('isl');
    say(JSON.stringify({T,n:c.n??c.t,o:c.o,parts:b.pieces.length,bs:(t1-t0)/1000,cs:(Date.now()-t1)/1000,warn:b.info.warnings,P}));
  }catch(e:any){ say(JSON.stringify({n:c.n??c.t,o:c.o,err:String(e?.stack??e).slice(0,500)})); }
}

export function suite(cases:any[]){ cases.forEach((c,k)=>it(`${k} ${c.n??c.t}`,()=>{run(c);expect(1).toBe(1);},1200000)); }
