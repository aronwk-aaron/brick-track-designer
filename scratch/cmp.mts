// tsx cmp.mts dirA dirB
import { readdirSync, readFileSync, existsSync } from 'node:fs';
const [A, B] = process.argv.slice(2); const L = new URL('./base/', import.meta.url).href;
const { kernel } = await import(L + 'src/geom/kernel.ts'); const { Scad } = await import(L + 'src/geom/scad.ts'); const { findStuds } = await import(L + 'src/geom/studs.ts');
const { OPTION_DEFAULTS } = await import(L + 'src/app/design.ts'); const R = (4.8 + OPTION_DEFAULTS.studFit) / 2;
const w = await kernel(), s = new Scad(w);
const vol = (P: Float32Array) => { let v = 0; for (let i = 0; i < P.length; i += 9) v += P[i] * (P[i + 4] * P[i + 8] - P[i + 5] * P[i + 7]) - P[i + 1] * (P[i + 3] * P[i + 8] - P[i + 5] * P[i + 6]) + P[i + 2] * (P[i + 3] * P[i + 7] - P[i + 4] * P[i + 6]); return v / 6; };
const box = (P: Float32Array) => { const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (let i = 0; i < P.length; i++) { const k = i % 3; b[k] = Math.min(b[k], P[i]); b[3 + k] = Math.max(b[3 + k], P[i]); } return b; };
const solid = (P: Float32Array) => { const m = new Map<string, number>(), v: number[] = [], t: number[] = []; for (let i = 0; i < P.length; i += 3) { const k = `${P[i]},${P[i + 1]},${P[i + 2]}`; let j = m.get(k); if (j === undefined) { j = v.length / 3; m.set(k, j); v.push(P[i], P[i + 1], P[i + 2]); } t.push(j); }
  const tt: number[] = []; for (let i = 0; i < t.length; i += 3) if (t[i] !== t[i + 1] && t[i + 1] !== t[i + 2] && t[i] !== t[i + 2]) tt.push(t[i], t[i + 1], t[i + 2]); return new w.Manifold(new w.Mesh({ numProp: 3, vertProperties: Float32Array.from(v), triVerts: Uint32Array.from(tt) })); };
const diff = (a: any, b: any) => { const p = a.boundingBox(), q = b.boundingBox(); let v = 0, wa = 0; for (let z = Math.min(p.min[2], q.min[2]) + 0.1137; z < Math.max(p.max[2], q.max[2]); z += 0.2) { const x = a.slice(z), y = b.slice(z), d = x.subtract(y), e = y.subtract(x), ar = d.area() + e.area(); v += ar * 0.2; wa = Math.max(wa, ar); for (const c of [x, y, d, e]) c.delete(); } return [v, wa]; };
let T = 0, NP = 0, same = 0, bad = 0, ca = 0, cb = 0, triA = 0, triB = 0, mv = 0, mb = 0, md = 0, msd = 0; const rows: string[] = [];
for (const f of readdirSync(A).filter((x) => x.endsWith('.json') && existsSync(B + '/' + x)).sort()) {
  const a = JSON.parse(readFileSync(A + '/' + f, 'utf8')), b = JSON.parse(readFileSync(B + '/' + f, 'utf8')); T++; ca += a.cpu; cb += b.cpu; rows.push(`${a.n}: ${a.cpu.toFixed(1)} -> ${b.cpu.toFixed(1)} (${(100 * (b.cpu / a.cpu - 1)).toFixed(0)}%)`);
  const { volume: va, size: sa, ...ia } = a.info, { volume: vb, size: sb, ...ib } = b.info;
  if (a.ps.length !== b.ps.length) { console.log('PARTS', a.n, a.ps.length, b.ps.length); bad++; continue; }
  if (JSON.stringify(ia) !== JSON.stringify(ib)) { console.log('INFO', a.n, JSON.stringify(ia).slice(0, 300), JSON.stringify(ib).slice(0, 300)); bad++; }
  if (a.overlay !== b.overlay) { console.log('OVERLAY', a.n); bad++; }
  if (Math.abs(va - vb) > 0.05) console.log('VOLUME', a.n, va, vb);
  const ba = readFileSync(A + '/' + f.replace('.json', '.bin')), bb = readFileSync(B + '/' + f.replace('.json', '.bin')); let oa = 0, ob = 0;
  a.ps.forEach((p: any, i: number) => { const q = b.ps[i]; NP++;
    const take = (buf: Buffer, o: number, n: number) => new Float32Array(new Uint8Array(buf.subarray(o, o + n)).buffer);
    const Pa = take(ba, oa, p.n), Pb = take(bb, ob, q.n), Sa = take(ba, oa + p.n, p.s), Sb = take(bb, ob + q.n, q.s); oa += p.n + p.s; ob += q.n + q.s; triA += p.n / 36; triB += q.n / 36;
    const plain = (r: string) => r;
    if (plain(p.rest) !== plain(q.rest)) { console.log('REST', a.n, i, p.rest.slice(0, 200), q.rest.slice(0, 200)); bad++; }
    if (p.hash === q.hash) { same++; return; }
    const dv = Math.abs(vol(Pa) - vol(Pb)), ds = Math.abs(vol(Sa) - vol(Sb)), x = box(Pa), y = box(Pb), db = Math.max(...x.map((v, k) => Math.abs(v - y[k])));
    const ma = solid(Pa), mm = solid(Pb), [d, wa] = diff(ma, mm), sta = findStuds(s, ma, R, 1.8, 3.2, 3.2, true).length, stb = findStuds(s, mm, R, 1.8, 3.2, 3.2, true).length; ma.delete(); mm.delete();
    let sd = 0; if (Sa.length && Sb.length) { const x = solid(Sa), y = solid(Sb); [sd] = diff(x, y); x.delete(); y.delete(); if (sd > 0.1) console.log('SUPPORT', a.n, JSON.parse(p.rest).name, 'body', sd.toFixed(4), 'of', Math.abs(vol(Sa)).toFixed(1)); } msd = Math.max(msd, sd);
    mv = Math.max(mv, dv, ds); mb = Math.max(mb, db); md = Math.max(md, d);
    if (dv > 0.05 || ds > 0.05 || db > 1e-3 || d > 0.1 || sta !== stb) { bad++; console.log('PART', a.n, JSON.parse(p.rest).name, `dv ${dv.toFixed(4)} dsup ${ds.toFixed(4)} dbox ${db.toFixed(5)} body ${d.toFixed(4)} worst ${wa.toFixed(4)} studs ${sta} ${stb}`); }
  });
}
for (const r of rows) console.log('TIME', r);
console.log(`${T} templates, ${NP} parts, ${same} byte-identical; max volume diff ${mv.toFixed(5)}, box ${mb.toFixed(6)}, body ${md.toFixed(4)} mm3, supports ${msd.toFixed(4)} mm3; triangles ${triA} -> ${triB}; cpu ${ca.toFixed(0)} -> ${cb.toFixed(0)}; problems ${bad}`);
