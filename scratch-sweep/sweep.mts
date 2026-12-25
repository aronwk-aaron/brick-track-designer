// sweep.mts <root> <outdir> <opts JSON> <check 0|1> <deadline s> [regex]: each train template built, its parts' hashes and faults; resumable, many at once
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
const [R, out, opts, check, dl, re] = process.argv.slice(2), t0 = Date.now();
const { kernel, setKernelFull } = await import(R + '/src/geom/kernel.ts'); const { buildDesign, clearBuildCache } = await import(R + '/src/app/build.ts'); const { TEMPLATES, OPTION_DEFAULTS } = await import(R + '/src/app/design.ts');
(globalThis as any).APP_DEFAULTS = { ...OPTION_DEFAULTS };
const { assembledProblems, railFaults, overlaps, solid, drop } = await import(R + '/test/assembled.shared.ts');
const { sharedEdges } = await import(R + '/test/assembly.shared.ts');
const pos = (stl: Uint8Array) => { const v = new DataView(stl.buffer, stl.byteOffset, stl.byteLength), n = v.getUint32(80, true), o = new Float32Array(n * 9); for (let t = 0; t < n; t++) for (let k = 0; k < 9; k++) o[t * 9 + k] = v.getFloat32(84 + t * 50 + 12 + k * 4, true); return o; };
const w = await kernel(); setKernelFull?.(3.6e9);
mkdirSync(out, { recursive: true });
const h = (x: any) => createHash('sha1').update(x).digest('hex').slice(0, 10), bytes = (a: any) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
const volOf = (v: any) => { let t = 0; for (let i = 0; i < v.length; i += 9) t += (v[i] * (v[i + 4] * v[i + 8] - v[i + 5] * v[i + 7]) - v[i + 1] * (v[i + 3] * v[i + 8] - v[i + 5] * v[i + 6]) + v[i + 2] * (v[i + 3] * v[i + 7] - v[i + 4] * v[i + 6])) / 6; return t; };
// (2: overlaps alone, each pair whose boxes meet, solids let go once past)
function pairs(pieces: any[], o: any) {
  const box = (v: any) => { const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (let i = 0; i < v.length; i++) { b[i % 3] = Math.min(b[i % 3], v[i]); b[i % 3 + 3] = Math.max(b[i % 3 + 3], v[i]); } return b; };
  const ps = pieces.filter((p) => p.positions.length).map((p) => ({ p, b: box(p.positions), m: undefined as any, got: false })).sort((a, b) => a.b[0] - b.b[0]), out: string[] = [];
  const get = (q: any) => { if (!q.got) { q.got = true; q.m = solid(w, q.p.positions); } return q.m; };
  ps.forEach((a, i) => { for (const q of ps) if (q.b[3] < a.b[0] && q.m) { drop(q.m); q.m = undefined; }
    for (const c of ps.slice(i + 1)) if (c.b[0] <= a.b[3] && [1, 2].every((k) => a.b[k] <= c.b[k + 3] && c.b[k] <= a.b[k + 3])) { const x = get(a), y = get(c); if (x && y) { const X = x.intersect(y); if (X.volume() > 0.01) for (const q of X.decompose()) { const v = q.volume(), bb = q.boundingBox(); if (v > 1) (globalThis as any).__pegs.push([a.p.name, c.p.name, +v.toFixed(4), ...[0, 1, 2].map((k) => +(bb.max[k] - bb.min[k]).toFixed(3)), ...[0, 1, 2].map((k) => +((bb.max[k] + bb.min[k]) / 2).toFixed(2))]); q.delete(); } X.delete(); } if (x && y) out.push(...overlaps(w, [{ p: a.p, m: x }, { p: c.p, m: y }], o)); } });
  for (const q of ps) if (q.m) drop(q.m);
  return out;
}
const tubesOf = (ps: any[]) => { let n = 0; for (const p of ps) if (/^track|base/.test(p.name) && !p.lego && p.positions.length) { const m = solid(w, p.positions); if (!m) continue; n += m.slice(m.boundingBox().min[2] + 1).toPolygons().filter((r: any) => { const xs = r.map((q: any) => q[0]), ys = r.map((q: any) => q[1]); return [xs, ys].every((v) => { const a = Math.max(...v) - Math.min(...v); return a > 6 && a < 7; }) && r.reduce((s: number, q: any, k: number) => { const t = r[(k + 1) % r.length]; return s + q[0] * t[1] - t[0] * q[1]; }, 0) > 0; }).length; drop(m); } return n; };
const only = process.env.NAMES?.length ? new Set(JSON.parse(readFileSync(process.env.NAMES, 'utf8'))) : undefined, [si, sn] = (process.env.SHARE ?? '0/1').split('/').map(Number);
const names = Object.keys(TEMPLATES).filter((q, k) => k % sn === si && (!only || only.has(q))).filter((q) => (!re || new RegExp(re).test(q)) && !/monorail/i.test(q) && !(TEMPLATES[q].routes ?? []).every((r: any) => r.system === 'monorail'));
for (const name of names) {
  if ((Date.now() - t0) / 1000 > +dl) { console.log('deadline'); process.exit(3); }
  const f = `${out}/${name.replace(/[^\w.°-]+/g, '_')}`;
  if (existsSync(f + '.json')) continue;
  try { mkdirSync(f + '.lock'); } catch { continue; }
  // (one left by a job stopped half way: cleared by next.sh, before it starts)
  const go = () => rmSync(f + '.lock', { recursive: true, force: true });
  clearBuildCache(); const d: any = structuredClone(TEMPLATES[name]); d.options = { ...d.options, ...JSON.parse(opts) };
  (globalThis as any).__grip = []; (globalThis as any).__paths = []; const c0 = process.cpuUsage(); let res: any;
  try {
    const b = buildDesign(w, d), cpu = process.cpuUsage(c0); clearBuildCache();
    if (process.env.DUMP) { const q = f + '.parts'; mkdirSync(q, { recursive: true }); for (const p of b.pieces) if (p.positions.length) writeFileSync(`${q}/${p.name}.f32`, bytes(p.positions)); writeFileSync(q + '/checks.json', JSON.stringify(b.overlay.checkRails)); }
    res = { name, grip: (globalThis as any).__grip, paths: (globalThis as any).__paths, tubes: tubesOf(b.pieces), cpu: Math.round((cpu.user + cpu.system) / 1000), edges: b.pieces.filter((p: any) => !p.lego && p.stl.length).reduce((t: number, p: any) => t + sharedEdges(pos(p.stl)).length, 0), vol: b.info.volume, warnings: b.info.warnings, parts: b.pieces.filter((p: any) => !p.lego).map((p: any) => ({ name: p.name, h: h(h(p.stl) + h(bytes(p.positions))), v: +volOf(p.positions).toFixed(1) })) };
    (globalThis as any).__pegs = []; if (+check) { const c1 = process.cpuUsage(); const oo = { ...OPTION_DEFAULTS, ...d.options }; res.problems = +check === 2 ? pairs(b.pieces, oo) : assembledProblems(w, b.pieces, oo); res.pegs = (globalThis as any).__pegs; res.rail = railFaults(w, b.pieces, b.overlay.checkRails); const c = process.cpuUsage(c1); res.checkCpu = Math.round((c.user + c.system) / 1000); }
  } catch (e) { res = { ...res, name, error: String(e).slice(0, 300) }; }
  // (a worn-out kernel: once more in a new process)
  if (res.error && /memory|kernel|unreachable|Aborted|bounds/i.test(res.error) && !existsSync(f + '.again')) { writeFileSync(f + '.again', ''); go(); process.exit(5); }
  writeFileSync(f + '.json', JSON.stringify(res)); go();
  if (res.error) { console.log(name, res.error); if (/memory|kernel|unreachable|Aborted|bounds/i.test(res.error)) process.exit(5); }
}
console.log('all done');
