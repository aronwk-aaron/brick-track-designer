// f4.mts <root> : test prints on ballast: overlaps between coupons, and the size laid out; Test print 10 at several layouts
const [R, re] = process.argv.slice(2);
const { kernel } = await import(R + '/src/geom/kernel.ts'); const { buildDesign, clearBuildCache } = await import(R + '/src/app/build.ts'); const { TEMPLATES, OPTION_DEFAULTS } = await import(R + '/src/app/design.ts');
(globalThis as any).APP_DEFAULTS = { ...OPTION_DEFAULTS }; const { solid, drop } = await import(R + '/test/assembled.shared.ts');
const w = await kernel();
for (const n of Object.keys(TEMPLATES).filter((q) => /^Test print/.test(q) && new RegExp(re ?? '.').test(q))) for (const [on, o] of Object.entries({ none: {}, ballast: { ballast: 'ballast' }, apart: { ballast: 'ballast', trackBallast: 'apart' }, buddy: { ballast: 'buddy' }, 'buddy apart': { ballast: 'buddy', trackBallast: 'apart' } })) {
  if (!TEMPLATES[n].kit || /9:|11:|12:/.test(n)) continue;
  clearBuildCache(); const d: any = structuredClone(TEMPLATES[n]); d.options = { ...d.options, ...o }; const b = buildDesign(w, d), ps = b.pieces.filter((p: any) => p.positions.length).map((p: any) => ({ p, m: solid(w, p.positions) })).filter((p: any) => p.m); let v = 0, k = 0; const s: string[] = [];
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) if (ps[i].p.kit !== ps[j].p.kit) { const x = ps[i].m.intersect(ps[j].m), q = x.volume(); drop(x); if (q > 0.01) { v += q; k++; if (s.length < 2) s.push(`${ps[i].p.name}/${ps[j].p.name} ${q.toFixed(1)}`); } }
  const mn = [1e9, 1e9], mx = [-1e9, -1e9]; for (const p of b.pieces) for (const A of [p.positions, p.supports ?? []]) for (let i = 0; i < A.length; i += 3) for (let c = 0; c < 2; c++) { mn[c] = Math.min(mn[c], A[i + c]); mx[c] = Math.max(mx[c], A[i + c]); }
  console.log(`${n} | ${on}: ${v.toFixed(1)} mm3 in ${k}; ${(mx[0] - mn[0]).toFixed(1)} x ${(mx[1] - mn[1]).toFixed(1)}; ${s.join(', ')}`); for (const p of ps) drop(p.m);
}
