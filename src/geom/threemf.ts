// A 3MF of several parts (from their binary STLs): one file to hand to a slicer (EasyPrint takes only one), where a
// zip of STLs won't do. Each part is its own object, named as its STL is. With the print bed's size, the parts are
// packed onto beds (plates): a big part alone on one, small ones together, as many beds as it takes, the beds set out
// as OrcaSlicer and Bambu Studio set out their plates, and each part's plate said in their project's terms too.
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

/** A part's footprint (mm) and where it goes: its bed, and its box's corner on that bed. */
interface Placed { w: number; d: number; bed: number; x: number; y: number }
/** OrcaSlicer's and Bambu Studio's plates: in a grid of ceil(sqrt(n)) columns, each a fifth of the bed apart (their LOGICAL_PART_PLATE_GAP). */
export const PLATE_GAP = 1 / 5;

/**
 * Pack the footprints onto beds of bed[0] × bed[1] mm, gap mm between parts and from the bed's edges: biggest first,
 * each on the first bed with room for it, in shelves (rows) across the bed; a part too big for any bed on one of its
 * own. Their order kept; the beds as many as it takes.
 */
export function packBeds(sizes: [number, number][], bed: [number, number], gap = 5): Placed[] {
  type Shelf = { y: number; h: number; x: number };
  const beds: { shelves: Shelf[]; top: number }[] = [];
  const out: Placed[] = sizes.map(([w, d]) => ({ w, d, bed: 0, x: 0, y: 0 }));
  const order = out.map((_, i) => i).sort((a, b) => out[b].w * out[b].d - out[a].w * out[a].d || a - b);
  const W = bed[0] - gap, D = bed[1] - gap;
  for (const i of order) {
    const p = out[i];
    let done = false;
    for (let b = 0; b < beds.length && !done; b++) {
      const B = beds[b];
      for (const s of B.shelves) if (p.d <= s.h && s.x + p.w <= W) { Object.assign(p, { bed: b, x: s.x, y: s.y }); s.x += p.w + gap; done = true; break; }
      if (!done && B.top + p.d <= D && gap + p.w <= W) { B.shelves.push({ y: B.top, h: p.d, x: gap + p.w + gap }); Object.assign(p, { bed: b, x: gap, y: B.top }); B.top += p.d + gap; done = true; }
    }
    if (!done) {
      // (a new bed; a part bigger than the bed, centred on its own)
      const big = p.w > W - gap || p.d > D - gap;
      beds.push({ shelves: [{ y: gap, h: p.d, x: gap + p.w + gap }], top: big ? Infinity : gap + p.d + gap });
      Object.assign(p, { bed: beds.length - 1, x: big ? (bed[0] - p.w) / 2 : gap, y: big ? (bed[1] - p.d) / 2 : gap });
    }
  }
  return out;
}

/**
 * The parts as one 3MF (millimetres): each its own object, moved to lie on the bed (lowest point at z 0). With bed
 * (its size, mm): packed onto as many beds as it takes (packBeds), the beds laid out as OrcaSlicer's and Bambu Studio's
 * plates, each part's plate in Metadata/model_settings.config. Without: in rows gap mm apart, rowWidth wide.
 */
export function threeMf(parts: { name: string; stl: Uint8Array }[], opts: { bed?: [number, number]; gap?: number; rowWidth?: number } = {}): Uint8Array {
  const gap = opts.gap ?? 5, rowWidth = opts.rowWidth ?? 250;
  const meshes = parts.map((p) => {
    const { verts, tris } = readStl(p.stl);
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < verts.length; i += 3) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], verts[i + c]); mx[c] = Math.max(mx[c], verts[i + c]); }
    return { name: p.name, verts, tris, mn, mx };
  }).filter((m) => m.tris.length);
  // (where each part's box's corner goes, over all the beds)
  let at: [number, number][], plateOf: number[] = [], nBeds = 1;
  if (opts.bed) {
    const placed = packBeds(meshes.map((m) => [m.mx[0] - m.mn[0], m.mx[1] - m.mn[1]]), opts.bed, gap);
    nBeds = Math.max(1, ...placed.map((p) => p.bed + 1));
    const cols = Math.ceil(Math.sqrt(nBeds)), [X, Y] = opts.bed;
    // (bed k's corner: across in columns, then down a row, a fifth of the bed between)
    at = placed.map((p) => [(p.bed % cols) * X * (1 + PLATE_GAP) + p.x, -Math.floor(p.bed / cols) * Y * (1 + PLATE_GAP) + p.y]);
    plateOf = placed.map((p) => p.bed);
  } else {
    let x = 0, y = 0, rowDepth = 0;
    at = meshes.map((m) => {
      const w = m.mx[0] - m.mn[0], d = m.mx[1] - m.mn[1];
      if (x > 0 && x + w > rowWidth) { x = 0; y += rowDepth + gap; rowDepth = 0; }
      const here: [number, number] = [x, y];
      x += w + gap; rowDepth = Math.max(rowDepth, d);
      return here;
    });
  }
  const objects: string[] = [], items: string[] = [];
  meshes.forEach((m, n) => {
    const off = [at[n][0] - m.mn[0], at[n][1] - m.mn[1], -m.mn[2]];
    const id = n + 1, vs: string[] = [], ts: string[] = [];
    for (let i = 0; i < m.verts.length; i += 3) vs.push(`<vertex x="${num(m.verts[i] + off[0])}" y="${num(m.verts[i + 1] + off[1])}" z="${num(m.verts[i + 2] + off[2])}"/>`);
    for (let i = 0; i < m.tris.length; i += 3) ts.push(`<triangle v1="${m.tris[i]}" v2="${m.tris[i + 1]}" v3="${m.tris[i + 2]}"/>`);
    objects.push(`<object id="${id}" name="${esc(m.name)}" type="model"><mesh><vertices>${vs.join('')}</vertices><triangles>${ts.join('')}</triangles></mesh></object>`);
    items.push(`<item objectid="${id}"/>`);
  });
  const model = '<?xml version="1.0" encoding="UTF-8"?>\n'
    + '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">'
    + '<metadata name="Application">Brick Track Designer</metadata>'
    + `<resources>${objects.join('')}</resources><build>${items.join('')}</build></model>`;
  const types = '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>'
    + '<Default Extension="config" ContentType="text/xml"/></Types>';
  const rels = '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>';
  const enc = new TextEncoder();
  const files = [
    { name: '[Content_Types].xml', data: enc.encode(types) },
    { name: '_rels/.rels', data: enc.encode(rels) },
    { name: '3D/3dmodel.model', data: enc.encode(model) },
  ];
  if (opts.bed) {
    // (OrcaSlicer's and Bambu Studio's project settings: each object's name, and which plate each is on; other slicers
    // leave this file be and go by where the parts are)
    const cfg = ['<?xml version="1.0" encoding="UTF-8"?>', '<config>',
      ...meshes.map((m, n) => `  <object id="${n + 1}">\n    <metadata key="name" value="${esc(m.name)}"/>\n  </object>`),
      ...Array.from({ length: nBeds }, (_, b) => [`  <plate>`, `    <metadata key="plater_id" value="${b + 1}"/>`, `    <metadata key="plater_name" value=""/>`, `    <metadata key="locked" value="false"/>`,
        ...meshes.flatMap((_, n) => plateOf[n] !== b ? [] : [`    <model_instance>`, `      <metadata key="object_id" value="${n + 1}"/>`, `      <metadata key="instance_id" value="0"/>`, `    </model_instance>`]),
        `  </plate>`].join('\n')),
      '</config>'];
    files.push({ name: 'Metadata/model_settings.config', data: enc.encode(cfg.join('\n')) });
  }
  return zip(files);
}
