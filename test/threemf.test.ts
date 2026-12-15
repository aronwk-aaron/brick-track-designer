// The 3MF for a slicer (threemf.ts, exports.ts sliceDownload): one object per part, each whole (its triangles and
// corners as its STL's), lying on the bed, none overlapping another.
import { describe, expect, it } from 'vitest';
import { threeMf } from '../src/geom/threemf';
import { unzip } from '../src/geom/unzip';
import { sliceDownload } from '../src/app/exports';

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
