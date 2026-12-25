// gc.mts <root> [regex]: what holds raised track up, in the track below it: cases built, mm3 and where each upper track is held
const [R, re] = process.argv.slice(2);
const { kernel } = await import(R + '/src/geom/kernel.ts'); const { buildDesign, clearBuildCache, gradeAt } = await import(R + '/src/app/build.ts'); const { TEMPLATES, OPTION_DEFAULTS, toRoutes } = await import(R + '/src/app/design.ts'); const { routeLength, routePose } = await import(R + '/src/route/route.ts');
(globalThis as any).APP_DEFAULTS = { ...OPTION_DEFAULTS }; const { solid, drop } = await import(R + '/test/assembled.shared.ts');
const w = await kernel(), st = (studs: number) => [{ kind: 'straight', studs }], T = (x: number, y: number, heading: number, h: number, segs: any) => ({ name: `T${x},${y},${h}`, x, y, heading, ...(h && { monoHeight: h, monoHeightEnd: h }), segs });
const loop = [0, 1].map(() => ({ kind: 'curve', radius: 56, angle: 180 }));
const C: Record<string, any> = {
  helix: TEMPLATES['Helix (R104, two turns)'].routes,
  'over along, both raised': [T(0, 0, 0, 12, st(64)), T(0, 0, 0, 48, st(64))],
  'over along, low one on the baseplate': [T(0, 0, 0, 0, st(64)), T(0, 0, 0, 36, st(64))],
  'over a loop, both raised': [T(0, 0, 0, 12, loop), T(0, 0, 0, 48, loop)],
  ...Object.fromEntries([0, 2, 4, 5, 6, 8].map((d) => [`crossing 90, ${d} along`, [T(0, 0, 0, 48, st(64)), T(24, 32 + d, 90, 12, st(48))]])),
  'crossing 45': [T(0, 0, 0, 48, st(64)), T(20, 12, 45, 12, st(56))],
  'crossing 22.5': [T(0, 0, 0, 48, st(96)), T(18, 8, 22.5, 12, st(88))],
  '8 beside': [T(0, 0, 0, 48, st(48)), T(8, 0, 0, 12, st(48))],
  '11 beside': [T(0, 0, 0, 48, st(48)), T(11, 0, 0, 12, st(48))],
  '4 beside': [T(0, 0, 0, 48, st(48)), T(4, 0, 0, 12, st(48))],
  'crossing 90 over a grade': [T(0, 0, 0, 48, st(64)), { ...T(48, 36, 90, 1, st(96)), monoHeight: 0, monoHeightEnd: 9 }],
};
const O: Record<string, any> = { none: {}, ballast: { ballast: 'ballast' }, apart: { ballast: 'ballast', trackBallast: 'apart' }, buddy: { ballast: 'buddy' }, 'wide left': { ballast: 'ballast', ballastLeftStuds: 3 } };
const box = (v: any) => { const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (let i = 0; i < v.length; i++) { b[i % 3] = Math.min(b[i % 3], v[i]); b[i % 3 + 3] = Math.max(b[i % 3 + 3], v[i]); } return b; };
for (const [c, routes] of Object.entries(C)) for (const [on, opt] of Object.entries(O)) for (const raisedOn of ['printed', 'lego']) {
  const key = `${c} | ${on} | ${raisedOn}`; if (re && !new RegExp(re).test(key)) continue;
  clearBuildCache(); const b = buildDesign(w, { version: 1, gaugeStuds: 4, options: { legoTrack: 'print', raisedOn, ...opt }, routes: structuredClone(routes) } as any);
  const held = b.pieces.filter((p: any) => /support/.test(p.name)).map((p: any) => ({ n: p.name, v: p.positions })); const rb = b.pieces.find((p: any) => p.name === 'risers-bought'); if (rb) for (let i = 0; i < rb.positions.length; i += 108) held.push({ n: 'lego', v: rb.positions.slice(i, i + 108) });
  const track = b.pieces.filter((p: any) => p.positions.length && !/support|risers/.test(p.name)).map((p: any) => ({ p, b: box(p.positions), m: solid(w, p.positions) }));
  let vol = 0, n = 0; const w1: string[] = [], at: any[] = [];
  for (const h of held) { const hb = box(h.v), m = solid(w, h.v); at.push({ c: [(hb[0] + hb[3]) / 2, (hb[1] + hb[4]) / 2], z: hb[5], hb, v: h.v }); if (!m) { console.log('unsolid', h.n); continue; }
    for (const t of track) if (t.m && [0, 1, 2].every((k) => t.b[k] < hb[k + 3] && hb[k] < t.b[k + 3])) { const x = m.intersect(t.m); const v = x.volume(); if (v > 0.5 && !(/support|lego/.test(h.n) && t.p.lift && v <= 64 * 32 * Math.abs(t.p.lift.slope) + 3.5 && x.boundingBox().max[2] > hb[5] - 2.5)) { vol += v; n++; if (w1.length < 2) w1.push(`${h.n} in ${t.p.name} ${v.toFixed(1)} at ${x.boundingBox().min.map((q: number) => q.toFixed(1))}..${x.boundingBox().max.map((q: number) => q.toFixed(1))}`); } drop(x); } drop(m); }
  // (each raised track: where along it something reaches it from below, and the longest way between two such places or an end)
  const gaps = toRoutes({ version: 1, gaugeStuds: 4, routes } as any).map((rt: any, i: number) => { const r = routes[i], L = routeLength(rt), bal = opt.ballast ? (opt.ballast === 'buddy' ? 6.4 : 3.2) : 0; if (!r.monoHeight && !r.monoHeightEnd) return 'on the baseplate'; const ss: number[] = []; for (let s = 0; s <= L; s += 4) { const p = routePose(rt, s), z = gradeAt(r, L, s) - bal; if (at.some((q) => q.hb[0] <= p[0] && q.hb[3] >= p[0] && q.hb[1] <= p[1] && q.hb[4] >= p[1] && Math.hypot(q.c[0] - p[0], q.c[1] - p[1]) < 6 && (() => { for (let k = 2; k < q.v.length; k += 3) if (Math.abs(q.v[k] - z) < 1.2) return true; return false; })())) ss.push(s); } const mid: number[] = []; for (const s of ss) { const l = mid[mid.length - 1]; if (l === undefined || s - l > 14) mid.push(s); } let g = 0; mid.forEach((s, k) => { if (k) g = Math.max(g, s - mid[k - 1]); }); return `${mid.length} places, up to ${g} apart`; });
  const ww = [...new Set(b.pieces.filter((p: any) => /track-support/.test(p.name)).map((p: any) => { const pb = box(new Float32Array(new Float32Array(p.positions))); return Math.max(pb[3] - pb[0], pb[4] - pb[1]).toFixed(1); }))];
  console.log(`${key}: ${vol.toFixed(0)} mm3 in ${n} (${b.pieces.filter((p: any) => /track-support/.test(p.name)).length} printed); ${gaps.join(' / ')}; ${b.info.warnings.filter((q: string) => /hold it up/.test(q)).map((q: string) => q.slice(0, 40)).join()} ${w1.join('; ')}`);
  for (const t of track) if (t.m) drop(t.m);
}
