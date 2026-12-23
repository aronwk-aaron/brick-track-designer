// A part's copy, and its file, are the part: none of it lost, to a cubic millimetre. The kernel, reading a mesh in,
// could take a wedge off a part where skins of it lie flat back to back (geom/folds.ts): 65 of the templates had a copy
// that lost more than 1 mm3, and most of those went on into the exported file, off the sides of rails and out of beds
// (the worst 3 mm thick). Here the ones that lost most, and some whose copies went wrong another way each.
import { describe, expect, it } from 'vitest';
import { kernel, setCopyCheck } from '../src/geom/kernel';
import { blunt, unfold, unneedle } from '../src/geom/folds';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { OPTION_DEFAULTS, type PieceOptions, TEMPLATES } from '../src/app/design';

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
    // (opened instead: the sheet a few thousandths thick, the box as it was)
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
