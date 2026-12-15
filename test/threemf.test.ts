// The 3MF for a slicer (threemf.ts, exports.ts sliceDownload): one object per part, each whole (its triangles and
// corners as its STL's), lying on the bed, none overlapping another.
import { describe, expect, it } from 'vitest';
import { PLATE_GAP, packBeds, threeMf } from '../src/geom/threemf';
import { unzip } from '../src/geom/unzip';
import { sliceDownload, threeMfDownload } from '../src/app/exports';

/** A box's binary STL: w × d × h mm, its corner at (x, y, z). */
function boxStl(w: number, d: number, h: number, x = 0, y = 0, z = 0): Uint8Array {
  const c = [[0, 0, 0], [w, 0, 0], [w, d, 0], [0, d, 0], [0, 0, h], [w, 0, h], [w, d, h], [0, d, h]].map(([a, b, e]) => [a + x, b + y, e + z]);
  const tris = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  const dv = new DataView(new ArrayBuffer(84 + tris.length * 50));
  dv.setUint32(80, tris.length, true);
  tris.forEach((t, i) => t.forEach((v, k) => c[v].forEach((q, j) => dv.setFloat32(84 + i * 50 + 12 + k * 12 + j * 4, q, true))));
  return new Uint8Array(dv.buffer);
}

/** The model's objects: name, corners, triangle count. */
function objects(f: Uint8Array) {
  const files = unzip(f);
  expect([...files.keys()].sort()).toEqual(['3D/3dmodel.model', '[Content_Types].xml', '_rels/.rels']);
  const xml = new TextDecoder().decode(files.get('3D/3dmodel.model'));
  return [...xml.matchAll(/<object id="(\d+)" name="([^"]*)"[^>]*>(.*?)<\/object>/g)].map((m) => ({
    name: m[2],
    verts: [...m[3].matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"\/>/g)].map((v) => [+v[1], +v[2], +v[3]]),
    tris: [...m[3].matchAll(/<triangle /g)].length,
    item: xml.includes(`<item objectid="${m[1]}"/>`),
  }));
}

describe('3MF for a slicer', () => {
  it('has each part whole, on the bed, none overlapping', () => {
    const parts = [{ name: 'a', stl: boxStl(100, 40, 8, -50, -20, 3) }, { name: 'b&c', stl: boxStl(180, 30, 10) }, { name: 'd', stl: boxStl(20, 20, 5) }];
    const os = objects(threeMf(parts));
    expect(os.map((o) => o.name)).toEqual(['a', 'b&amp;c', 'd']); // (escaped in the XML)
    const boxes = os.map((o) => {
      expect(o.item).toBe(true);
      expect(o.tris).toBe(12);
      expect(o.verts.length).toBe(8); // (corners shared, each once)
      const mn = [0, 1, 2].map((c) => Math.min(...o.verts.map((v) => v[c]))), mx = [0, 1, 2].map((c) => Math.max(...o.verts.map((v) => v[c])));
      expect(mn[2]).toBe(0);
      return { mn, mx };
    });
    expect(boxes[0].mx[0] - boxes[0].mn[0]).toBeCloseTo(100);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const [p, q] = [boxes[i], boxes[j]];
      const apart = p.mx[0] <= q.mn[0] || q.mx[0] <= p.mn[0] || p.mx[1] <= q.mn[1] || q.mx[1] <= p.mn[1];
      expect(apart, `parts ${i} and ${j} overlap`).toBe(true);
    }
  });

  it('is one STL for one part, a 3MF for several, nothing for none', () => {
    const stl = boxStl(10, 10, 10);
    expect(sliceDownload([{ name: 'x', stl }], 'base')).toMatchObject({ name: 'base.stl', type: 'model/stl', data: stl });
    const d = sliceDownload([{ name: 'x', stl }, { name: 'y', stl }, { name: 'bought', stl, lego: [] }], 'base')!;
    expect(d).toMatchObject({ name: 'base.3mf', type: 'model/3mf' });
    expect(objects(d.data).map((o) => o.name)).toEqual(['base-x', 'base-y']);
    expect(sliceDownload([{ name: 'bought', stl, lego: [] }], 'base')).toBeUndefined();
  });
});

describe('the parts packed onto print beds (packBeds, threeMf with bed)', () => {
  const bed: [number, number] = [256, 256];
  it('a part too big for the bed alone on its own, centred; small ones together on another; none overlapping, all on their bed', () => {
    const sizes: [number, number][] = [[30, 20], [300, 100], [200, 180], [40, 40], [25, 10]];
    const p = packBeds(sizes, bed);
    expect(p[1].bed).not.toBe(p[2].bed);
    expect(p.filter((q) => q.bed === p[1].bed)).toHaveLength(1);
    expect(p[1].x).toBeCloseTo((256 - 300) / 2);
    // (the big-but-fitting one and the small ones: as few beds as they take)
    expect(new Set(p.map((q) => q.bed)).size).toBe(2);
    for (const [i, a] of p.entries()) {
      if (i !== 1) { expect(a.x).toBeGreaterThanOrEqual(5); expect(a.y).toBeGreaterThanOrEqual(5); expect(a.x + a.w).toBeLessThanOrEqual(256 - 5); expect(a.y + a.d).toBeLessThanOrEqual(256 - 5); }
      for (const b of p.slice(i + 1)) if (a.bed === b.bed) expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.d <= b.y || b.y + b.d <= a.y).toBe(true);
    }
  });
  it('two parts that each take most of a bed: one bed each', () => {
    const p = packBeds([[200, 200], [200, 200]], bed);
    expect(p.map((q) => q.bed)).toEqual([0, 1]);
  });
  it('the 3MF: each bed where OrcaSlicer and Bambu Studio put their plates, each part on its plate in model_settings.config', () => {
    const f = threeMf([{ name: 'a', stl: boxStl(200, 200, 5) }, { name: 'b', stl: boxStl(200, 200, 5) }, { name: 'c', stl: boxStl(20, 20, 5) }], { bed });
    const files = unzip(f), xml = new TextDecoder().decode(files.get('3D/3dmodel.model'));
    const xs = [...xml.matchAll(/<object id="\d+" name="([^"]*)"[^>]*>(.*?)<\/object>/g)].map((m) => Math.min(...[...m[2].matchAll(/<vertex x="([^"]+)"/g)].map((v) => +v[1])));
    // (a on bed 1 at x 5; b on bed 2, a bed and a fifth across; c beside a, on bed 1)
    expect(xs[0]).toBeCloseTo(5);
    expect(xs[1]).toBeCloseTo(256 * (1 + PLATE_GAP) + 5);
    const cfg = new TextDecoder().decode(files.get('Metadata/model_settings.config'));
    const plates = [...cfg.matchAll(/<plate>(.*?)<\/plate>/gs)].map((m) => [...m[1].matchAll(/key="object_id" value="(\d+)"/g)].map((v) => +v[1]));
    expect(plates).toHaveLength(2);
    expect(plates.flat().sort()).toEqual([1, 2, 3]);
    expect(plates[0]).toContain(1);
    expect(plates[1]).toContain(2);
  });
  it('the 3MF download: a 3MF even of one part', () => {
    const d = threeMfDownload([{ name: 'track1', stl: boxStl(10, 10, 5) }], 'x', bed);
    expect(d?.name).toBe('x.3mf');
    expect(threeMfDownload([], 'x', bed)).toBeUndefined();
  });
});
