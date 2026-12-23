// Track ends that join, made to join exactly. A design's poses are kept rounded, and a track worked out from one joint
// reaches the next a hair off: in 'Wide switched parallel curve section with three ends' 0.0006 mm, in 'Yard R148, three
// tracks, right' 0.0002 degrees. Two end faces that far apart are a slit across the whole bed, finer than a file can
// hold: the kernel joined it one way or the other by the order the solids came in, and a part's mesh, read back in for
// the next cut, closed it up as another shape (a hole through the bed, a wedge of it gone, a wall across the hollow).
// Only at a fan: three or more route ends at one joint (a yard's ladder end and the routes out of it, a wide section's
// three ends), where those slits were. A plain joint of two ends is left as it is: moved to meet exactly, two rail end
// faces that were a hair apart lay on each other, and that was joined one way or the other ('Narrow-gauge crossing 45°
// left over one standard track': 10 mm3; T-junction R40 and R56: 500 mm3 more on two parts).
// Done once in a build, after its trackwork is worked out (build.ts solveTrackwork): the solver sees the routes as the
// design has them, and the points it finds move with their routes (a points set's routes, and a route's pieces, move
// as one). The design the rest of the build reads is the moved one (metDesign), so every section, tile, joint cut and
// buffer has each track where the others have it. Inside the build only: the design itself, what the page draws from
// it and its file keep their poses.
import { hasRoll, poseToWorld, routeLength, routePose, worldToPose, type Pose, type Route } from './route';

/** (mm) Route ends nearer than this, leaving the place opposite ways (one runs on from the other) or the same way (a switch's two from its toe), are one joint. */
const MEET = 0.01;
/** (mm) The furthest a route is moved, at either end: the rounding of a kept pose, and what a turn within it comes to at the far end. More is a joint laid out so (a switch off its stud grid to meet a curve). */
const MEET_MOVE = 0.01;
/** (mm) A move may leave another joint the route makes this far apart, or as far as it was if more. */
const MEET_HAIR = 1e-4;
const STUD = 8;

/** A move: turned by a degrees about the origin, then shifted by (x, y) mm. */
export type Move = [number, number, number];

/** A pose moved. */
export function movePose(mv: Move, p: Pose): Pose {
  const c = Math.cos((mv[2] * Math.PI) / 180), s = Math.sin((mv[2] * Math.PI) / 180);
  return [p[0] * c - p[1] * s + mv[0], p[0] * s + p[1] * c + mv[1], p[2] + mv[2]];
}

/**
 * The routes with their joints met exactly, and each one's move (undefined: as it was). Routes that move as one: the
 * pieces of one track (by id: "id", "id:k", "id~k"), the routes of each points set (`links`, the solver's), and routes
 * leaving one end the same way. Each such group is moved (and turned onto the line) onto the one it joins that was placed
 * first, where they join at a fan (three or more route ends at the joint; at plain joints only, it stays). A group stays where it is if any of its routes: is banked, is the first, starts on the 4 mm grid, has an end
 * connector on the first's stud grid (their undersides and studs are placed by it, to a millionth: moved a hair off it,
 * 'Modular triple crossover R40' had 4 studs fewer), or is kept (`keep`: a bought switch's track). A group that would go
 * further than MEET_MOVE, come away from another joint it makes, or close a gap past another's end stays as it is; turned
 * only where it stays within.
 */
export function meetRoutes(routes: Route[], links: [number, number][] = [], keep: (i: number) => boolean = () => false): { routes: Route[]; moves: (Move | undefined)[] } {
  const moves: (Move | undefined)[] = routes.map(() => undefined), none = { routes, moves };
  const idx = routes.flatMap((rt, i) => (rt.segments.length ? [i] : []));
  if (idx.length < 2) return none;
  const endsOf = (rt: Route): [Pose, Pose] => [routePose(rt, 0), routePose(rt, routeLength(rt))];
  const was = new Map(idx.map((i) => [i, endsOf(routes[i])])), now = new Map(was);
  const turn = (a: number) => ((a % 360) + 540) % 360 - 180;
  const near = (p: Pose, q: Pose) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  // (the joints: ends within MEET, found by a grid of MEET-sized cells)
  const cells = new Map<string, { i: number; m: number }[]>();
  const cell = (p: Pose) => [Math.floor(p[0] / MEET), Math.floor(p[1] / MEET)];
  for (const i of idx) for (const m of [0, 1]) { const [cx, cy] = cell(was.get(i)![m]), k = `${cx},${cy}`; cells.set(k, [...(cells.get(k) ?? []), { i, m }]); }
  const joints = new Map<number, { m: number; j: number; n: number; opp: boolean }[]>(idx.map((i) => [i, []]));
  let any = false;
  for (const i of idx) for (const m of [0, 1]) {
    const e = was.get(i)![m], [cx, cy] = cell(e), leave = m ? e[2] + 180 : e[2];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const { i: j, m: n } of cells.get(`${cx + dx},${cy + dy}`) ?? []) {
      if (j === i) continue;
      const f = was.get(j)![n], d = Math.abs(turn((n ? f[2] + 180 : f[2]) - leave));
      if (near(e, f) < MEET && (d > 179.5 || d < 0.5)) { joints.get(i)!.push({ m, j, n, opp: d > 179.5 }); if (near(e, f) > 1e-9 || Math.abs(turn(e[2] - f[2])) % 180 > 1e-9) any = true; }
    }
  }
  if (!any) return none;
  // (the groups that move as one)
  const up = new Map(idx.map((i) => [i, i])), root = (i: number): number => { const u = up.get(i)!; if (u === i) return i; const r = root(u); up.set(i, r); return r; };
  const join = (a: number, b: number) => { if (up.has(a) && up.has(b)) up.set(root(a), root(b)); };
  const base = (id: string) => id.replace(/([:~]\d+)+$/, '');
  const byId = new Map<string, number>();
  for (const i of idx) { const b = base(routes[i].id); if (byId.has(b)) join(byId.get(b)!, i); else byId.set(b, i); }
  for (const [a, b] of links) join(a, b);
  for (const i of idx) for (const jt of joints.get(i)!) if (!jt.opp) join(i, jt.j);
  const groups = new Map<number, number[]>();
  for (const i of idx) groups.set(root(i), [...(groups.get(root(i)) ?? []), i]);
  const out = [...routes];
  const G = routes[idx[0]].start, mod = (v: number, md: number) => { const e = ((v % md) + md) % md; return Math.min(e, md - e) < 1e-6; };
  const fixed = (i: number) => i === idx[0] || keep(i) || hasRoll(routes[i]) || [routes[i].start[0], routes[i].start[1]].every((v) => mod(v, 4))
    || was.get(i)!.some((e) => [-4, 4].some((dy) => [4, 12].every((lx) => worldToPose(G, poseToWorld(e, [lx, dy])).every((v) => mod(v - 4, STUD)))));
  // (where a's end, at k, stands to f2 along a's way out of it: + a gap, - run past it)
  const gap = (p: Pose, k: number, f2: Pose) => { const h = ((k ? p[2] : p[2] + 180) * Math.PI) / 180; return (f2[0] - p[0]) * -Math.sin(h) + (f2[1] - p[1]) * Math.cos(h); };
  // (group gr moved so its route i's end m lies on f, if it fits)
  const place = (gr: number[], i: number, m: number, f: Pose) => {
    // (only onto a fan: at a plain joint of two ends, left as it is, however near. At a fan, met however near: left a
    // millionth off, the routes out of it were still a slit apart ('Yard R104, three tracks, right' track3: 356 mm3 one
    // way and not the other))
    if (joints.get(i)!.filter((t) => t.m === m).length < 2) return;
    const e = now.get(i)![m], d0 = turn(f[2] - e[2]), dh = Math.abs(d0) < 90 ? d0 : turn(d0 + 180);
    const reach = Math.max(...gr.flatMap((k) => was.get(k)!.map((q) => near(q, e))));
    if (near(e, f) <= 1e-9 && !(Math.abs(dh) > 1e-9 && Math.abs(dh) * reach < 0.6)) return;
    const mine = new Set(gr);
    const moveOf = (a: number): Move => { const c = Math.cos((a * Math.PI) / 180), s = Math.sin((a * Math.PI) / 180); return [f[0] - (e[0] * c - e[1] * s), f[1] - (e[0] * s + e[1] * c), a]; };
    const fits = (mv: Move) => gr.every((k) => {
      const q = was.get(k)!.map((p) => movePose(mv, p));
      // (and no other joint it makes further apart than it was: met at one end, a loop of pieces whose joints don't all
      // close ('T-junction R40 and R56', 0.008 mm) came apart 0.005 mm at the other, a part's rails and bed broken there)
      return q.every((p, n) => near(p, was.get(k)![n]) <= MEET_MOVE) && joints.get(k)!.every(({ m: kk, j, n, opp }) => mine.has(j) || (near(q[kk], now.get(j)![n]) <= Math.max(near(was.get(k)![kk], was.get(j)![n]), MEET_HAIR)
        && (!opp || gap(q[kk], kk, now.get(j)![n]) >= Math.min(0, gap(was.get(k)![kk], kk, was.get(j)![n])) - 1e-9)));
    });
    const mv = [Math.abs(dh) * reach < 0.6 ? dh : 0, 0].map(moveOf).find(fits);
    if (!mv) return;
    for (const k of gr) { out[k] = { ...routes[k], start: movePose(mv, routes[k].start) }; moves[k] = mv; now.set(k, endsOf(out[k])); }
  };
  const placed = new Set([...groups.keys()].filter((g) => groups.get(g)!.some(fixed))), queue = [...placed];
  for (;;) {
    if (!queue.length) { const g = [...groups.keys()].find((k) => !placed.has(k)); if (g === undefined) break; placed.add(g); queue.push(g); }
    const d = queue.shift()!;
    // (each group joined to d not placed yet, in order: onto d's end there)
    for (const g of groups.keys()) {
      if (placed.has(g)) continue;
      const gr = groups.get(g)!, jt = gr.flatMap((i) => joints.get(i)!.filter((t) => root(t.j) === d).map((t) => ({ i, ...t })))[0];
      if (!jt) continue;
      place(gr, jt.i, jt.m, now.get(jt.j)![jt.n]); placed.add(g); queue.push(g);
    }
  }
  return { routes: out, moves };
}
