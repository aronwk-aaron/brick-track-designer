// A part's copy, and its file, are the part: none of it lost, to a cubic millimetre. The kernel, reading a mesh in,
// could take a wedge off a part where skins of it lie flat back to back (geom/folds.ts): 65 of the templates had a copy
// that lost more than 1 mm3, and most of those went on into the exported file, off the sides of rails and out of beds
// (the worst 3 mm thick). Here the ones that lost most, and some whose copies went wrong another way each.
import { describe, expect, it } from 'vitest';
import { kernel, setCopyCheck } from '../src/geom/kernel';
import { blunt, unfold, unneedle } from '../src/geom/folds';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { OPTION_DEFAULTS, type PieceOptions, TEMPLATES } from '../src/app/design';
import { skewMeets } from '../src/geom/crossing';
import type { Route } from '../src/route/route';
import { solid } from './assembled.shared';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;
/** (mm3) */
const LOST = 1;
const NAMES = ['Narrow-gauge crossing 45° right over two standard tracks', 'Yard R40, four tracks, right', 'Curved switch R104 90° left', 'Curved switch R40 90° right', 'Wye switch', 'Switch R56 left with its turnout curve', 'Double pass-through crossover R40, left', 'Banked curve', 'T-junction R40 and R56', 'Rails edited by hand'];
const volumeOf = (P: ArrayLike<number>) => { let v = 0; for (let i = 0; i < P.length; i += 9) v += P[i] * (P[i + 4] * P[i + 8] - P[i + 5] * P[i + 7]) - P[i + 1] * (P[i + 3] * P[i + 8] - P[i + 5] * P[i + 6]) + P[i + 2] * (P[i + 3] * P[i + 7] - P[i + 4] * P[i + 6]); return v / 6; };

describe('a part\'s copy and its file keep all of it', { timeout: 600000 }, () => {
  it('a sheet of no thickness hanging on a box, in the plane of its top, is taken out of its mesh, and nothing else', async () => {
    const w = await kernel(), tri = w.triangulate as Parameters<typeof unfold>[3];
    // (the box end on: up its side, out along the sheet and back, over its top; drawn 10 long)
    const end = [[0, 0], [10, 0], [10, 10], [14, 10], [10, 10], [0, 10]], n = end.length;
    const v = Float32Array.from([0, 10].flatMap((y) => end.flatMap(([x, z]) => [x, y, z])));
    const near = [[0, 1, 2], [0, 2, 5], [2, 3, 4], [2, 4, 5]], t = Uint32Array.from([...near.flat(), ...near.flatMap(([a, b, c]) => [a + n, c + n, b + n]), ...end.flatMap((_, k) => { const q = (k + 1) % n; return [k, k + n, q, q, k + n, q + n]; })]);
    const out = unfold(v, t, 1e-5, tri)!, m = new w.Manifold(new w.Mesh({ numProp: 3, vertProperties: v, triVerts: out }));
    expect(m.volume()).toBeCloseTo(1000, 6);
    expect(Math.max(...[...out].map((i) => v[3 * i]))).toBe(10);
    // (undone instead: the box as it was, to a hair)
    const b = blunt(v, t, 1e-5)!, o = new w.Manifold(new w.Mesh({ numProp: 3, vertProperties: b.v, triVerts: b.tris }));
    expect(Math.abs(o.volume() - 1000)).toBeLessThan(0.2);
    // (and a mesh with none has nothing done to it)
    const g = w.Manifold.cube([10, 10, 10]).getMesh();
    expect(unfold(g.vertProperties, g.triVerts, 1e-5, tri)).toBeUndefined();
    expect(blunt(g.vertProperties as Float32Array<ArrayBuffer>, g.triVerts, 1e-5)).toBeUndefined();
    expect(unneedle(g.vertProperties as Float32Array<ArrayBuffer>, g.triVerts, 1e-5).tris.length).toBe(g.triVerts.length);
  });
  for (const name of NAMES) it(`${name}: no copy of a part, nor any part's file, more than ${LOST} mm3 off it`, async () => {
    const saved = { ...OPTION_DEFAULTS }, copies: number[] = [];
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const w = await kernel();
      clearBuildCache(); setCopyCheck(copies);
      const b = buildDesign(w, structuredClone(TEMPLATES[name]));
      expect(copies.length).toBeGreaterThan(0);
      expect(copies.filter((d) => Math.abs(d) > LOST)).toEqual([]);
      // (the build's own sum of its parts, worked out on the solids, against their files' triangles)
      const files = b.pieces.filter((p) => !p.lego).reduce((sum, p) => sum + volumeOf(p.positions) + (p.supports ? volumeOf(p.supports) : 0), 0);
      expect(Math.abs(files - b.info.volume), `files ${files.toFixed(2)}, parts ${b.info.volume.toFixed(2)}`).toBeLessThan(LOST);
    } finally { setCopyCheck(undefined); Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
});

// Two tracks drawn end to end inside one part, a hair off the axes ('Double turnout R56 and R40': two straights at 0.001
// degrees to it): on ballast their beds and ballast met face to face with a rounding between them, a sheet of no
// thickness across the part's file (two of them, 68 mm wide, on the right hand on the buddy layer), and the file read back
// as a solid 41 to 53 mm3 off. One runs on into the other now (geom/crossing.ts skewMeets).
describe('two tracks that meet end to end inside a part', { timeout: 900000 }, () => {
  it('one of two ends that meet a hair off square runs on; none square to the axes or well off it, nor where one starts at the other\'s end', () => {
    const at = (id: string, x: number, y: number, h: number): Route => ({ id, start: [x, y, h], segments: [{ kind: 'straight', length: 80 }] });
    const pair = (h: number, back: boolean) => { const r = (h * Math.PI) / 180, on = back ? 160 : 80; return [at('a', 0, 0, h), at('b', -Math.sin(r) * on, Math.cos(r) * on, h + (back ? 180 : 0))]; };
    expect([...skewMeets(pair(0.001071, true))]).toEqual([0]);
    expect([...skewMeets(pair(90.001071, true))]).toEqual([0]);
    expect([...skewMeets(pair(0, true))]).toEqual([]);
    expect([...skewMeets(pair(0.001071, false))]).toEqual([]);
    // (without ballast, where one starts at the other's end too)
    expect([...skewMeets(pair(0.001071, false), true)]).toEqual([0]);
    expect([...skewMeets(pair(0, false), true)]).toEqual([]);
    expect([...skewMeets(pair(45, false), true)]).toEqual([]);
    expect([...skewMeets(pair(45, true))]).toEqual([]);
    expect([...skewMeets([at('a', 0, 0, 0.001071), at('b', 0, 0, 0.001071)])]).toEqual([]);
  });
  // (the two worst of the four: the other hand of each had the same, less of it)
  for (const [hand, ballast] of [['left', 'ballast'], ['right', 'buddy']] as const) it(`Double turnout R56 and R40, ${hand}, on ${ballast}: each part's one solid, and read back as it is`, async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const w = await kernel(), d = structuredClone(TEMPLATES[`Double turnout R56 and R40, ${hand}`]);
      clearBuildCache();
      d.options = { ...d.options, ballast };
      let tubes = 0;
      for (const p of buildDesign(w, d).pieces.filter((q) => /^track/.test(q.name))) {
        const m = solid(w, p.positions)!, thin = m.decompose().filter((q) => { const b = q.boundingBox(); return q.volume() < 0.1 && Math.max(...[0, 1, 2].map((k) => b.max[k] - b.min[k])) > 5; });
        expect(thin.length, `${p.name}'s sheets`).toBe(0);
        expect(Math.abs(m.volume() - volumeOf(p.positions)), `${p.name} read back (mm3 off)`).toBeLessThan(1);
        // (the anti-stud tubes under it: the hollow's outlines 6 to 7 across, the solid inside them)
        tubes += m.slice(m.boundingBox().min[2] + 1).toPolygons().filter((r) => { const xs = r.map((q) => q[0]), ys = r.map((q) => q[1]), across = [xs, ys].map((v) => Math.max(...v) - Math.min(...v)); return across.every((v) => v > 6 && v < 7) && r.reduce((s, q, k) => { const n = r[(k + 1) % r.length]; return s + q[0] * n[1] - n[0] * q[1]; }, 0) > 0; }).length;
      }
      // (52 of them, along the cut edges of four parts, were loose rings and left out: a rounding off the roof, underside.ts edgeGrip)
      if (ballast === 'ballast') expect(tubes, 'anti-stud tubes').toBeGreaterThanOrEqual(856);
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
});
