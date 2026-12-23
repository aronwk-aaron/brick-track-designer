// Skins lying flat back to back in a solid's mesh: a sheet of no thickness hanging on a part (left where a cut ran along
// a face of the piece, or a rail ended on one), or two faces touching. The kernel, reading a mesh in, takes every
// triangle joined on in one plane as facing one way (it spreads the biggest one's normal over them), so the back of
// such a sheet looks turned over to it; it "mends" those by swapping their sides with their neighbours', which aren't
// in the plane, and a wedge of the part goes: 599 mm3 off a narrow-gauge crossing's rail, up to 3 mm thick, 110 mm3
// off a rail's side on the R40 yard. Here such a sheet is taken out of the mesh, before the kernel reads it: the flat
// patch it's in drawn again from the patch's own edge, which the sheet, folded back on itself, is no part of. No
// corner is moved, and the volume is what it was.

type P2 = [number, number];
/** The kernel's own (w.triangulate): each triangle three places in the outlines' corners, one after another. */
type Triangulate = (outlines: P2[][], epsilon?: number) => [number, number, number][];

/** The next side of a triangle, its sides numbered 3t, 3t + 1, 3t + 2. */
const next = (h: number) => (h % 3 === 2 ? h - 2 : h + 1);

/**
 * A mesh's triangles (three corners each, corners at v, x y z each) with every flat patch that's folded back on itself
 * drawn again without the fold; undefined: none could be. eps: how near a plane is in it (mm). A patch with faces of the
 * part both ways round (two faces touching over part of them) is left as it is: it can't be drawn as one face.
 */
export function unfold(v: Float32Array, tris: Uint32Array, eps: number, triangulate: Triangulate): Uint32Array | undefined {
  const nh = tris.length, nt = nh / 3, nv = v.length / 3, pair = new Int32Array(nh), side = new Map<number, number>();
  for (let h = 0; h < nh; h++) { const k = tris[h] * nv + tris[next(h)]; if (side.has(k)) return undefined; side.set(k, h); }
  for (let h = 0; h < nh; h++) { const q = side.get(tris[next(h)] * nv + tris[h]); if (q === undefined) return undefined; pair[h] = q; }
  // (each triangle's normal, and twice its area)
  const n = new Float64Array(nh), area = new Float64Array(nt);
  for (let t = 0; t < nt; t++) {
    const a = 3 * tris[3 * t], b = 3 * tris[3 * t + 1], c = 3 * tris[3 * t + 2];
    const ux = v[b] - v[a], uy = v[b + 1] - v[a + 1], uz = v[b + 2] - v[a + 2], wx = v[c] - v[a], wy = v[c + 1] - v[a + 1], wz = v[c + 2] - v[a + 2];
    const x = uy * wz - uz * wy, y = uz * wx - ux * wz, z = ux * wy - uy * wx, l = area[t] = Math.hypot(x, y, z);
    if (l > 0) { n[3 * t] = x / l; n[3 * t + 1] = y / l; n[3 * t + 2] = z / l; }
  }
  const dot = (t: number, x: number) => n[3 * t] * n[3 * x] + n[3 * t + 1] * n[3 * x + 1] + n[3 * t + 2] * n[3 * x + 2];
  const patchOf = new Int32Array(nt).fill(-1), gone = new Uint8Array(nt), drawn: number[] = [];
  let patches = 0, changed = false;
  for (let h = 0; h < nh; h++) {
    const t = Math.floor(h / 3), x = Math.floor(pair[h] / 3);
    if (patchOf[t] >= 0 || patchOf[x] >= 0 || !(dot(t, x) < -0.999)) continue;
    // (a fold: two triangles on one side, in one plane, facing opposite ways)
    const s = area[t] >= area[x] ? t : x, N = [n[3 * s], n[3 * s + 1], n[3 * s + 2]], o = 3 * tris[3 * s];
    const inPlane = (q: number) => [0, 1, 2].every((k) => { const c = 3 * tris[3 * q + k]; return Math.abs((v[c] - v[o]) * N[0] + (v[c + 1] - v[o + 1]) * N[1] + (v[c + 2] - v[o + 2]) * N[2]) <= eps; });
    if (!inPlane(t) || !inPlane(x)) continue;
    // its patch: all that's joined on to it in the plane
    const id = patches++, patch = [s];
    patchOf[s] = id;
    for (let i = 0; i < patch.length; i++) for (let k = 0; k < 3; k++) { const y = Math.floor(pair[3 * patch[i] + k] / 3); if (patchOf[y] < 0 && inPlane(y)) { patchOf[y] = id; patch.push(y); } }
    const inPatch = (g: number) => patchOf[Math.floor(g / 3)] === id;
    // the patch's edge, walked round: from each side to the next one round its end, inside the patch
    const edge = patch.flatMap((y) => [3 * y, 3 * y + 1, 3 * y + 2]).filter((g) => !inPatch(pair[g])), left = new Set(edge), loops: number[][] = [];
    let whole = true;
    for (const g0 of edge) {
      if (!left.has(g0)) continue;
      const loop: number[] = [];
      let g = g0, steps = 0;
      do {
        left.delete(g); loop.push(tris[g]);
        g = next(g);
        while (inPatch(pair[g]) && steps++ < nh) g = next(pair[g]);
      } while (left.has(g));
      if (g !== g0) whole = false;
      loops.push(loop);
    }
    if (!whole) continue;
    // (nothing but the sheet: a shell of no volume)
    if (!loops.length) { for (const y of patch) gone[y] = 1; changed = true; continue; }
    const net = patch.reduce((sum, y) => sum + area[y] * dot(y, s), 0), sg = net >= 0 ? 1 : -1;
    // (drawn flat, along the axis it faces most, seen from the side the patch as a whole faces)
    const ax = [0, 1, 2].reduce((m, k) => (Math.abs(N[k]) > Math.abs(N[m]) ? k : m), 0), flip = sg * N[ax] < 0, i1 = (ax + (flip ? 2 : 1)) % 3, i2 = (ax + (flip ? 1 : 2)) % 3;
    const at = (c: number): P2 => [v[3 * c + i1], v[3 * c + i2]], ids = loops.flat();
    let got: [number, number, number][];
    try { got = triangulate(loops.map((l) => l.map(at)), eps); } catch { continue; }
    // (only as big as the patch was, front less back, and none of it turned over)
    let sum = 0, abs = 0;
    for (const q of got) { const [a, b, c] = q.map((i) => at(ids[i])), ar = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); sum += ar; abs += Math.abs(ar); }
    const want = Math.abs(net * N[ax]), slack = 1e-3 * want + 1e-4;
    if (Math.abs(sum - want) > slack || abs - Math.abs(sum) > slack) continue;
    for (const y of patch) gone[y] = 1;
    for (const q of got) for (const i of q) drawn.push(ids[i]);
    changed = true;
  }
  if (!changed) return undefined;
  const out: number[] = [];
  for (let t = 0; t < nt; t++) if (!gone[t]) out.push(tris[3 * t], tris[3 * t + 1], tris[3 * t + 2]);
  for (const i of drawn) out.push(i);
  return Uint32Array.from(out);
}
