// A 3MF of several parts (from their binary STLs), set out side by side so none overlap: one file to hand to a slicer
// (EasyPrint takes only one), where a zip of STLs won't do. Each part is its own object, named as its STL is.
import { zip } from './zip';

/** A binary STL's mesh: its corners (each once) and its triangles (three corner indices each). */
function readStl(stl: Uint8Array): { verts: number[]; tris: number[] } {
  const dv = new DataView(stl.buffer, stl.byteOffset, stl.byteLength), n = stl.byteLength >= 84 ? dv.getUint32(80, true) : 0;
  const verts: number[] = [], tris: number[] = [], seen = new Map<string, number>();
  for (let t = 0; t < n; t++) {
    const o = 84 + t * 50 + 12;
    for (let k = 0; k < 3; k++) {
      const x = dv.getFloat32(o + k * 12, true), y = dv.getFloat32(o + k * 12 + 4, true), z = dv.getFloat32(o + k * 12 + 8, true);
      const key = `${x},${y},${z}`;
      let i = seen.get(key);
      if (i === undefined) { i = verts.length / 3; seen.set(key, i); verts.push(x, y, z); }
      tris.push(i);
    }
  }
  return { verts, tris };
}

const esc = (t: string) => t.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);
/** A number as the file has it: short, no exponent. */
const num = (v: number) => { const s = (Math.round(v * 1e5) / 1e5).toString(); return s === '-0' ? '0' : s; };

/**
 * The parts as one 3MF (millimetres): each its own object, moved to lie on the bed (lowest point at z 0) and set out
 * in rows gap mm apart, rowWidth mm wide at most, so none overlap (a slicer's arrange puts them on its plates).
 */
export function threeMf(parts: { name: string; stl: Uint8Array }[], gap = 5, rowWidth = 250): Uint8Array {
  const objects: string[] = [], items: string[] = [];
  let x = 0, y = 0, rowDepth = 0;
  parts.forEach((p, n) => {
    const { verts, tris } = readStl(p.stl);
    if (!tris.length) return;
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < verts.length; i += 3) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], verts[i + c]); mx[c] = Math.max(mx[c], verts[i + c]); }
    const w = mx[0] - mn[0], d = mx[1] - mn[1];
    if (x > 0 && x + w > rowWidth) { x = 0; y += rowDepth + gap; rowDepth = 0; }
    // (moved so its box's corner is at (x, y) on the bed)
    const off = [x - mn[0], y - mn[1], -mn[2]];
    x += w + gap; rowDepth = Math.max(rowDepth, d);
    const id = n + 1, vs: string[] = [], ts: string[] = [];
    for (let i = 0; i < verts.length; i += 3) vs.push(`<vertex x="${num(verts[i] + off[0])}" y="${num(verts[i + 1] + off[1])}" z="${num(verts[i + 2] + off[2])}"/>`);
    for (let i = 0; i < tris.length; i += 3) ts.push(`<triangle v1="${tris[i]}" v2="${tris[i + 1]}" v3="${tris[i + 2]}"/>`);
    objects.push(`<object id="${id}" name="${esc(p.name)}" type="model"><mesh><vertices>${vs.join('')}</vertices><triangles>${ts.join('')}</triangles></mesh></object>`);
    items.push(`<item objectid="${id}"/>`);
  });
  const model = '<?xml version="1.0" encoding="UTF-8"?>\n'
    + '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">'
    + '<metadata name="Application">Brick Track Designer</metadata>'
    + `<resources>${objects.join('')}</resources><build>${items.join('')}</build></model>`;
  const types = '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>';
  const rels = '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>';
  const enc = new TextEncoder();
  return zip([
    { name: '[Content_Types].xml', data: enc.encode(types) },
    { name: '_rels/.rels', data: enc.encode(rels) },
    { name: '3D/3dmodel.model', data: enc.encode(model) },
  ]);
}
