// Skins lying flat back to back in a solid's mesh: a sheet of no thickness hanging on a part (left where a cut ran along
// a face of the piece, or a rail ended on one), or two faces touching. The kernel, reading a mesh in, takes every
// triangle joined on in one plane as facing one way (it spreads the biggest one's normal over them), so the back of
// such a sheet looks turned over to it; it "mends" those by swapping their sides with their neighbours', which aren't
// in the plane, and a wedge of the part goes: 599 mm3 off a narrow-gauge crossing's rail, up to 3 mm thick, 110 mm3
// off a rail's side on the R40 yard. Here such a sheet is taken out of the mesh, before the kernel reads it (unfold):
// the flat patch it's in drawn again from the patch's own edge, which the sheet, folded back on itself, is no part of.
// No corner is moved, and the volume is what it was. Where faces of the part touch over some of them, both real, the
// folds at the end of the touch are undone by a couple of thousandths of a mm instead (blunt), so the kernel doesn't
// take the one for the other.

type P2 = [number, number];
/** The kernel's own (w.triangulate): each triangle three places in the outlines' corners, one after another. */
type Triangulate = (outlines: P2[][], epsilon?: number) => [number, number, number][];

/** The next side of a triangle, its sides numbered 3t, 3t + 1, 3t + 2. */
const next = (h: number) => (h % 3 === 2 ? h - 2 : h + 1);

/** A mesh's triangles by their sides: each side's other half (undefined: a side that isn't shared by just two), each triangle's normal, and twice its area. */
function sidesOf(v: Float32Array, tris: Uint32Array) {
  const nh = tris.length, nt = nh / 3, nv = v.length / 3, pair = new Int32Array(nh);
  // (the sides setting out from each corner, one after another)
  const first = new Int32Array(nv).fill(-1), after = new Int32Array(nh);
  /** The side from corner a to b (-1: none). */
  const side = (a: number, b: number) => { for (let h = first[a]; h >= 0; h = after[h]) if (tris[next(h)] === b) return h; return -1; };
  for (let h = 0; h < nh; h++) { const a = tris[h]; if (side(a, tris[next(h)]) >= 0) return undefined; after[h] = first[a]; first[a] = h; }
  for (let h = 0; h < nh; h++) if ((pair[h] = side(tris[next(h)], tris[h])) < 0) return undefined;
  const n = new Float64Array(nh), area = new Float64Array(nt);
  for (let t = 0; t < nt; t++) {
    const a = 3 * tris[3 * t], b = 3 * tris[3 * t + 1], c = 3 * tris[3 * t + 2];
    const ux = v[b] - v[a], uy = v[b + 1] - v[a + 1], uz = v[b + 2] - v[a + 2], wx = v[c] - v[a], wy = v[c + 1] - v[a + 1], wz = v[c + 2] - v[a + 2];
    const x = uy * wz - uz * wy, y = uz * wx - ux * wz, z = ux * wy - uy * wx, l = area[t] = Math.hypot(x, y, z);
    if (l > 0) { n[3 * t] = x / l; n[3 * t + 1] = y / l; n[3 * t + 2] = z / l; }
  }
  const dot = (t: number, x: number) => n[3 * t] * n[3 * x] + n[3 * t + 1] * n[3 * x + 1] + n[3 * t + 2] * n[3 * x + 2];
  /** Is triangle q in triangle s's plane, to eps? */
  const inPlane = (s: number, q: number, eps: number) => { const o = 3 * tris[3 * s]; for (let k = 0; k < 3; k++) { const c = 3 * tris[3 * q + k]; if (Math.abs((v[c] - v[o]) * n[3 * s] + (v[c + 1] - v[o + 1]) * n[3 * s + 1] + (v[c + 2] - v[o + 2]) * n[3 * s + 2]) > eps) return false; } return true; };
  /** Is side h a fold: its two triangles in one plane, facing opposite ways, so on one side of it? The bigger of the two; else undefined. */
  const fold = (h: number, eps: number) => { const t = Math.floor(h / 3), x = Math.floor(pair[h] / 3); if (!(dot(t, x) < -0.999)) return undefined; const s = area[t] >= area[x] ? t : x; return inPlane(s, t, eps) && inPlane(s, x, eps) ? s : undefined; };
  return { nh, nt, nv, pair, side, n, area, dot, inPlane, fold };
}

/**
 * A mesh's triangles (three corners each, corners at v, x y z each) with every flat patch that's folded back on itself
 * drawn again without the fold; undefined: none could be. eps: how near a plane is in it (mm). A patch with faces of the
 * part both ways round (two faces touching over part of them) is left as it is: it can't be drawn as one face.
 */
export function unfold(v: Float32Array, tris: Uint32Array, eps: number, triangulate: Triangulate): Uint32Array | undefined {
  const m = sidesOf(v, tris);
  if (!m) return undefined;
  const { nh, nt, nv, pair, side, n, area, dot, fold } = m;
  const patchOf = new Int32Array(nt).fill(-1), gone = new Uint8Array(nt), drawn: number[] = [], news = new Set<number>();
  let patches = 0, changed = false;
  for (let h = 0; h < nh; h++) {
    const t = Math.floor(h / 3), x = Math.floor(pair[h] / 3);
    if (patchOf[t] >= 0 || patchOf[x] >= 0) continue;
    const s = fold(h, eps);
    if (s === undefined) continue;
    const N = [n[3 * s], n[3 * s + 1], n[3 * s + 2]], inPlane = (q: number) => m.inPlane(s, q, eps);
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
    // (nor with a side there is already elsewhere in the mesh, or in another patch drawn: which goes with which couldn't be told)
    const sides = got.flatMap((q) => [0, 1, 2].map((k) => ids[q[k]] * nv + ids[q[(k + 1) % 3]])), taken = (k: number) => { const g = side(Math.floor(k / nv), k % nv); return news.has(k) || (g >= 0 && !inPatch(g)); };
    if (new Set(sides).size < sides.length || sides.some(taken)) continue;
    for (const k of sides) news.add(k);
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

/**
 * The mesh with each fold left in it undone: a corner put in half way along it for each of its two faces, a little apart
 * (either side of the plane), and the two joined by two thin triangles. Where the part is all round the fold (two faces
 * touching end there), each a hair on into the other side, so nothing's between them; where it's the edge of a sheet, the same way, so
 * the sheet has a hair less than no thickness. Either way a cut through the part there (its outline at a height) is as it
 * was: opened the other way, a touch was a slit a hair wide in it, and the underside's tubes and rim kept clear of that.
 * eps: as unfold's. undefined: no folds.
 */
export function blunt(v: Float32Array, tris: Uint32Array, eps: number): { v: Float32Array<ArrayBuffer>; tris: Uint32Array } | undefined {
  const m = sidesOf(v, tris);
  if (!m) return undefined;
  const { nh, nt, nv, pair, n, fold } = m, open = Math.max(1e-3, 8 * eps), mid = new Map<number, number>(), more: number[] = [], strips: number[] = [];
  /** Is a point in the part: how many of its faces are over it (up a line leaning off every axis)? */
  const inside = (p: number[]) => {
    const dx = 0.0123, dy = 0.0317;
    let c = 0;
    for (let t = 0; t < nh; t += 3) {
      const i = 3 * tris[t], j = 3 * tris[t + 1], k = 3 * tris[t + 2], az = v[i + 2] - p[2], bz = v[j + 2] - p[2], cz = v[k + 2] - p[2];
      if (az < 0 && bz < 0 && cz < 0) continue;
      const ax = v[i] - p[0] - dx * az, ay = v[i + 1] - p[1] - dy * az, bx = v[j] - p[0] - dx * bz, by = v[j + 1] - p[1] - dy * bz, cx = v[k] - p[0] - dx * cz, cy = v[k + 1] - p[1] - dy * cz;
      const e0 = ax * by - ay * bx, e1 = bx * cy - by * cx, e2 = cx * ay - cy * ax;
      if (!((e0 > 0 && e1 > 0 && e2 > 0) || (e0 < 0 && e1 < 0 && e2 < 0))) continue;
      const w = e0 + e1 + e2;
      if ((e1 * az + e2 * bz + e0 * cz) / w > 0) c += w > 0 ? 1 : -1;
    }
    return c !== 0;
  };
  for (let h = 0; h < nh; h++) {
    const g = pair[h];
    if (g < h) continue;
    const s = fold(h, eps);
    if (s === undefined) continue;
    const a = tris[h], b = tris[next(h)], t = Math.floor(h / 3), P = (i: number) => [v[3 * i], v[3 * i + 1], v[3 * i + 2]], A = P(a), B = P(b), c = P(tris[next(next(h))]);
    const e = A.map((x, k) => B[k] - x), L = Math.hypot(...e);
    if (L < 8 * open) continue;
    // (beside it, in the plane, on the side its faces aren't)
    const M = A.map((x, k) => (x + B[k]) / 2), to = c.map((x, k) => x - A[k]), along = to.reduce((q, x, k) => q + x * e[k], 0) / (L * L), off = to.map((x, k) => x - along * e[k]), l = Math.hypot(...off);
    if (!(l > 0)) continue;
    const into = inside(M.map((x, k) => x - (off[k] / l) * 0.01)) ? 1 : -1, i = nv + more.length / 3;
    for (const y of [t, Math.floor(g / 3)]) for (let k = 0; k < 3; k++) more.push(M[k] + into * open * n[3 * y + k]);
    mid.set(h, i); mid.set(g, i + 1);
    strips.push(i, a, i + 1, b, i, i + 1);
  }
  if (!mid.size) return undefined;
  const out: number[] = [];
  for (let t = 0; t < nt; t++) {
    const c = [0, 1, 2].map((k) => tris[3 * t + k]), q = [0, 1, 2].map((k) => mid.get(3 * t + k)), k0 = q.findIndex((x) => x !== undefined), count = q.filter((x) => x !== undefined).length;
    if (!count) { out.push(...c); continue; }
    if (count === 3) { out.push(c[0], q[0]!, q[2]!, c[1], q[1]!, q[0]!, c[2], q[2]!, q[1]!, q[0]!, q[1]!, q[2]!); continue; }
    // (one, or two: from the corner between them)
    const k = count === 2 && q[(k0 + 1) % 3] === undefined ? (k0 + 2) % 3 : k0, x = c[k], y = c[(k + 1) % 3], z = c[(k + 2) % 3], p = q[k]!, r2 = q[(k + 1) % 3];
    if (count === 1) out.push(x, p, z, p, y, z); else out.push(p, y, r2!, x, p, r2!, x, r2!, z);
  }
  for (const i of strips) out.push(i);
  return { v: Float32Array.from([...v, ...more]), tris: Uint32Array.from(out) };
}

/**
 * The mesh without its needles: triangles no higher than eps, whose own way of facing is anyone's guess. One with two corners
 * all but in one place has them made one, where no other triangle turns over by it; one with a corner on the side
 * across from it is taken out, and the triangle beyond that side split there. Nothing moves by more than eps.
 */
export function unneedle(v: Float32Array<ArrayBuffer>, tris: Uint32Array, eps: number): { v: Float32Array<ArrayBuffer>; tris: Uint32Array } {
  const T = Uint32Array.from(tris), nt = T.length / 3, gone = new Uint8Array(nt), at: number[][] = Array.from({ length: v.length / 3 }, () => []);
  for (let i = 0; i < T.length; i++) at[T[i]].push(Math.floor(i / 3));
  type V3 = [number, number, number];
  const P = (i: number): V3 => [v[3 * i], v[3 * i + 1], v[3 * i + 2]], far = (i: number, j: number) => Math.hypot(v[3 * i] - v[3 * j], v[3 * i + 1] - v[3 * j + 1], v[3 * i + 2] - v[3 * j + 2]);
  const normal = (i: number, j: number, k: number): V3 => { const a = P(i), b = P(j), c = P(k), u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]; return [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; };
  /** A triangle's height over its longest side, and that side (from its corner 0, 1 or 2). */
  const height = (a: number, b: number, c: number): [number, number] => { const l = [far(a, b), far(b, c), far(c, a)], k = l[0] >= l[1] && l[0] >= l[2] ? 0 : l[1] >= l[2] ? 1 : 2; return [l[k] > 0 ? Math.hypot(...normal(a, b, c)) / l[k] : 0, k]; };
  const off = (t: number) => { for (let k = 0; k < 3; k++) { const l = at[T[3 * t + k]], i = l.indexOf(t); if (i >= 0) l.splice(i, 1); } };
  const put = (t: number, c: V3) => { off(t); T.set(c, 3 * t); for (const i of c) at[i].push(t); };
  const corners = (t: number): V3 => [T[3 * t], T[3 * t + 1], T[3 * t + 2]];
  /** the triangles with a side from a to b */
  const withSide = (a: number, b: number) => at[a].filter((t) => { const c = corners(t), i = c.indexOf(a); return c[(i + 1) % 3] === b; });
  const round = (i: number) => new Set(at[i].flatMap((t) => corners(t)).filter((x) => x !== i));
  /** corner i made one with j */
  const weld = (i: number, j: number): boolean => {
    const ri = round(i), rj = round(j), shared = at[i].filter((t) => corners(t).includes(j));
    if ([...ri].filter((x) => rj.has(x)).length !== 2 || shared.length !== 2) return false;
    for (const t of at[i]) {
      if (shared.includes(t)) continue;
      const c = corners(t), d = c.map((x) => (x === i ? j : x)) as V3, m = normal(...c), n = normal(...d);
      if (height(...c)[0] > eps && m[0] * n[0] + m[1] * n[1] + m[2] * n[2] <= 0.9 * Math.hypot(...m) * Math.hypot(...n)) return false;
    }
    for (const t of shared) { off(t); gone[t] = 1; }
    for (const t of [...at[i]]) put(t, corners(t).map((x) => (x === i ? j : x)) as V3);
    return true;
  };
  for (let pass = 0; pass < 10; pass++) {
    let n = 0;
    for (let t = 0; t < nt; t++) {
      if (gone[t]) continue;
      const c = corners(t), [h, k] = height(...c);
      if (h > eps) continue;
      const a = c[k], b = c[(k + 1) % 3], p = c[(k + 2) % 3], da = far(p, a), db = far(p, b);
      if (Math.min(da, db) <= eps) { const o = da <= db ? a : b; if (weld(p, o) || weld(o, p)) { n++; continue; } }
      const across = withSide(b, a);
      if (across.length !== 1 || withSide(a, b).length !== 1) continue;
      const x = across[0], d = corners(x).find((i) => i !== a && i !== b)!;
      if (d === p || withSide(p, d).length || withSide(d, p).length) continue;
      const h0 = height(a, b, d)[0], h1 = Math.min(height(b, p, d)[0], height(p, a, d)[0]);
      if (h0 <= eps && h1 <= Math.min(h, h0)) continue; // (no better split)
      put(x, [b, p, d]); put(t, [p, a, d]); n++;
    }
    if (!n) break;
  }
  const id = new Map<number, number>(), corner: number[] = [], out: number[] = [];
  for (let t = 0; t < nt; t++) if (!gone[t]) for (const i of corners(t)) { let j = id.get(i); if (j === undefined) { j = id.size; id.set(i, j); corner.push(...P(i)); } out.push(j); }
  return { v: Float32Array.from(corner), tris: Uint32Array.from(out) };
}
