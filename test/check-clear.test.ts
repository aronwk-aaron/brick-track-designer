// A check rail never runs over or into a set of points' moving parts: it stops CHECK_CLEAR (1 mm) short of the blades
// wherever they swing (geom/crossing.ts checkRails, cut back from the ends). Found: the R104 double slips' crossing check
// rails ran up to their next points' blades, 0.7 mm2 of rail within a millimetre of them.
// Looked at in plan: the track's rails at their webs' height in a band along each check rail the build drew, against
// each blade turned across its swing (and each slider slid across its travel), grown by the clearance.
import { describe, expect, it } from 'vitest';
import { arena, kernel } from '../src/geom/kernel';
import { buildDesign, clearBuildCache, type Piece } from '../src/app/build';
import { OPTION_DEFAULTS, type PieceOptions, TEMPLATES } from '../src/app/design';
import { railFaults, solid, unheldRuns } from './assembled.shared';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;
const CLEAR = 1;

describe('check rails stop short of the points\' moving parts', { timeout: 600000 }, () => {
  for (const name of ['Double slip R104 left', 'Double slip R104 right', 'Double slip R40 45°', 'Single slip R40 45°']) it(name, async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const w = await kernel();
      clearBuildCache();
      const b = buildDesign(w, structuredClone(TEMPLATES[name])), W = w.CrossSection;
      const rails = W.union(b.pieces.filter((p) => !p.lego && !p.turn && !p.slide && !p.hinge && /track|base/.test(p.name)).map((p) => solid(w, p.positions)!.slice(6.5)));
      const moving = b.pieces.filter((p) => p.turn?.swing || p.slide).map((p) => {
        const m = solid(w, p.positions)!, steps = p.turn?.swing ? [0, 0.25, 0.5, 0.75, 1] : [0, 0.5, 1];
        return { name: p.name, cs: W.union(steps.map((f) => (p.turn?.swing ? m.translate([-p.turn.at[0], -p.turn.at[1], 0]).rotate([0, 0, p.turn.swing * f]).translate([p.turn.at[0], p.turn.at[1], 0])
          : m.translate([p.slide!.dir[0] * p.slide!.by * f, p.slide!.dir[1] * p.slide!.by * f, 0])).project())).offset(CLEAR, 'Round', 2, 16) };
      });
      const bad: string[] = [];
      for (const line of b.overlay.checkRails) {
        const band = W.union(line.slice(1).flatMap((q, j) => { const a = line[j], L = Math.hypot(q[0] - a[0], q[1] - a[1]); return L < 1e-6 ? [] : [W.square([L + 6, 5.2]).translate([-3, -2.6]).rotate((Math.atan2(q[1] - a[1], q[0] - a[0]) * 180) / Math.PI).translate(a)]; })).intersect(rails);
        for (const mv of moving) { const a = band.intersect(mv.cs).area(); if (a > 0.05) bad.push(`the check rail from ${line[0].map((v) => v.toFixed(0))} is within ${CLEAR} mm of ${mv.name}: ${a.toFixed(2)} mm2`); }
      }
      expect(bad).toEqual([]);
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
});

// The check that every check rail has bed under it (assembled.shared.ts railFaults, 8): how long a stretch without is,
// measured to a thousandth of a millimetre, not counted in the steps its line is drawn in. A gap of 24 mm, the limit, is
// let by; a hair more is found. (That the templates' own are held: assembled-*.test.ts, on what's built.)
type Pt = [number, number];
const box = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
/** A line from a to b in steps of about 1 mm, as the build gives a check rail's. */
const line = (a: Pt, b: Pt): Pt[] => { const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])); return Array.from({ length: n + 1 }, (_, k): Pt => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); };

describe('check rails with no bed under them', () => {
  it('a stretch is as long as it is, wherever the line\'s points fall', () => {
    const rail = [box(-0.5, -40, 0.5, 40)];
    for (const gap of [16, 23.9, 24, 24.02, 24.352]) for (const off of [0, 0.3, 0.77]) {
      const bed = [box(-30, -40, 30, off), box(-30, off + gap, 30, 40)];
      const runs = unheldRuns(line([0, -5], [0, 28.7]), rail, bed);
      expect(runs).toHaveLength(1);
      expect(runs[0].long, `${gap} from ${off}`).toBeCloseTo(gap, 6);
    }
    // (held once along it, and past its end; a sliver of bed holds nothing)
    expect(unheldRuns(line([0, 0], [0, 40]), rail, [box(-5, 10, 5, 14)]).map((r) => +r.long.toFixed(6))).toEqual([10, 26]);
    expect(unheldRuns(line([0, 0], [0, 40]), rail, [box(-5, 10, 5, 10.5)]).map((r) => +r.long.toFixed(6))).toEqual([40]);
  });
  it('a part\'s: none over a gap of 24 mm, on the slant too; one over a hair more', async () => {
    const w = await kernel();
    /** two sleepers gap apart, a check rail from one to the other, turned by deg */
    const part = (gap: number, deg: number) => arena(w, () => {
      const C = w.Manifold.cube, m = w.Manifold.union([C([64, 16, 3.2]).translate([-32, -16, 0]), C([64, 16, 3.2]).translate([-32, gap, 0]), C([1, gap + 6, 6.5]).translate([14.75, -3, 3.1])]).rotate([0, 0, deg]).translate([-143.2497, 288.0013, 0]);
      const g = m.getMesh(), P = new Float32Array(g.triVerts.length * 3);
      g.triVerts.forEach((v, k) => { for (let j = 0; j < 3; j++) P[3 * k + j] = g.vertProperties[v * g.numProp + j]; });
      const a = (deg * Math.PI) / 180, at = (y: number): Pt => [-143.2497 + 15.25 * Math.cos(a) - y * Math.sin(a), 288.0013 + 15.25 * Math.sin(a) + y * Math.cos(a)];
      return { p: { name: 'track1', color: 0, positions: P, stl: new Uint8Array() } as Piece, checks: [line(at(-3), at(gap + 3))] };
    }, () => []);
    const faults = (gap: number, deg: number) => { const { p, checks } = part(gap, deg); return railFaults(w, [p], checks); };
    for (const deg of [0, 22.5, 41]) {
      expect(faults(24, deg), `24 mm, ${deg}`).toEqual([]);
      expect(faults(24.01, deg), `24.01 mm, ${deg}`).toEqual([expect.stringMatching(/^track1's check rail has no bed under it for 24\.01\d mm/)]);
    }
  });
});
