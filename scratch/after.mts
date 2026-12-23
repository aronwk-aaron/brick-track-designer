// tsx after.mts dirA dirB: each part that changed, what it has more and less of than before, from the files' own triangles
import { readdirSync, readFileSync, existsSync } from 'node:fs'; const [A, B] = process.argv.slice(2);
const { kernel } = await import(new URL('./base/src/geom/kernel.ts', import.meta.url).href); const w: any = await kernel(); type F = Float32Array;
const cut = (P: F, z: number): any => {
  const at = (i: number, j: number): string => { let a = [P[i], P[i + 1], P[i + 2]], b = [P[j], P[j + 1], P[j + 2]]; if (a[2] > b[2] || (a[2] === b[2] && (a[0] > b[0] || (a[0] === b[0] && a[1] > b[1])))) [a, b] = [b, a]; const t = (z - a[2]) / (b[2] - a[2]); return `${a[0] + t * (b[0] - a[0])},${a[1] + t * (b[1] - a[1])}`; };
  const next = new Map<string, string[]>();
  for (let i = 0; i < P.length; i += 9) { const v = [i, i + 3, i + 6], up = v.map((k) => P[k + 2] > z), n = +up[0] + +up[1] + +up[2]; if (n === 0 || n === 3) continue;
    let s = '', e = ''; for (let k = 0; k < 3; k++) { const a = v[k], b = v[(k + 1) % 3]; if (up[k] && !up[(k + 1) % 3]) s = at(a, b); if (!up[k] && up[(k + 1) % 3]) e = at(a, b); } if (s === e) continue; const l = next.get(s); if (l) l.push(e); else next.set(s, [e]); }
  const loops: [number, number][][] = [];
  for (const [s0, l] of next) while (l.length) { const loop: [number, number][] = []; let p = s0; for (;;) { const o = next.get(p); if (!o?.length) break; const q = o.pop()!; loop.push(p.split(',').map(Number) as [number, number]); p = q; if (p === s0) break; } if (loop.length > 2) loops.push(loop); }
  return new w.CrossSection(loops, 'NonZero'); };
const wide = (cs: any) => { let t = 0; for (const x of [0.02, 0.05, 0.1, 0.2, 0.3, 0.4, 0.6, 0.8, 1, 1.5, 2, 3]) { const o = cs.offset(-x / 2, 'Miter', 4), a = o.area(); o.delete(); if (a > 0.002) t = x; else break; } return t; };
const vol = (P: F) => { let v = 0; for (let i = 0; i < P.length; i += 9) v += P[i] * (P[i + 4] * P[i + 8] - P[i + 5] * P[i + 7]) - P[i + 1] * (P[i + 3] * P[i + 8] - P[i + 5] * P[i + 6]) + P[i + 2] * (P[i + 3] * P[i + 7] - P[i + 4] * P[i + 6]); return v / 6; };
const four = (P: F) => { const m = new Map<string, number>(), k = (i: number) => `${P[i]},${P[i + 1]},${P[i + 2]}`; for (let i = 0; i < P.length; i += 9) for (const [a, b] of [[0, 3], [3, 6], [6, 0]]) { const x = k(i + a), y = k(i + b); if (x === y) continue; const e = x < y ? x + '|' + y : y + '|' + x; m.set(e, (m.get(e) ?? 0) + 1); } let n = 0; for (const c of m.values()) if (c > 2) n++; return n; };
let n = 0, same = 0, t = 0;
for (const f of readdirSync(A).filter((x) => x.endsWith('.json') && existsSync(B + '/' + x)).sort()) { const a = JSON.parse(readFileSync(A + '/' + f, 'utf8')), b = JSON.parse(readFileSync(B + '/' + f, 'utf8')); t++; console.log('TIME', a.n, a.cpu.toFixed(1), b.cpu.toFixed(1));
  const { volume: _v, size: _s, ...ia } = a.info, { volume: _w, size: _z, ...ib } = b.info; if (JSON.stringify(ia) !== JSON.stringify(ib)) console.log('INFO', a.n, JSON.stringify(ia).slice(0, 400), JSON.stringify(ib).slice(0, 400));
  if (a.ps.length !== b.ps.length) { console.log('PARTS', a.n, a.ps.length, b.ps.length); continue; }
  const ba = readFileSync(A + '/' + f.replace('.json', '.bin')), bb = readFileSync(B + '/' + f.replace('.json', '.bin')); let oa = 0, ob = 0;
  a.ps.forEach((p: any, i: number) => { const q = b.ps[i], g = (u: Buffer, o: number, k: number) => new Float32Array(new Uint8Array(u.subarray(o, o + k)).buffer), Pa = g(ba, oa, p.n), Pb = g(bb, ob, q.n); oa += p.n + p.s; ob += q.n + q.s; n++; if (p.hash === q.hash) { same++; return; }
    let z0 = Infinity, z1 = -Infinity; for (const P of [Pa, Pb]) for (let k = 2; k < P.length; k += 3) { z0 = Math.min(z0, P[k]); z1 = Math.max(z1, P[k]); }
    let more = 0, less = 0, lw = 0, mw = 0; const lb: string[] = []; for (let z = z0 + 0.0637; z < z1; z += 0.2) { const x = cut(Pa, z), y = cut(Pb, z), l = x.subtract(y), m = y.subtract(x); less += l.area() * 0.2; more += m.area() * 0.2; if (l.area() > 0.02) { const h = wide(l); if (h > lw) { lw = h; const c = l.bounds(); lb[0] = `z ${z.toFixed(1)} ${c.min.map((v: number) => v.toFixed(1))} to ${c.max.map((v: number) => v.toFixed(1))}`; } } if (m.area() > 0.02) mw = Math.max(mw, wide(m)); for (const c of [x, y, l, m]) c.delete(); }
    const fa = four(Pa), fb = four(Pb); if (more > 0.05 || less > 0.05 || fa !== fb) console.log(`CHANGED\t${a.n}\t${JSON.parse(p.rest).name}\tdv ${(vol(Pb) - vol(Pa)).toFixed(2)}\tmore ${more.toFixed(2)} thick ${mw}\tless ${less.toFixed(2)} thick ${lw}\t${lb[0] ?? ''}\tsides of four ${fa} -> ${fb}`); }); }
console.log(`${t} templates, ${n} parts, ${same} byte-identical`);
