// Switches that are bought track pieces, as plain straights and curves are
// (build.ts stdCurve): where a design's points are exactly LEGO's switch or
// BrickTracks' R104 switch, those two legs from the toe are the bought piece,
// cut out of the routes before the trackwork is worked out; what's left joins
// it at ordinary track ends. On ballast, its ballast is printed alone, with a
// seat it drops into.
import type { Pose, Route, Segment } from '../route/route';
import { GRADE_APART, heightAt, poseToWorld, routeLength, routePose, sleeperLenOf, worldToPose } from '../route/route';
import type { Split } from '../route/solver';
import { reversedRoute } from '../switch/reverse';
import { subRoute } from '../switch/pieces';
import type { LegoPart } from './build';
import { BRICKTRACKS_SWITCH_FOOTPRINT, LEGO_SWITCH_FOOTPRINT } from './switchfootprints';

/** A switch sold as a track piece: its straight leg and (to the left) its diverging leg, from the toe. */
export interface SwitchKind {
  /** its parts, left and right hand */
  left: LegoPart; right: LegoPart;
  /** the straight leg's length, mm */
  straight: number;
  /** the diverging leg's segments, turning left (mirrored for a right-hand one) */
  branch: Segment[];
  /** its underside's footprint, turning left (switchfootprints.ts): the seat its printed ballast leaves it */
  underside: [number, number][][];
  /** what else needs room beside it, in the toe's frame (x across, + right; y along), turning left: the switch stand's spots */
  extras: [number, number, number, number][];
  /** what of it reaches out past its ballast and needs something under it (the same frame): LEGO's lever housing */
  pads?: [number, number, number, number][];
}

/**
 * LEGO's switch points (53407 left, 53404 right; the same as the old 9 V points' shape): 32 studs straight; the branch
 * R40, out to 36.87 degrees and back to 22.5, ending 32.69 studs on and 12.96 over, so one more R40 curve makes a
 * parallel track 16 studs over. The lever's housing beside the toe, 2 to 5 studs on, out to 10 studs on the branch's side
 * (in its footprint).
 */
export const LEGO_SWITCH: SwitchKind = {
  left: { part: '53407', name: 'Train, Track Plastic (RC Trains) Switch Point Left', qty: 1 },
  right: { part: '53404', name: 'Train, Track Plastic (RC Trains) Switch Point Right', qty: 1 },
  straight: 32 * 8,
  branch: [{ kind: 'arc', radius: 40 * 8, angle: 36.8699 }, { kind: 'arc', radius: 40 * 8, angle: -14.3699 }],
  underside: LEGO_SWITCH_FOOTPRINT,
  extras: [],
  pads: [[-80.25, 32, 16.15, 40.15]],
};

/**
 * The short straight on BrickTracks' R104 pieces that makes them meet the stud grid (mm): their switch's branch an R104
 * curve of 22.5 degrees and then this, ending 40 studs on and 8 over (the BlueBrick library's 40 x 8); their R104B
 * "siding" curve this and then an R104 curve of 11.25, so the switch, an R104B and an R104 make a parallel track 16 studs
 * over and 80 on.
 */
export const BT_LEAD = ((8 - 104 * (1 - Math.cos(Math.PI / 8))) / Math.sin(Math.PI / 8)) * 8;

/**
 * BrickTracks' R104 switch (their R104 switch track kit: a left and a right): 40 studs straight, the branch an R104
 * curve of 22.5 degrees and BT_LEAD on. Its switch stand clips to either side, 4.5 studs from the toe, 3 studs wide, 7 out.
 */
export const BRICKTRACKS_SWITCH: SwitchKind = {
  left: { part: 'BrickTracks R104 switch left', name: 'BrickTracks R104 switch, left (in their R104 switch track kit)', qty: 1, shop: 'bricktracks' },
  right: { part: 'BrickTracks R104 switch right', name: 'BrickTracks R104 switch, right (in their R104 switch track kit)', qty: 1, shop: 'bricktracks' },
  straight: 40 * 8,
  branch: [{ kind: 'arc', radius: 104 * 8, angle: 22.5 }, { kind: 'straight', length: BT_LEAD }],
  underside: BRICKTRACKS_SWITCH_FOOTPRINT,
  extras: [[-80, -24, 24, 48], [24, 80, 24, 48]],
};

/** The polygons cut off past y (each clipped to y <= ymax: Sutherland–Hodgman against one half-plane, fine for a concave outline). */
function clipBelow(polys: [number, number][][], ymax: number): [number, number][][] {
  return polys.map((poly) => {
    const out: [number, number][] = [];
    poly.forEach((p, k) => {
      const q = poly[(k + 1) % poly.length], pin = p[1] <= ymax, qin = q[1] <= ymax;
      if (pin) out.push(p);
      if (pin !== qin) { const t = (ymax - p[1]) / (q[1] - p[1]); out.push([p[0] + t * (q[0] - p[0]), ymax]); }
    });
    return out;
  }).filter((poly) => poly.length >= 3);
}

/**
 * BrickTracks' R104 switch's base "A", studs along from the toe: the points, the first of the switch's two pieces (base
 * "B", the frog, the other 16 studs). Measured from BrickTracks' kit pictures (their parts laid out beside an 8-stud
 * straight), not from the part: 24 of the 40, the joint between their sleepers.
 */
export const BT_BASE_A_STUDS = 24;

/**
 * BrickTracks' R104 switch's base "A" alone (their switch is two pieces: base "A", the points, 24 studs; base "B", the
 * frog, 16 more): bought where it's drawn as a piece of its own (its two legs routes of their own, 24 studs, the routes
 * on from them printed: as MackBricks' double crossover segments for it are), so the points are bought and the rest of
 * the switch printed. Its legs: 24 studs straight, and the branch's R104 curve as far as 24 studs on.
 */
export const BRICKTRACKS_SWITCH_BASE_A: SwitchKind = {
  left: { part: 'BrickTracks R104 switch base A left', name: 'BrickTracks R104 switch, left, base "A" only (in their R104 switch track kit; its base "B" printed)', qty: 1, shop: 'bricktracks' },
  right: { part: 'BrickTracks R104 switch base A right', name: 'BrickTracks R104 switch, right, base "A" only (in their R104 switch track kit; its base "B" printed)', qty: 1, shop: 'bricktracks' },
  straight: BT_BASE_A_STUDS * 8,
  branch: [{ kind: 'arc', radius: 104 * 8, angle: (Math.asin(BT_BASE_A_STUDS / 104) * 180) / Math.PI }],
  underside: clipBelow(BRICKTRACKS_SWITCH_FOOTPRINT, BT_BASE_A_STUDS * 8),
  extras: BRICKTRACKS_SWITCH.extras,
};

/** A bought switch in a design: what it is, and its two legs from the toe (heading away from it). */
export interface BoughtSwitch {
  kind: SwitchKind; hand: 'left' | 'right'; part: LegoPart;
  toe: Pose;
  /** [straight, branch], each from the toe */
  legs: [Route, Route];
  /** the design's routes it takes the place of: [route, s0, s1] */
  covers: [number, number, number][];
  /** drawn merging in (its legs run back from the toe along their routes) */
  merge?: boolean;
  /** the leg whose route runs on through the toe (the other's ends there): the track on from the toe is in line with this one */
  through?: 0 | 1;
}

const mirror = (sg: Segment): Segment => (sg.kind === 'arc' ? { ...sg, angle: -sg.angle } : sg);

/** Does leg (from the toe) run exactly as ref does, as far as ref goes? */
function same(leg: Route, ref: Route) {
  const L = routeLength(ref);
  if (routeLength(leg) < L - 0.01) return false;
  for (let d = 0; d <= L + 1e-6; d += Math.min(8, L - d) || 8) {
    const a = routePose(leg, d), b = routePose(ref, d);
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.3) return false;
    if (d >= L - 1e-6) return Math.abs(((a[2] - b[2] + 540) % 360) - 180) < 0.1;
  }
  return true;
}

/**
 * The design's switches that are bought pieces of these kinds: each split (or merge) whose two routes run on from the
 * toe exactly as the piece's two legs do, with nothing else on it: no other track within its base's reach (half: how
 * far the base reaches each side of a centre line), and not overlapping another.
 */
export function findBoughtSwitches(routes: Route[], splits: Split[], kinds: SwitchKind[], half: number): BoughtSwitch[] {
  const candidates: BoughtSwitch[][] = [];
  for (const sp of splits) {
    const [i, j] = sp.routes, Lj = routeLength(routes[j]);
    // (the legs from the toe: on from it as drawn, or for a merge, back from it)
    const sT = sp.merge ? sp.spans[0][1] : sp.spans[0][0];
    const toe0 = routePose(routes[i], sT), toe: Pose = sp.merge ? [toe0[0], toe0[1], toe0[2] + 180] : toe0;
    const leg = (r: number, s: number, len: number): [Route, [number, number, number]] | undefined => {
      const L = routeLength(routes[r]);
      if (sp.merge) { if (s - len < -1e-6) return undefined; return [reversedRoute(subRoute(routes[r], s - len, s)), [r, s - len, s]]; }
      if (s + len > L + 1e-6) return undefined;
      return [subRoute(routes[r], s, s + len), [r, s, s + len]];
    };
    const sJ = sp.merge ? Lj : 0;
    // (each kind whose legs match, in order: the first that has nothing else on it is bought (below))
    const hits: BoughtSwitch[] = [];
    for (const kind of kinds) {
      let hit: BoughtSwitch | undefined;
      for (const hand of ['left', 'right'] as const) {
        const ref = (segs: Segment[]): Route => ({ id: 'ref', start: toe, segments: segs });
        const refS = ref([{ kind: 'straight', length: kind.straight }]), refB = ref(hand === 'left' ? kind.branch : kind.branch.map(mirror));
        const LB = routeLength(refB);
        // (either route the straight leg, the other the branch)
        for (const [a, sa, b, sb] of [[i, sT, j, sJ], [j, sJ, i, sT]] as const) {
          const ls = leg(a, sa, kind.straight), lb = leg(b, sb, LB);
          if (!ls || !lb || !same(ls[0], refS) || !same(lb[0], refB)) continue;
          hit = { kind, hand, part: kind[hand], toe, legs: [ls[0], lb[0]], covers: [ls[1], lb[1]], merge: !!sp.merge, through: a === i ? 0 : 1 };
        }
        if (hit) break;
      }
      if (!hit) continue;
      // (BrickTracks' base "A" alone only where it's drawn as a piece of its own: each leg ending where its route does,
      // another route on from there as the whole switch's legs go (the printed rest of it, cut there at the joints))
      if (kind === BRICKTRACKS_SWITCH_BASE_A && !baseADrawn(routes, hit)) continue;
      hits.push(hit);
    }
    if (hits.length) candidates.push(hits);
  }
  // (nothing else on it: another track's centre line nearer a leg's than two bases' reach, beside it (not just meeting
  // it at the toe, nor running on from its ends, where the tracks part), and none overlapping another)
  const ends = (b: BoughtSwitch) => [b.toe, ...b.legs.map((l) => routePose(l, routeLength(l)))];
  const boxOf = (pts: Pose[], pad: number) => [Math.min(...pts.map((p) => p[0])) - pad, Math.min(...pts.map((p) => p[1])) - pad, Math.max(...pts.map((p) => p[0])) + pad, Math.max(...pts.map((p) => p[1])) + pad];
  const along = (rt: Route) => { const L = routeLength(rt), n = Math.max(2, Math.ceil(L / 32)); return Array.from({ length: n + 1 }, (_, k) => routePose(rt, (L * k) / n)); };
  const clash = (b: BoughtSwitch) => routes.some((rt, r) => {
    // (only track near it: a big layout's every route against every switch, sample by sample, was slow)
    const lb = boxOf(b.legs.flatMap(along), 2 * half), rb = boxOf(along(rt), 16);
    if (rb[0] > lb[2] || rb[2] < lb[0] || rb[1] > lb[3] || rb[3] < lb[1]) return false;
    const L = routeLength(rt), mine = b.covers.filter((c) => c[0] === r);
    for (let s = 0; s <= L; s += 4) {
      if (mine.some(([, a, c]) => s >= a - 1e-6 && s <= c + 1e-6)) continue;
      const q = routePose(rt, s);
      if (q[0] < lb[0] || q[0] > lb[2] || q[1] < lb[1] || q[1] > lb[3]) continue;
      if (ends(b).some((e) => Math.hypot(e[0] - q[0], e[1] - q[1]) < 16)) continue;
      for (const lg of b.legs) {
        const LL = routeLength(lg);
        // (nearest along the leg; beside it only, not past its toe or in its last stretch, where the legs part)
        let best = Infinity, bs = 0;
        for (let d = 0; d <= LL; d += 4) { const p = routePose(lg, d), dd = Math.hypot(p[0] - q[0], p[1] - q[1]); if (dd < best) { best = dd; bs = d; } }
        if (bs > 4 && bs < LL - 2 * half && best < 2 * half - 2) return true;
      }
    }
    return false;
  });
  // (each split's first kind with nothing else on it, its lever's housing or stand on no other track)
  const found: BoughtSwitch[] = [];
  for (const hits of candidates) { const ok = hits.find((h) => !clash(h) && !reachesTrack(h, routes, half)); if (ok) found.push(ok); }
  // (its ends on the routes where their pieces join, if that's within a hair: forced points' legs meet a route a hair off,
  // and a sliver of track left over there is no piece of anything)
  // (and each leg moved with them, to lie between those joints: the track on from each of its ends meets it there, not
  // a hair past it or short of it (the piece gives that much))
  for (const b of found) {
    const was = b.covers;
    b.covers = b.covers.map(([r, s0, s1]) => [r, snap(routes[r], s0), snap(routes[r], s1)]);
    b.legs = b.legs.map((lg, k) => {
      const [r, s0, s1] = b.covers[k];
      if (s0 === was[k][1] && s1 === was[k][2]) return lg;
      return b.merge ? reversedRoute(subRoute(routes[r], s0, s1)) : subRoute(routes[r], s0, s1);
    }) as [Route, Route];
  }
  const overlaps = (a: BoughtSwitch, b: BoughtSwitch) => a.covers.some(([r, s0, s1]) => b.covers.some(([r2, t0, t1]) => r === r2 && s0 < t1 - 1e-6 && t0 < s1 - 1e-6));
  // (none sharing track with another (each one's legs the other's: neither bought); then none where one already bought
  // stands (footprintsOverlap: undersides, lever housings, a stand with no side left for it), the first kept)
  const kept: BoughtSwitch[] = [];
  for (const b of found.filter((b) => !found.some((c) => c !== b && overlaps(b, c)))) if (!kept.some((k) => footprintsOverlap(k, b))) kept.push(b);
  return kept;
}

/**
 * Does what of the switch reaches out past its base stand on other track's: its lever's housing (LEGO's, 10 studs out,
 * where that track's centre line is further off than two bases), or its stand's spots, both of them (it clips to either
 * side)? half: how far a base reaches each side of its centre line. Track passing over or under it is clear.
 */
function reachesTrack(b: BoughtSwitch, routes: Route[], half: number): boolean {
  const fp = footprint(b);
  if (!fp.pads.length && !fp.extras.length) return false;
  const SLEEPER = 64, z = heightAt(routes[b.covers[0][0]], b.covers[0][b.merge ? 2 : 1]);
  // (other track's centre line near it, a step apart, each with its base's half width; not its own legs)
  const near: { at: Pose; hw: number }[] = [];
  routes.forEach((rt, r) => {
    const L = routeLength(rt), hw = half + (sleeperLenOf(rt, SLEEPER) - SLEEPER) / 2, mine = b.covers.filter((c) => c[0] === r);
    for (let s = 0; s <= L; s += 4) {
      if (mine.some(([, a, c]) => s >= a - 1e-6 && s <= c + 1e-6)) continue;
      const at = routePose(rt, s);
      if (Math.hypot(at[0] - b.toe[0], at[1] - b.toe[1]) < 100 + hw && Math.abs(heightAt(rt, s) - z) < GRADE_APART) near.push({ at, hw });
    }
  });
  if (!near.length) return false;
  // (sampled every 4 mm over the rectangle, 1 mm in from its edges, so one just beside other track is clear; only what's out past
  // the switch's own base: the rest is clash's)
  const on = ([p0, p1, , p3]: [number, number][]) => {
    const u = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), v = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]), nu = Math.ceil((u - 2) / 4), nv = Math.ceil((v - 2) / 4);
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
      const fu = (1 + ((u - 2) * i) / nu) / u, fv = (1 + ((v - 2) * j) / nv) / v;
      const q: [number, number] = [p0[0] + fu * (p1[0] - p0[0]) + fv * (p3[0] - p0[0]), p0[1] + fu * (p1[1] - p0[1]) + fv * (p3[1] - p0[1])];
      if (Math.abs(worldToPose(b.toe, q)[0]) < SLEEPER / 2) continue;
      if (near.some(({ at, hw }) => { const l = worldToPose(at, q); return Math.abs(l[1]) <= 2 && Math.abs(l[0]) < hw; })) return true;
    }
    return false;
  };
  return fp.pads.some(on) || (fp.extras.length > 0 && fp.extras.every(on));
}

/** Is this base "A" drawn as a piece of its own: each leg its whole route (to that route's end), a route on from each end. */
function baseADrawn(routes: Route[], b: BoughtSwitch): boolean {
  return b.covers.every(([r, s0, s1]) => {
    const L = routeLength(routes[r]), endS = b.merge ? s0 : s1;
    if (Math.abs(endS - (b.merge ? 0 : L)) > 0.6) return false;
    const e = routePose(routes[r], endS);
    return routes.some((rt, k) => k !== r && [routePose(rt, 0), routePose(rt, routeLength(rt))].some((f) => Math.hypot(f[0] - e[0], f[1] - e[1]) < 0.6));
  });
}

/** s, moved onto the joint between two of the route's segments (or its end) if one is within 0.6 mm. */
function snap(rt: Route, s: number): number {
  let at = 0;
  for (const sg of [...rt.segments, undefined]) {
    if (Math.abs(at - s) < 0.6) return at;
    if (sg) at += sg.kind === 'straight' ? sg.length : (Math.abs(sg.angle) * Math.PI * sg.radius) / 180;
  }
  return s;
}

/** The routes with the bought switches' stretches cut out: each route in the pieces either side (the first keeps its id). */
export function cutOut(routes: Route[], bought: BoughtSwitch[]): Route[] {
  const out: Route[] = [];
  routes.forEach((rt, r) => {
    const L = routeLength(rt), gone = bought.flatMap((b) => b.covers.filter((c) => c[0] === r).map((c) => [c[1], c[2]] as [number, number])).sort((a, b) => a[0] - b[0]);
    if (!gone.length) { out.push(rt); return; }
    let s = 0, k = 0;
    for (const [a, b] of [...gone, [L, L] as [number, number]]) {
      if (a - s > 1) { out.push({ ...rt, ...subRoute(rt, s, a, k === 0 ? rt.id : `${rt.id}~${k + 1}`) }); k++; }
      s = Math.max(s, b);
    }
  });
  return out;
}

/** Its footprint in plan (mm): its underside's outlines and the holes in them (even-odd: the seat its ballast leaves it), and its extras (the switch stand's spots). */
export function footprint(b: BoughtSwitch): { underside: [number, number][][]; extras: [number, number][][]; pads: [number, number][][] } {
  const flip = b.hand === 'left' ? 1 : -1, at = (q: [number, number]) => poseToWorld(b.toe, [flip * q[0], q[1]]);
  const rects = b.kind.extras.map(([x0, x1, y0, y1]) => ([[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as [number, number][]).map(at));
  const pads = (b.kind.pads ?? []).map(([x0, x1, y0, y1]) => ([[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as [number, number][]).map(at));
  return { underside: b.kind.underside.map((poly) => poly.map(at)), extras: rects, pads };
}

/**
 * Are two bought switches in each other's way: their undersides (holes filled) and lever housings overlapping by more
 * than a sliver (mm², sampled on a 1 mm grid, so ones that only touch, toe to toe or end to end, aren't), or either's
 * stand with no side left for it (it clips to either: each of its spots under the other)?
 */
export function footprintsOverlap(a: BoughtSwitch, b: BoughtSwitch, sliver = 4): boolean {
  const shapes = (polys: [number, number][][]) => polys.map((poly) => ({ poly, box: boxOfPts(poly) }));
  const solid = (s: BoughtSwitch) => { const f = footprint(s); return shapes([...f.underside, ...f.pads]); };
  const sa = solid(a), sb = solid(b);
  if (overlapArea(sa, sb, sliver)) return true;
  const boxed = (s: BoughtSwitch, other: Shape[]) => { const ex = footprint(s).extras; return ex.length > 0 && ex.every((r) => overlapArea(shapes([r]), other, sliver)); };
  return boxed(a, sb) || boxed(b, sa);
}

type Shape = { poly: [number, number][]; box: [number, number, number, number] };

/** Do the two sets of polygons overlap by more than sliver mm² (1 mm grid)? */
function overlapArea(pa: Shape[], pb: Shape[], sliver: number): boolean {
  if (!pa.length || !pb.length) return false;
  const A = unionBox(pa.map((q) => q.box)), B = unionBox(pb.map((q) => q.box));
  const x0 = Math.max(A[0], B[0]), y0 = Math.max(A[1], B[1]), x1 = Math.min(A[2], B[2]), y1 = Math.min(A[3], B[3]);
  if (x0 >= x1 || y0 >= y1) return false;
  const inside = (ps: Shape[], x: number, y: number) => ps.some(({ poly, box }) => x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3] && inPoly(poly, x, y));
  let n = 0;
  for (let x = Math.floor(x0) + 0.5; x < x1; x++) {
    for (let y = Math.floor(y0) + 0.5; y < y1; y++) if (inside(pa, x, y) && inside(pb, x, y) && ++n > sliver) return true;
  }
  return false;
}

const boxOfPts = (pts: [number, number][]): Shape['box'] => [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
const unionBox = (bs: [number, number, number, number][]): [number, number, number, number] => [Math.min(...bs.map((q) => q[0])), Math.min(...bs.map((q) => q[1])), Math.max(...bs.map((q) => q[2])), Math.max(...bs.map((q) => q[3]))];

/** Is (x, y) inside the polygon (even-odd)? */
function inPoly(poly: [number, number][], x: number, y: number): boolean {
  let inn = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inn = !inn;
  }
  return inn;
}
