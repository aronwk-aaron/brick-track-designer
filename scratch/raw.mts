// parts compared by cutting their files' own triangles level (not read back as solids, which tidies them): tsx raw.mts dirA dirB [template substring]
import { readdirSync, readFileSync, existsSync } from 'node:fs'; const [A, B, only] = process.argv.slice(2);
const { kernel } = await import(new URL('./base/src/geom/kernel.ts', import.meta.url).href); const w = await kernel();
const cut = (P: Float32Array, z: number) => { // directed segments, chained by their exact ends (each end worked out from its edge the same way whichever triangle asks)
  const at = (i: number, j: number): string => { let a = [P[i], P[i + 1], P[i + 2]], b = [P[j], P[j + 1], P[j + 2]]; if (a[2] > b[2] || (a[2] === b[2] && (a[0] > b[0] || (a[0] === b[0] && a[1] > b[1])))) [a, b] = [b, a]; const t = (z - a[2]) / (b[2] - a[2]); return `${a[0] + t * (b[0] - a[0])},${a[1] + t * (b[1] - a[1])}`; };
  const next = new Map<string, string[]>();
  for (let i = 0; i < P.length; i += 9) { const v = [i, i + 3, i + 6], up = v.map((k) => P[k + 2] > z), n = +up[0] + +up[1] + +up[2]; if (n === 0 || n === 3) continue;
    let s = '', e = ''; for (let k = 0; k < 3; k++) { const a = v[k], b = v[(k + 1) % 3]; if (up[k] && !up[(k + 1) % 3]) s = at(a, b); if (!up[k] && up[(k + 1) % 3]) e = at(a, b); } if (s === e) continue; const l = next.get(s); if (l) l.push(e); else next.set(s, [e]); }
  const loops: [number, number][][] = []; let open = 0;
  for (const [s0, l] of next) while (l.length) { const loop: [number, number][] = []; let p = s0; for (;;) { const o = next.get(p); if (!o?.length) { if (p !== s0) open++; break; } const q = o.pop()!; loop.push(p.split(',').map(Number) as [number, number]); p = q; if (p === s0 && !next.get(p)?.length) break; if (p === s0) break; } if (loop.length > 2) loops.push(loop); }
  return { cs: new w.CrossSection(loops, 'NonZero'), open }; };
const vol = (P: Float32Array) => { let v = 0; for (let i = 0; i < P.length; i += 9) v += P[i] * (P[i + 4] * P[i + 8] - P[i + 5] * P[i + 7]) - P[i + 1] * (P[i + 3] * P[i + 8] - P[i + 5] * P[i + 6]) + P[i + 2] * (P[i + 3] * P[i + 7] - P[i + 4] * P[i + 6]); return v / 6; };
let n = 0, wv = 0, wd = 0, wo = 0;
for (const f of readdirSync(A).filter((x) => x.endsWith('.json') && existsSync(B + '/' + x))) { const a = JSON.parse(readFileSync(A + '/' + f, 'utf8')), b = JSON.parse(readFileSync(B + '/' + f, 'utf8')); if (only && !a.n.includes(only)) continue;
  const ba = readFileSync(A + '/' + f.replace('.json', '.bin')), bb = readFileSync(B + '/' + f.replace('.json', '.bin')); let oa = 0, ob = 0; if (a.ps.length !== b.ps.length) { console.log('PARTS', a.n); continue; }
  a.ps.forEach((p: any, i: number) => { const q = b.ps[i], t = (u: Buffer, o: number, k: number) => new Float32Array(new Uint8Array(u.subarray(o, o + k)).buffer), Pa = t(ba, oa, p.n), Pb = t(bb, ob, q.n); oa += p.n + p.s; ob += q.n + q.s; if (p.hash === q.hash) return; n++;
    let z0 = Infinity, z1 = -Infinity; for (let k = 2; k < Pa.length; k += 3) { z0 = Math.min(z0, Pa[k]); z1 = Math.max(z1, Pa[k]); }
    let d = 0, op = 0, worst = 0, wz = 0; for (let z = z0 + 0.1137; z < z1; z += 0.2) { const x = cut(Pa, z), y = cut(Pb, z), u = x.cs.subtract(y.cs), v = y.cs.subtract(x.cs), ar = u.area() + v.area(); d += ar * 0.2; if (ar > worst) { worst = ar; wz = z; } op += Math.abs(x.open - y.open); for (const c of [x.cs, y.cs, u, v]) c.delete(); }
    const dv = Math.abs(vol(Pa) - vol(Pb)); wv = Math.max(wv, dv); wd = Math.max(wd, d); wo = Math.max(wo, op); if (dv > 0.01 || d > 0.01) console.log('RAW', a.n, JSON.parse(p.rest).name, `dv ${dv.toFixed(4)} body ${d.toFixed(4)} worst ${worst.toFixed(4)} at z ${wz.toFixed(2)} open ${op}`); }); }
console.log(`${n} parts not byte-identical, cut from their files' own triangles: max volume diff ${wv.toFixed(5)}, body ${wd.toFixed(5)} mm3, open ${wo}`);
