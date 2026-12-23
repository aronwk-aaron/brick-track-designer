// A part's copy, and its file, are the part: none of it lost, to a cubic millimetre. The kernel, reading a mesh in,
// could take a wedge off a part where skins of it lie flat back to back (geom/folds.ts): 65 of the templates had a copy
// that lost more than 1 mm3, and most of those went on into the exported file, off the sides of rails and out of beds
// (the worst 3 mm thick). Here the ones that lost most, and some whose copies went wrong another way each.
import { describe, expect, it } from 'vitest';
import { bodyCount, flat, kernel, setCopyCheck } from '../src/geom/kernel';
import { unfold } from '../src/geom/folds';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { OPTION_DEFAULTS, type PieceOptions, TEMPLATES } from '../src/app/design';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;
/** (mm3) */
const LOST = 1;
const NAMES = ['Narrow-gauge crossing 45° right over two standard tracks', 'Yard R40, four tracks, right', 'Curved switch R104 90° left', 'Curved switch R40 90° right', 'Wye switch', 'Switch R56 left with its turnout curve', 'Double pass-through crossover R40, left', 'Banked curve', 'T-junction R40 and R56', 'Rails edited by hand'];
const volumeOf = (P: ArrayLike<number>) => { let v = 0; for (let i = 0; i < P.length; i += 9) v += P[i] * (P[i + 4] * P[i + 8] - P[i + 5] * P[i + 7]) - P[i + 1] * (P[i + 3] * P[i + 8] - P[i + 5] * P[i + 6]) + P[i + 2] * (P[i + 3] * P[i + 7] - P[i + 4] * P[i + 6]); return v / 6; };

describe('a part\'s copy and its file keep all of it', { timeout: 600000 }, () => {
  it('a sheet of no thickness hanging on a box, in the plane of its top, is taken out of its mesh, and nothing else', async () => {
    const w = await kernel(), g = w.Manifold.cube([10, 10, 10]).getMesh(), v = [...g.vertProperties], t = [...g.triVerts], n = v.length / 3;
    // (a side along the top: opened, and the sheet put in, out to a corner of its own past it)
    const top = (i: number) => v[3 * i + 2] === 10, h = t.findIndex((a, i) => { const b = t[i % 3 === 2 ? i - 2 : i + 1]; return top(a) && top(b) && v[3 * a] === 10 && v[3 * b] === 10; });
    const a = t[h], b = t[h % 3 === 2 ? h - 2 : h + 1];
    v.push(14, 5, 10); t.push(b, a, n, a, b, n);
    const out = unfold(Float32Array.from(v), Uint32Array.from(t), 1e-5, w.triangulate as Parameters<typeof unfold>[3])!;
    expect(out.length).toBe(g.triVerts.length);
    expect([...out]).not.toContain(n);
    const m = new w.Manifold(new w.Mesh({ numProp: 3, vertProperties: Float32Array.from(v), triVerts: out }));
    expect(m.volume()).toBeCloseTo(1000, 6);
    // (and a mesh with none has nothing done to it)
    expect(unfold(g.vertProperties, g.triVerts, 1e-5, w.triangulate as Parameters<typeof unfold>[3])).toBeUndefined();
    expect(bodyCount(flat(w, m))).toBe(1);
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
