// The parts' files are the solids as built: read as a slicer reads them (corners the same where exactly the same),
// each is closed, has no triangle without area, and holds what the part is and its breakaway supports, no more.
import { describe, expect, it } from 'vitest';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { OPTION_DEFAULTS, type PieceOptions, TEMPLATES } from '../src/app/design';
import { kernel } from '../src/geom/kernel';
import { stlBytes } from '../src/geom/stl';
import { sharedEdges, stlPositions } from './assembly.shared';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;
/** The volume inside a triangle soup (9 numbers a triangle). */
const vol = (v: ArrayLike<number>) => {
  let s = 0;
  for (let i = 0; i + 9 <= v.length; i += 9)
    s += (v[i] * (v[i + 4] * v[i + 8] - v[i + 5] * v[i + 7]) - v[i + 1] * (v[i + 3] * v[i + 8] - v[i + 5] * v[i + 6]) + v[i + 2] * (v[i + 3] * v[i + 7] - v[i + 4] * v[i + 6])) / 6;
  return s;
};

describe('the parts\' files', { timeout: 300000 }, () => {
  // (what the templates' files are counted for (assembled.shared.ts EDGES): two solids that only touch along a line)
  it('an edge shared by four triangles is found: two boxes touching along an edge have one, a box none', async () => {
    const w = await kernel(), soup = (m: InstanceType<typeof w.Manifold>) => { const g = m.getMesh(), out: number[] = []; for (const v of g.triVerts) out.push(g.vertProperties[v * g.numProp], g.vertProperties[v * g.numProp + 1], g.vertProperties[v * g.numProp + 2]); return out; };
    const a = w.Manifold.cube([2, 2, 2]), b = w.Manifold.cube([2, 2, 2]).translate([2, 2, 0]), both = a.add(b);
    expect(sharedEdges(soup(a))).toEqual([]);
    const e = sharedEdges(soup(both));
    expect(e).toHaveLength(1);
    expect(e[0].map((q) => q.join()).sort()).toEqual(['2,2,0', '2,2,2']);
    for (const m of [a, b, both]) m.delete();
  });
  // (the modular triple crossover: a blade's rail and its plate end at one corner, a rounding apart (two edges on each of two
  // blades); the rim put on a cut part and the wall it carries on, 0.00007 mm (one, on a track part))
  it('a slit its single precision shuts leaves no edge shared by four triangles; what only touches is left as it is', () => {
    // (a box 10 mm a side, 300 mm out: corner 0 at (300, 300, 0))
    const at: number[][] = [], box: number[][] = [];
    for (let i = 0; i < 8; i++) at.push([300 + 10 * (i & 1), 300 + 10 * ((i >> 1) & 1), 10 * (i >> 2)]);
    for (const [a, b, c, d] of [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]) box.push([a, b, c], [a, c, d]);
    const file = (v: number[][], t: number[][]) => stlPositions(stlBytes({ numProp: 3, vertProperties: Float32Array.from(v.flat()), triVerts: Uint32Array.from(t.flat()) }));
    const soup = (v: number[][], t: number[][]) => t.flat().flatMap((i) => v[i].map(Math.fround)), plain = file(at, box);
    expect(Array.from(plain)).toEqual(soup(at, box));
    // (up the edge from corner 0 to 4, two triangles back to back, no wider than the edge)
    const v1 = [...at, [300, 300, 4]], slit = [...box, [0, 4, 8], [4, 0, 8]];
    expect(sharedEdges(soup(v1, slit))).toHaveLength(1);
    expect(Array.from(file(v1, slit))).toEqual(Array.from(plain));
    // (corner 0 twice, d apart up that edge: on the edge, and in the middle of the bottom's triangle)
    const twice = (d: number) => {
      const v = [...at, [300, 300, d], [300, 300, d]], t = box.flatMap((c) => {
        if (c.join() === '0,2,3') return [[0, 2, 9], [2, 3, 9], [3, 0, 9]];
        const k = c.findIndex((i, j) => [i, c[(j + 1) % 3]].sort().join() === '0,4');
        if (k < 0) return [c];
        const [a, b, o] = [c[k], c[(k + 1) % 3], c[(k + 2) % 3]];
        return [[a, 8, o], [8, b, o]];
      });
      return [v, t] as const;
    };
    const near = twice(5e-5), far = twice(1e-3);
    expect(sharedEdges(soup(...near))).toHaveLength(1);
    const mended = file(...near);
    expect(sharedEdges(mended)).toEqual([]);
    expect(mended).toHaveLength(plain.length);
    expect(vol(mended)).toBeCloseTo(1000, 1);
    // (a step that can be printed, or two corners a real distance apart: as made)
    expect(Array.from(file(...far))).toEqual(soup(...far));
  });
  it('the 45° double slip, track only: each file closed, no triangle without area, the part and its supports', async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      clearBuildCache();
      const b = buildDesign(await kernel(), structuredClone(TEMPLATES['Double slip (45°, R40)']));
      for (const p of b.pieces.filter((q) => q.stl.length)) {
        const dv = new DataView(p.stl.buffer, p.stl.byteOffset, p.stl.byteLength), n = dv.getUint32(80, true);
        const ids = new Map<string, number>(), tris: number[] = [], xs: number[] = [];
        for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) {
          const o = 84 + t * 50 + 12 + k * 12, q = [dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true)], key = q.join(',');
          let id = ids.get(key);
          if (id === undefined) { id = ids.size; ids.set(key, id); }
          tris.push(id); xs.push(...q);
        }
        const edges = new Map<string, number>();
        let degenerate = 0;
        for (let t = 0; t < tris.length; t += 3) {
          const [a, c, d] = [tris[t], tris[t + 1], tris[t + 2]];
          if (a === c || c === d || d === a) degenerate++;
          for (const [i, j] of [[a, c], [c, d], [d, a]]) edges.set(`${i},${j}`, (edges.get(`${i},${j}`) ?? 0) + 1);
        }
        const open = [...edges].filter(([k, c]) => { const [i, j] = k.split(','); return (edges.get(`${j},${i}`) ?? 0) !== c; }).length;
        expect([p.name, degenerate, open]).toEqual([p.name, 0, 0]);
        // (the file moved onto the bed: its volume the part's as built, and its breakaway supports')
        expect(vol(xs)).toBeCloseTo(vol(p.positions) + (p.supports ? vol(p.supports) : 0), 1);
      }
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
});
