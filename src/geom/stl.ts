// Binary STL from a manifold-3d mesh.
interface MeshLike {
  numProp: number;
  vertProperties: Float32Array;
  triVerts: Uint32Array;
}

/**
 * onBed: moved to lie on the bed (its lowest point at z 0), centred over the origin, as a part's file to print.
 * turn: turned that many degrees first (anticlockwise seen from above), a part that fits the bed only on the slant
 * (geom/bedfit.ts): its file lies as it prints.
 */
export function stlBytes(mesh0: MeshLike, onBed = false, turn = 0): Uint8Array {
  let mesh = mesh0;
  if (turn) {
    const v0 = mesh0.vertProperties, np0 = mesh0.numProp, v = new Float32Array(v0), c = Math.cos((turn * Math.PI) / 180), s = Math.sin((turn * Math.PI) / 180);
    for (let i = 0; i < v.length; i += np0) { v[i] = v0[i] * c - v0[i + 1] * s; v[i + 1] = v0[i] * s + v0[i + 1] * c; }
    mesh = { numProp: np0, vertProperties: v, triVerts: mesh0.triVerts };
  }
  const n = mesh.triVerts.length / 3, vp = mesh.vertProperties, np = mesh.numProp, off = [0, 0, 0];
  if (onBed && vp.length) {
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < vp.length; i += np) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], vp[i + c]); mx[c] = Math.max(mx[c], vp[i + c]); }
    off[0] = -(mn[0] + mx[0]) / 2; off[1] = -(mn[1] + mx[1]) / 2; off[2] = -mn[2];
  }
  // (each corner as the file has it, moved and in single precision: a sliver triangle's corners a hair apart can come
  // out the same point, and that triangle, with no area, is left out (its other two sides are each other's
  // reverse, so the surface stays closed))
  const at = (v: number, c: number) => Math.fround(vp[v * np + c] + off[c]);
  const same = (a: number, b: number) => at(a, 0) === at(b, 0) && at(a, 1) === at(b, 1) && at(a, 2) === at(b, 2);
  const corners: number[] = [];
  for (let t = 0; t < n; t++) { const [a, b, c] = [mesh.triVerts[3 * t], mesh.triVerts[3 * t + 1], mesh.triVerts[3 * t + 2]]; if (!same(a, b) && !same(b, c) && !same(c, a)) corners.push(a, b, c); }
  // (how near two corners are one, as the part was made: single precision where it lies, twice over (kernel.ts mended has the same))
  let far = 0;
  for (let i = 0; i < vp.length; i += np) for (let c = 0; c < 3; c++) far = Math.max(far, Math.abs(vp[i + c]));
  const t0 = performance.now();
  const tris = closedUp(corners, vp.length / np, at, 2.4e-7 * far), kept = tris.length / 3;
  (globalThis as unknown as { CMP?: (a: number[], b: number[], ms: number) => void }).CMP?.(corners.flatMap((v) => [at(v, 0), at(v, 1), at(v, 2)]), tris.flatMap((v) => [at(v, 0), at(v, 1), at(v, 2)]), performance.now() - t0);
  const buf = new ArrayBuffer(84 + kept * 50);
  const dv = new DataView(buf);
  dv.setUint32(80, kept, true);
  for (let i = 0; i < kept; i++) {
    const o = 84 + i * 50 + 12; // normal left zero: slicers recompute it
    for (let k = 0; k < 3; k++) {
      const v = tris[i * 3 + k];
      for (let c = 0; c < 3; c++) dv.setFloat32(o + k * 12 + c * 4, at(v, c), true);
    }
  }
  return new Uint8Array(buf);
}

/**
 * A file's triangles (three corners each, corner v at at(v, 0..2)) with the slits its single precision shut taken out. Where
 * two walls stand a rounding apart (a blade's rail and its plate end at one corner; the rim put on a cut part, and the wall
 * it carries on), the kernel's solid has a slit or a sliver between them, and its corners come out one point, or a
 * digit apart, in the file: what's left of it is an edge shared by four triangles. There only (a mesh with no such edge is
 * as it was):
 * - two triangles on the same three corners, back to back, bound nothing: both left out;
 * - such an edge no longer than eps: its two ends made one, where that leaves fewer such edges.
 * Every edge still has as many triangles one way round as the other, and nothing moves further than eps.
 */
function closedUp(corners: number[], nv: number, at: (v: number, c: number) => number, eps: number): number[] {
  const nh = corners.length;
  // (the corners at one point made one number: the first of them)
  const f = new Float32Array(3), u = new Int32Array(f.buffer), one = new Int32Array(nv).fill(-1);
  let bits = 4;
  while (1 << bits < 3 * Math.max(nv, nh / 2)) bits++;
  const mask = (1 << bits) - 1, mix = (a: number, b: number, c: number) => { let h = Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca6b) ^ Math.imul(c, 0xc2b2ae35); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); return (h ^ (h >>> 13)) & mask; };
  const slot = new Int32Array(mask + 1).fill(-1), ids = new Int32Array(nh);
  for (let h = 0; h < nh; h++) {
    const v = corners[h];
    if (one[v] < 0) {
      const x = at(v, 0), y = at(v, 1), z = at(v, 2);
      f[0] = x + 0; f[1] = y + 0; f[2] = z + 0; // (-0 is 0)
      let k = mix(u[0], u[1], u[2]);
      while (slot[k] >= 0 && !(at(slot[k], 0) === x && at(slot[k], 1) === y && at(slot[k], 2) === z)) k = (k + 1) & mask;
      if (slot[k] < 0) slot[k] = v;
      one[v] = slot[k];
    }
    ids[h] = one[v];
  }
  // (each edge, by its two ends, and how many triangles it has)
  const lo = new Int32Array(mask + 1), hi = new Int32Array(mask + 1), count = new Int32Array(mask + 1), next = (h: number) => (h % 3 === 2 ? h - 2 : h + 1), over: [number, number][] = [];
  for (let h = 0; h < nh; h++) {
    const a = Math.min(ids[h], ids[next(h)]), b = Math.max(ids[h], ids[next(h)]);
    let k = mix(a, b, 0);
    while (count[k] && (lo[k] !== a || hi[k] !== b)) k = (k + 1) & mask;
    lo[k] = a; hi[k] = b;
    if (++count[k] === 3) over.push([a, b]);
  }
  if (!over.length) return corners;
  // (the triangles round each corner that has such an edge)
  const T = Array.from({ length: nh / 3 }, (_, t) => [ids[3 * t], ids[3 * t + 1], ids[3 * t + 2]] as [number, number, number]), gone = new Uint8Array(T.length), moved = new Map<number, number>();
  const round = new Map<number, Set<number>>(over.flat().map((v) => [v, new Set<number>()]));
  T.forEach((c, t) => { for (const v of c) round.get(v)?.add(t); });
  const drop = (t: number) => { gone[t] = 1; for (const v of T[t]) round.get(v)?.delete(t); };
  const on = (a: number, b: number) => [...round.get(a)!].filter((t) => T[t].includes(b));
  /** The edges from a (or from b too) with more than two triangles, were b's corner a's (weld). */
  const crowded = (a: number, b: number, weld: boolean) => {
    const c = new Map<string, number>();
    for (const t of new Set([...round.get(a)!, ...round.get(b)!])) {
      const q = weld ? T[t].map((v) => (v === b ? a : v)) : T[t];
      if (weld && new Set(q).size < 3) continue;
      for (let k = 0; k < 3; k++) { const [x, y] = [q[k], q[(k + 1) % 3]], key = x < y ? `${x},${y}` : `${y},${x}`; c.set(key, (c.get(key) ?? 0) + 1); }
    }
    return [...c.values()].filter((v) => v > 2).length;
  };
  const backToBack = (a: number, b: number) => {
    const l = on(a, b);
    for (const t of l) for (const s of l) {
      if (gone[t] || gone[s] || s <= t || !T[t].every((v) => T[s].includes(v))) continue;
      if (T[s][(T[s].indexOf(T[t][0]) + 1) % 3] !== T[t][1]) { drop(t); drop(s); }
    }
  };
  for (const [a, b] of over) backToBack(a, b);
  for (const [a, b] of over) {
    if (moved.has(a) || moved.has(b) || on(a, b).length < 3 || Math.hypot(at(a, 0) - at(b, 0), at(a, 1) - at(b, 1), at(a, 2) - at(b, 2)) > eps || crowded(a, b, true) >= crowded(a, b, false)) continue;
    for (const t of on(a, b)) drop(t);
    for (const t of round.get(b)!) { T[t] = T[t].map((v) => (v === b ? a : v)) as [number, number, number]; round.get(a)!.add(t); }
    round.get(b)!.clear(); moved.set(b, a);
  }
  return T.flatMap((c, t) => (gone[t] ? [] : c.map((v, k) => (ids[3 * t + k] === v ? corners[3 * t + k] : v))));
}
