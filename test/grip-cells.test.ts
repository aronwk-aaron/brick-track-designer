// Grip 'cells': a square cell for each stud under the piece, the rest solid (underside.ts cellGrid). The piece still sits
// flat on a baseplate, its first layer is one web, the nubs are where the anti-stud fit puts them, and a part cut from it
// is still one body.
import { describe, expect, it } from 'vitest';
import { kernel } from '../src/geom/kernel';
import { Scad, T } from '../src/geom/scad';
import { CROSSING_DEFAULTS, crossingPiece } from '../src/geom/crossing';
import { TEMPLATES, toRoutes, type Design, type PieceOptions } from '../src/app/design';
import { routePose } from '../src/route/route';
import { buildScope } from '../src/app/solidcache';
import { buildDesign } from '../src/app/build';
import { cellShape, NUB_FACE } from '../src/geom/underside';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;

/** The piece's volume in the studs of the grid of its first route's start (none: it sits flat), and its slice 0.1 up. */
async function piece(name: string, more: Record<string, unknown> = {}) {
  const w = await kernel(), s = new Scad(w), routes = toRoutes(TEMPLATES[name]);
  return buildScope(() => {
    const m = crossingPiece(s, routes, { ...CROSSING_DEFAULTS, grip: 'cells', antistudFit: 0.06, ...more }); // (at a fit with no tube pressing a stud: tighter, the tubes' grip is meant to)
    const b = m.boundingBox(), z0 = b.min[2], p0 = routePose(routes[0], 0), h = (p0[2] * Math.PI) / 180, studs = [];
    for (let i = -80; i <= 80; i++) for (let j = -80; j <= 80; j++) {
      const lx = 4 + 8 * i, ly = 4 + 8 * j, x = p0[0] + lx * Math.cos(h) - ly * Math.sin(h), y = p0[1] + lx * Math.sin(h) + ly * Math.cos(h);
      if (x < b.min[0] - 4 || x > b.max[0] + 4 || y < b.min[1] - 4 || y > b.max[1] + 4) continue;
      studs.push(T(s.cylinder(1.8, 2.4, 2.4, 32), [x, y, z0]));
    }
    return { inStuds: m.intersect(w.Manifold.union(studs)).volume(), first: (() => { const sl = m.slice(z0 + 0.1), a = sl.decompose().map((c) => c.area()); return Math.max(...a) / sl.area(); })(), bodies: m.decompose().length };
  });
}

describe("underside grip 'cells'", { timeout: 300000 }, () => {
  for (const [name, more] of [
    ['90° crossing', { sleepers: 'bed' }],
    ['22.5° crossing', { sleepers: 'bed' }],
    ['Oval (LEGO R40)', { sleepers: 'bed' }],
    ['Oval (LEGO R40)', { ballast: 'ballast' }],
    ['Oval (LEGO R40)', { ballast: 'buddy' }],
  ] as [string, Record<string, unknown>][])
    it(`${name} ${JSON.stringify(more)}: sits on a baseplate's studs, one body, its first layer joined`, async () => {
      const r = await piece(name, more);
      expect(r.inStuds).toBeLessThan(1e-3);
      expect(r.bodies).toBe(1);
      // (one web: the cells' walls all joined, nearly all the first layer in one piece; the end connectors' pins and the strip
      // past their channel, cut by the clip's socket, stand apart as they always have)
      expect(r.first).toBeGreaterThan(0.9);
    });

  it('the nubs reach to 2.5 mm from the stud at the reference fit (0.06), further out with more anti-stud fit', async () => {
    const s = new Scad(await kernel());
    // (along x through the middle of a side: the nub's face where the cell's hollow starts)
    const reach = (fit: number) => { const b = cellShape(s, fit).intersect(s.w.CrossSection.square([10, 0.2], true)).bounds(); return b.max[0]; };
    expect(reach(0.06)).toBeCloseTo(NUB_FACE, 5);
    expect(reach(0.16)).toBeCloseTo(NUB_FACE + 0.05, 5);
    expect(reach(-0.04)).toBeCloseTo(NUB_FACE - 0.05, 5);
  });

  it('a ballasted curve cut for the print bed: each part one body, on the bed', async () => {
    const w = await kernel();
    const d: Design = { ...TEMPLATES['Oval (LEGO R40)'], options: { ...APP, ...TEMPLATES['Oval (LEGO R40)'].options, legoTrack: 'print', ballast: 'buddy', grip: 'cells', printBedX: 120, printBedY: 120 } };
    const b = buildDesign(w, d);
    const parts = b.pieces.filter((p) => !p.lego && /track/.test(p.name));
    expect(parts.length).toBeGreaterThan(4);
    for (const p of parts) {
      const mesh = new w.Mesh({ numProp: 3, vertProperties: new Float32Array(p.positions), triVerts: new Uint32Array(p.positions.length / 3).map((_, i) => i) }); mesh.merge();
      expect(new w.Manifold(mesh).decompose().length, p.name).toBe(1);
    }
  });
});
