import { kernel } from './src/geom/kernel';
import { buildDesign, clearBuildCache } from './src/app/build';
import { TEMPLATES } from './src/app/design';
const names = Object.keys(TEMPLATES), name = names[+process.argv[2]], mode = process.argv[3];
if (!name) process.exit(0);
const bad = (P: number[]) => {
  const id = new Map<string, number>(), v: number[] = [], e = new Map<number, number>(), dir = new Map<number, number>();
  for (let i = 0; i < P.length; i += 3) { const k = `${P[i] + 0},${P[i + 1] + 0},${P[i + 2] + 0}`; let n = id.get(k); if (n === undefined) id.set(k, n = id.size); v.push(n); }
  const N = id.size;
  for (let t = 0; t < v.length; t += 3) for (let k = 0; k < 3; k++) { const a = v[t + k], b = v[t + (k + 1) % 3], q = a < b ? a * N + b : b * N + a; e.set(q, (e.get(q) ?? 0) + 1); dir.set(q, (dir.get(q) ?? 0) + (a < b ? 1 : -1)); }
  return { over: [...e.values()].filter((c) => c > 2).length, open: [...dir.values()].filter((c) => c).length, id };
};
const vol = (P: number[]) => { let s = 0; for (let i = 0; i < P.length; i += 9) s += (P[i] * (P[i + 4] * P[i + 8] - P[i + 5] * P[i + 7]) - P[i + 1] * (P[i + 3] * P[i + 8] - P[i + 5] * P[i + 6]) + P[i + 2] * (P[i + 3] * P[i + 7] - P[i + 4] * P[i + 6])) / 6; return s; };
const area = (P: number[]) => { let s = 0; for (let i = 0; i < P.length; i += 9) { const u = [0, 1, 2].map((k) => P[i + 3 + k] - P[i + k]), w = [0, 1, 2].map((k) => P[i + 6 + k] - P[i + k]); s += Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2; } return s; };
const box = (P: number[]) => { const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; P.forEach((x, i) => { b[i % 3] = Math.min(b[i % 3], x); b[3 + i % 3] = Math.max(b[3 + i % 3], x); }); return b; };
let files = 0, ms = 0, before = 0, after = 0, changed = 0, tris = 0;
const said: string[] = [];
(globalThis as unknown as { CMP: unknown }).CMP = (a: number[], b: number[], t: number) => {
  files++; ms += t; tris += a.length / 9;
  const same = a.length === b.length && a.every((x, i) => x === b[i]);
  if (same) { const o = bad(a); before += o.over; after += o.over; return; }
  changed++;
  const A = bad(a), B = bad(b), ba = box(a), bb = box(b);
  before += A.over; after += B.over;
  said.push(`CHG\t${mode}\t${name}\ttris ${a.length / 9} -> ${b.length / 9}\tover ${A.over} -> ${B.over}\topen ${A.open} -> ${B.open}\tdvol ${(vol(b) - vol(a)).toExponential(2)} of ${vol(a).toFixed(1)}\tdarea ${(area(b) - area(a)).toExponential(2)}\tnewcorners ${[...B.id.keys()].filter((k) => !A.id.has(k)).length}\tdbox ${Math.max(...ba.map((x, i) => Math.abs(x - bb[i]))).toExponential(1)}`);
};
const d = structuredClone(TEMPLATES[name]);
if (mode === 'ballast') { d.options = { ...d.options, ballast: 'ballast' }; for (const k of d.kit ?? []) if (k.options) k.options = { ...k.options, ballast: 'ballast' }; }
const w = await kernel(); clearBuildCache();
const t0 = performance.now();
const b = buildDesign(w, d);
for (const s of said) console.log(s);
console.log(`TPL\t${mode}\t${name}\tpieces ${b.pieces.length}\tfiles ${files}\ttris ${tris}\tchanged ${changed}\tover ${before} -> ${after}\tms ${ms.toFixed(0)} of ${(performance.now() - t0).toFixed(0)}`);
process.exit(0);
