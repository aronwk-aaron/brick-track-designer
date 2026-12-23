// A long tie isn't made longer away from the track beside it, whichever way that track is drawn (geom/crossing.ts
// longTie). Found: on the double turnout of R104 and R120 and its T-junction, a straight's sleepers were made longer away
// from the curve beside it, which is drawn the other way, and stood in the next part's: 480 to 727 mm3.
import { describe, expect, it } from 'vitest';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { OPTION_DEFAULTS, type PieceOptions, TEMPLATES, toRoutes } from '../src/app/design';
import { CROSSING_DEFAULTS, crossingPiece } from '../src/geom/crossing';
import { arena, kernel } from '../src/geom/kernel';
import { Scad } from '../src/geom/scad';
import { drop, overlaps, parts } from './assembled.shared';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;

describe('long ties and the tracks beside them', { timeout: 900000 }, () => {
  it('beside a track drawn the same way or the other way, no sleeper runs out on the free side', async () => {
    const w = await kernel(), sc = new Scad(w);
    // (a straight and one leaning out from it at 10 degrees, their long ties across both)
    const build = (back: boolean) => {
      const a = (10 * Math.PI) / 180, L = 32, x = 6, B = back ? { name: 'B', x: x + L * Math.sin(a), y: L * Math.cos(a), heading: 170, segs: [{ kind: 'straight' as const, studs: L }] } : { name: 'B', x, y: 0, heading: -10, segs: [{ kind: 'straight' as const, studs: L }] };
      const rts = toRoutes({ version: 1, gaugeStuds: 4, routes: [{ name: 'A', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 32 }] }, B] });
      const m = crossingPiece(sc, rts, { ...CROSSING_DEFAULTS, sleepers: 'sleepers', supports: false }).slice(2.6), b = m.bounds();
      return { area: m.area(), left: b.min[0], right: b.max[0] };
    };
    const one = build(false), other = build(true);
    // (nothing of either sleeper out on the straight's free side: its own end's 32 mm)
    expect(one.left).toBeCloseTo(-32, 1);
    expect(other.left).toBeCloseTo(-32, 1);
    // (and the track beside has sleepers under it either way, out to its own ends)
    expect(other.right).toBeCloseTo(one.right, 0);
    expect(other.area).toBeGreaterThan(0.7 * one.area);
  });
  for (const name of ['Double turnout R104 and R120, right', 'T-junction R104 and R120']) it(`${name}: no sleeper of one part in another's`, async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const w = await kernel(), d = structuredClone(TEMPLATES[name]), o = { ...APP, ...d.options };
      clearBuildCache();
      const b = buildDesign(w, d);
      clearBuildCache();
      const ps = parts(w, b.pieces.filter((p) => /^track|-base/.test(p.name))).parts;
      try {
        const found = arena(w, () => overlaps(w, ps, o), () => []);
        // (a sleeper's end in another's is hundreds of mm3; these templates have a few corners and joints up to some tens
        // yet, each a fault of its own: said, not checked here)
        if (found.length) console.warn(`${name}: ${found.join('; ')}`);
        expect(found.filter((q) => Number(/overlap: ([\d.]+) mm3/.exec(q)![1]) > 100)).toEqual([]);
      } finally { for (const q of ps) drop(q.m); }
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
});
