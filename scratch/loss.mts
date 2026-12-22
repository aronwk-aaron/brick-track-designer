// tsx loss.mts <root> names...: each flat copy that isn't the size of its original, what it lost, and whether an exported part has it
const [root, ...args] = process.argv.slice(2); const L = new URL(`./${root}/`, import.meta.url).href;
const { kernel } = await import(L + 'src/geom/kernel.ts'); const { buildDesign, clearBuildCache } = await import(L + 'src/app/build.ts'); const { TEMPLATES } = await import(L + 'src/app/design.ts');
const w: any = await kernel(); type F = Float32Array;
const tri = (m: any): F => { const g = m.getMesh(), P = new Float32Array(g.triVerts.length * 3); g.triVerts.forEach((t: number, i: number) => { for (let k = 0; k < 3; k++) P[i * 3 + k] = g.vertProperties[t * g.numProp + k]; }); return P; };
export const cut = (P: F, z: number): any => {
  const at = (i: number, j: number): string => { let a = [P[i], P[i + 1], P[i + 2]], b = [P[j], P[j + 1], P[j + 2]]; if (a[2] > b[2] || (a[2] === b[2] && (a[0] > b[0] || (a[0] === b[0] && a[1] > b[1])))) [a, b] = [b, a]; const t = (z - a[2]) / (b[2] - a[2]); return `${a[0] + t * (b[0] - a[0])},${a[1] + t * (b[1] - a[1])}`; };
  const next = new Map<string, string[]>();
  for (let i = 0; i < P.length; i += 9) { const v = [i, i + 3, i + 6], up = v.map((k) => P[k + 2] > z), n = +up[0] + +up[1] + +up[2]; if (n === 0 || n === 3) continue;
    let s = '', e = ''; for (let k = 0; k < 3; k++) { const a = v[k], b = v[(k + 1) % 3]; if (up[k] && !up[(k + 1) % 3]) s = at(a, b); if (!up[k] && up[(k + 1) % 3]) e = at(a, b); } if (s === e) continue; const l = next.get(s); if (l) l.push(e); else next.set(s, [e]); }
  const loops: [number, number][][] = [];
  for (const [s0, l] of next) while (l.length) { const loop: [number, number][] = []; let p = s0; for (;;) { const o = next.get(p); if (!o?.length) break; const q = o.pop()!; loop.push(p.split(',').map(Number) as [number, number]); p = q; if (p === s0) break; } if (loop.length > 2) loops.push(loop); }
  return new w.CrossSection(loops, 'NonZero'); };
const box = (P: F) => { const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (let i = 0; i < P.length; i++) { const k = i % 3; b[k] = Math.min(b[k], P[i]); b[3 + k] = Math.max(b[3 + k], P[i]); } return b; };
interface Ev { a: F; b: F; dv: number; stack: string; alt: string }
let evs: Ev[] = [];
const vols = (mesh: any, m: any): string => { const out: string[] = [], v0 = m.volume(), g = mesh, V = g.vertProperties, np = g.numProp, bb = m.boundingBox(), c = [0, 1, 2].map((k) => Math.round((bb.min[k] + bb.max[k]) / 2));
  const say = (n: string, f: () => any) => { try { const x = f(); out.push(`${n} ${(x.volume() - v0).toFixed(2)}`); x.delete?.(); } catch (e) { out.push(`${n} fails`); } };
  if (np === 3) say('centred', () => new w.Manifold(new w.Mesh({ numProp: 3, vertProperties: Float32Array.from(V, (v: any, i: any) => v - c[i % 3]), triVerts: g.triVerts })));
  say('moved', () => { const t = m.translate(c.map((v) => -v)), h = t.getMesh(); const r = new w.Manifold(new w.Mesh({ numProp: h.numProp, vertProperties: h.vertProperties, triVerts: h.triVerts, mergeFromVert: h.mergeFromVert, mergeToVert: h.mergeToVert })); t.delete(); return r; });
  say('original', () => m.asOriginal());
  say('simplified', () => { const t = m.simplify(), h = t.getMesh(); const r = new w.Manifold(new w.Mesh({ numProp: h.numProp, vertProperties: h.vertProperties, triVerts: h.triVerts })); t.delete(); return r; });
  return out.join(', '); };
(globalThis as any).LOSS = (m: any, out: any, dv: number, mesh: any) => { Error.stackTraceLimit = 40; const st = (new Error().stack ?? '').split('\n').slice(2).filter((l) => /src\//.test(l) && !/kernel\.ts|solidcache/.test(l)).slice(0, 4).map((l) => l.replace(/.*src\//, '').replace(/:\d+\)?$/, '')).join('<'); evs.push({ a: tri(m), b: tri(out), dv, stack: st, alt: vols(mesh, m) }); };
const wide = (cs: any) => { let t = 0; for (const x of [0.02, 0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.6, 0.8, 1, 1.5, 2, 3]) { const o = cs.offset(-x / 2, 'Miter', 4), a = o.area(); o.delete(); if (a > 0.002) t = x; else break; } return t; };
for (const n of args.join(' ').split('|')) { clearBuildCache(); evs = []; const b = buildDesign(w, structuredClone(TEMPLATES[n]));
  const parts = b.pieces.map((p: any) => ({ name: p.name, P: p.positions as F, b: box(p.positions) }));
  const seen = new Set<string>();
  for (const e of evs) { const bx = box(e.a); let lost = 0, gained = 0, miss = 0, th = 0, mth = 0; const lb = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9], cz: string[] = [];
    for (let z = bx[2] + 0.0537; z < bx[5]; z += 0.2) { const x = cut(e.a, z), y = cut(e.b, z), l = x.subtract(y), g2 = y.subtract(x), la = l.area(); lost += la * 0.2; gained += g2.area() * 0.2;
      if (la > 0.02) { th = Math.max(th, wide(l)); const q = l.bounds(); for (const k of [0, 1]) { lb[k] = Math.min(lb[k], q.min[k]); lb[3 + k] = Math.max(lb[3 + k], q.max[k]); } lb[2] = Math.min(lb[2], z); lb[5] = Math.max(lb[5], z);
        const near = parts.filter((p: any) => p.b[0] < q.max[0] && p.b[3] > q.min[0] && p.b[1] < q.max[1] && p.b[4] > q.min[1] && p.b[2] < z && p.b[5] > z).map((p: any) => cut(p.P, z)); let r = l; if (near.length) { const u = w.CrossSection.union(near); r = l.subtract(u); u.delete(); } const ra = r.area(); miss += ra * 0.2; if (ra > 0.02) mth = Math.max(mth, wide(r)); for (const c of near) c.delete(); if (r !== l) r.delete(); }
      for (const c of [x, y, l, g2]) c.delete(); }
    const key = [lost.toFixed(1), miss.toFixed(1), lb.map((v) => v.toFixed(0))].join(); const again = seen.has(key); seen.add(key);
    console.log(`LOSS\t${n}\tdv ${e.dv.toFixed(1)}\tlost ${lost.toFixed(1)} gained ${gained.toFixed(1)}\tthick ${th}\tmissing in export ${miss.toFixed(1)} thick ${mth}\tbox ${lb.map((v) => v.toFixed(1)).join(' ')}\t${e.stack}\t${e.alt}${again ? '\t(again)' : ''}`); }
  console.log('DONE', n, evs.length); }
