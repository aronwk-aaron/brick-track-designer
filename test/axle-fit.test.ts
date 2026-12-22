// The axle-fit bar (design.ts: Test print 12; geom/axlecoupon.ts) and the Axle hole fit setting it finds: one bar, a
// cross-axle hole for each rung, loosest to tightest, lying as it prints; the setting is every axle hole's (cuts' axle
// joints, track ends, monorail ends); a design saved with monorail's old Hole fit keeps its sizes.
import { describe, expect, it } from 'vitest';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { AXLE_LADDER, type Design, type PieceOptions, readDesign, TEMPLATES } from '../src/app/design';
import { AXLE_DEPTH, AXLE_PITCH } from '../src/geom/axlecoupon';
import { kernel } from '../src/geom/kernel';
import { AXLE_T, AXLE_W } from '../src/geom/track';
import { prints, solid } from './assembled.shared';
import { stlPositions } from './assembly.shared';

const NAME = 'Test print 12: axle fit';
const cross = (fit: number) => { const w = AXLE_W + 2 * fit, t = AXLE_T + 2 * fit; return 2 * w * t - t * t; };

describe('axle fit', { timeout: 300000 }, () => {
  it('the bar: one part, a hole for each rung at its size right through, a fit on top of each', async () => {
    const w = await kernel(), b = buildDesign(w, structuredClone(TEMPLATES[NAME]));
    expect(b.info.warnings).toEqual([]);
    expect(b.pieces.map((p) => p.name)).toEqual(['axle-fit-bar']);
    expect(prints(w, b.pieces[0], 256, 256)).toEqual([]);
    // (it lies along y, as its route)
    const m = solid(w, stlPositions(b.pieces[0].stl))!.rotate([0, 0, -90]), bb = m.boundingBox();
    expect(bb.max[0] - bb.min[0]).toBeCloseTo(AXLE_LADDER.length * AXLE_PITCH, 3);
    // (the wall between two holes, and each hole's own cross-section, cut out of the bar's from the front, middle and back)
    for (const y of [0.05, 0.5, 0.95]) {
      const face = m.rotate([90, 0, 0]), f = face.boundingBox(), cs = face.slice(f.min[2] + y * AXLE_DEPTH);
      const holes = cs.toPolygons().map((p) => { let a = 0; p.forEach((q, i) => { const r = p[(i + 1) % p.length]; a += q[0] * r[1] - r[0] * q[1]; }); return { a: a / 2, x: p.reduce((t, q) => t + q[0], 0) / p.length }; }).filter((p) => p.a < 0).sort((p, q) => p.x - q.x);
      expect(holes).toHaveLength(AXLE_LADDER.length);
      holes.forEach((h, k) => expect(-h.a, `hole ${k + 1}`).toBeCloseTo(cross(AXLE_LADDER[k]), 2));
    }
    expect(readDesign(JSON.parse(JSON.stringify(TEMPLATES[NAME]))).kit).toEqual(TEMPLATES[NAME].kit);
    clearBuildCache();
  });
  /** (two tracks side by side, one part: a plain straight is cut with track ends, whatever Parts join with says) */
  const pair = (d: Design): Design => ({ ...d, routes: [d.routes[0], { ...d.routes[0], name: 'B', x: 16 }] });
  it('the setting sizes every axle hole: at cuts, track ends and monorail ends; loose ones still go in', async () => {
    const w = await kernel(), vol = (d: Design, options: Partial<PieceOptions>) => { clearBuildCache(); const b = buildDesign(w, { ...d, options: { ...d.options, ...options } }); expect(b.info.warnings).toEqual([]); return b.info.volume; };
    const st = (system?: 'monorail'): Design => ({ version: 1, gaugeStuds: 4, options: { legoTrack: 'print' }, routes: [{ name: 'A', x: 0, y: 0, heading: 0, ...(system && { system }), segs: [{ kind: 'straight', studs: 32 }] }] });
    const cut: Partial<PieceOptions> = { ballast: 'buddy', splitTrack: 'bed', printBedX: 160, printBedY: 160, joint: 'flataxle' };
    for (const [what, d, more, without] of [
      ['cut', pair(st()), cut, { joint: 'butt' }], ['track ends', st(), { ballast: 'buddy', axleHoles: true }, { axleHoles: false }], ['monorail', st('monorail'), {}, { monoAxleHoles: false }]] as [string, Design, Partial<PieceOptions>, Partial<PieceOptions>][]) {
      const none = vol(d, { ...more, ...without }), [tight, usual, loose] = [0, 0.1, 0.3].map((axleFit) => none - vol(d, { ...more, axleFit }));
      const said = `${what}: holes of ${tight.toFixed(1)}, ${usual.toFixed(1)}, ${loose.toFixed(1)} mm3`;
      expect(tight, said).toBeGreaterThan(50);
      expect(Math.abs(usual / tight - cross(0.1) / cross(0)), said).toBeLessThan(0.08);
      expect(Math.abs(loose / tight - cross(0.3) / cross(0)), said).toBeLessThan(0.15);
    }
    clearBuildCache();
  });
  it('a design saved with monorail\'s old Hole fit: its axle holes\' and its anti-studs\' both; a kit\'s too', () => {
    const d = readDesign({ version: 1, gaugeStuds: 4, routes: [], options: { monoHoleFit: 0.2 }, kit: [{ name: 'k', routes: ['A'], options: { monoHoleFit: 0 } }] });
    expect(d.options).toEqual({ axleFit: 0.2, monoAntistudFit: 0.2 });
    expect(d.kit![0].options).toEqual({ axleFit: 0, monoAntistudFit: 0 });
  });
});
