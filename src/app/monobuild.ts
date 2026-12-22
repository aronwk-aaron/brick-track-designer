// Monorail routes into parts: the routes joined end to end into continuous
// beams (chains), points where one starts on another (monorail_switch.scad),
// the beams cut for the print bed square across with proper monorail ends
// both sides (as LEGO's pieces join), the rack in step all along, and the
// support columns. Runs beside the train track's build (build.ts).
import { arena, type Wasm } from '../geom/kernel';
import { R, Scad, T, type Man } from '../geom/scad';
import { sweepRoute } from '../geom/sweep';
import { stlBytes } from '../geom/stl';
import { bedFit } from '../geom/bedfit';
import { printedWith, support } from '../geom/supports';
import { bankRise, MONO, MONO_DEFAULTS, Mono, type MonoOptions, rackGaps, type RackGap, SUPPORT_DEFAULTS, type SupportOptions, endFrame, placeAt, subOf, supportHeight, supportPart, underLabel } from '../geom/monorail';
import { monoSwitch, type PointsPart, type SwitchPlan, planSwitch } from '../geom/monoswitch';
import { poseToWorld, routeLat, routeLength, routePose, routeSOf, segLength, segStarts, type Pose, type Route } from '../route/route';
import { reversedRoute } from '../switch/reverse';
import { BANK_EASE_PEAK, bankEase, MONO_BANK_MAX, type PieceOptions } from './design';
import type { Piece } from './build';
import { SolidCache } from './solidcache';

const dAng = (a: number, b: number) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);
const near = (p: Pose, q: Pose, tol = 0.05) => Math.hypot(p[0] - q[0], p[1] - q[1]) < tol;

/** A continuous beam: monorail routes joined end to end (a loop if it closes). */
export interface Chain {
  name: string;
  /** the beam's path (a loop's twice round, so any stretch of it is one piece of route) */
  route: Route;
  /** its length (once round) */
  L: number;
  closed: boolean;
  /** the rack's gaps (a loop's twice round) */
  gaps: RackGap[];
  /** its height along it: each route's stretch [s0, s1] and its heights at either end (mm; undefined: not set) */
  prof: { s0: number; s1: number; z0?: number; z1?: number }[];
}

/** The monorail routes joined end to end into chains. */
export function monoChains(routes: Route[]): Chain[] {
  const n = routes.length;
  const endPose = (i: number, e: 0 | 1): Pose => (e === 0 ? routes[i].start : routePose(routes[i], routeLength(routes[i])));
  // (the way out of the route at each end: back from its start, on from its end)
  const outward = (i: number, e: 0 | 1) => (e === 0 ? endPose(i, 0)[2] + 180 : endPose(i, 1)[2]);
  const mate = new Map<string, [number, 0 | 1]>();
  for (let i = 0; i < n; i++) for (const e of [0, 1] as const) {
    if (mate.has(`${i}:${e}`)) continue;
    for (let j = 0; j < n && !mate.has(`${i}:${e}`); j++) for (const f of [0, 1] as const) {
      if ((j === i && f === e) || mate.has(`${j}:${f}`)) continue;
      if (j === i && routes[i].segments.length === 0) continue;
      if (near(endPose(i, e), endPose(j, f)) && dAng(outward(i, e), outward(j, f) + 180) < 0.5) { mate.set(`${i}:${e}`, [j, f]); mate.set(`${j}:${f}`, [i, e]); break; }
    }
  }
  const used = new Set<number>(), chains: Chain[] = [];
  const walk = (i0: number, rev0: boolean) => {
    const parts: { i: number; rev: boolean }[] = [];
    let i = i0, rev = rev0, closed = false;
    for (;;) {
      parts.push({ i, rev }); used.add(i);
      const m = mate.get(`${i}:${rev ? 0 : 1}`);
      if (!m) break;
      if (m[0] === i0 && m[1] === (rev0 ? 1 : 0)) { closed = true; break; }
      if (used.has(m[0])) break;
      i = m[0]; rev = m[1] === 1;
    }
    const rts = parts.map((p) => (p.rev ? reversedRoute(routes[p.i]) : routes[p.i]));
    const once: Route = { id: rts[0].id, start: rts[0].start, segments: rts.flatMap((r) => r.segments) };
    const L = routeLength(once), gaps = rackGaps(once, closed);
    let acc = 0;
    const prof = parts.map((p) => { const rt = routes[p.i], L = routeLength(rt), a = rt.elev, b = rt.elevEnd ?? rt.elev, out = { s0: acc, s1: acc + L, z0: p.rev ? b : a, z1: p.rev ? a : b }; acc += L; return out; });
    chains.push({ name: rts.map((r) => r.id).join('+'), route: closed ? { ...once, segments: [...once.segments, ...once.segments] } : once, L, closed,
      gaps: closed ? [...gaps, ...gaps.map((g) => ({ ...g, s: g.s + L }))] : gaps,
      prof });
  };
  for (let i = 0; i < n; i++) if (!used.has(i) && routes[i].segments.length) {
    if (!mate.has(`${i}:0`)) walk(i, false);
    else if (!mate.has(`${i}:1`)) walk(i, true);
  }
  for (let i = 0; i < n; i++) if (!used.has(i) && routes[i].segments.length) walk(i, false);
  return chains;
}

/** Where a chain's end starts on another chain's middle (points): the toe, and which way the main chain runs from it. */
export interface MonoBranch { main: number; branch: number; toeS: number; dir: 1 | -1; branchEnd: 0 | 1 }
export function monoBranches(chains: Chain[]): MonoBranch[] {
  const out: MonoBranch[] = [];
  chains.forEach((b, bi) => {
    if (b.closed) return;
    for (const e of [0, 1] as const) {
      const q = e === 0 ? b.route.start : routePose(b.route, b.L), leave = e === 0 ? q[2] : q[2] + 180;
      chains.forEach((m, mi) => {
        if (mi === bi || out.some((x) => x.branch === bi && x.branchEnd === e)) return;
        const once: Route = m.closed ? { ...m.route, segments: m.route.segments.slice(0, m.route.segments.length / 2) } : m.route;
        if (Math.abs(routeLat(once, [q[0], q[1]])) > 0.05) return;
        const s = routeSOf(once, [q[0], q[1]]), p = routePose(once, s);
        if (!near(p, q, 0.1)) return;
        const d = dAng(p[2], leave);
        if (d < 0.5 && (m.closed || s <= m.L - 8)) out.push({ main: mi, branch: bi, toeS: s, dir: 1, branchEnd: e });
        else if (d > 179.5 && (m.closed || s >= 8)) out.push({ main: mi, branch: bi, toeS: s, dir: -1, branchEnd: e });
      });
    }
  });
  // (two routes drawn from one point, each a branch of the other: one set of points, the main the straighter one there)
  const bend = (c: Chain, s: number) => { const sg = c.route.segments.find((_, k, all) => { let a = 0; for (let j = 0; j < k; j++) a += segLength(all[j]); return s >= a - 1e-6 && s <= a + segLength(all[k]) + 1e-6; }); return sg && sg.kind === 'arc' ? 1 / sg.radius : 0; };
  return out.filter((x) => {
    const twin = out.find((y) => y !== x && y.main === x.branch && y.branch === x.main);
    if (!twin) return true;
    const bx = bend(chains[x.main], x.toeS), by = bend(chains[twin.main], twin.toeS);
    return bx < by || (bx === by && x.main < twin.main);
  });
}

/** The chain run from s0 the way dir says (+1 along it, -1 back), for length len, as a route starting there; and its rack gaps in that route's s. */
function oriented(c: Chain, s0: number, dir: 1 | -1, len: number): { route: Route; gaps: RackGap[] } {
  if (dir === 1) {
    const route = subOf(c.route, s0, s0 + len);
    return { route, gaps: c.gaps.filter((g) => g.s > s0 - 1 && g.s < s0 + len + 1).map((g) => ({ s: g.s - s0, side: g.side })) };
  }
  const route = reversedRoute(subOf(c.route, s0 - len, s0));
  return { route, gaps: c.gaps.filter((g) => g.s > s0 - len - 1 && g.s < s0 + 1).map((g) => ({ s: s0 - g.s, side: (-g.side) as 1 | -1 })) };
}

/** The angle (degrees) to turn a part so it fits the bed (x by y, either way round), the snuggest that does; undefined if none. */
export function fitAngle(pts: [number, number][], X: number, Y: number): number | undefined {
  let best: number | undefined, bestA = Infinity;
  for (let a = 0; a < 180; a += 1) {
    const c = Math.cos((a * Math.PI) / 180), s = Math.sin((a * Math.PI) / 180);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { const u = x * c + y * s, v = -x * s + y * c; x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v); }
    const w = x1 - x0, h = y1 - y0;
    if (((w <= X && h <= Y) || (w <= Y && h <= X)) && w * h < bestA - 1e-6) { bestA = w * h; best = w <= X && h <= Y ? a : a + 90; }
  }
  // (none at a whole degree: the fit every part's judged by (geom/bedfit.ts), which looks closer; it turns the other way)
  if (best === undefined) { const f = bedFit(pts, X, Y); if (f.fits) best = (180 - f.angle) % 180; }
  return best;
}
/** A stretch of beam's outline in plan (a little past its sides, its tabs past its ends). */
function footprint(rt: Route, a: number, b: number): [number, number][] {
  const pts: [number, number][] = [], n = Math.max(2, Math.ceil((b - a) / 4)), hw = 16.2;
  for (let k = 0; k <= n; k++) {
    const p = routePose(rt, a + ((b - a) * k) / n), c = Math.cos((p[2] * Math.PI) / 180), s = Math.sin((p[2] * Math.PI) / 180);
    for (const o of [-hw, hw]) pts.push([p[0] + o * c, p[1] + o * s]);
  }
  for (const [s0, back] of [[a, -1], [b, 1]] as const) {
    const p = routePose(rt, s0), c = Math.cos((p[2] * Math.PI) / 180), s = Math.sin((p[2] * Math.PI) / 180);
    for (const o of [-12, 12]) pts.push([p[0] + o * c - back * 0.5 * s, p[1] + o * s + back * 0.5 * c]);
  }
  return pts;
}
/** Is the chain straight from c - d to c + d (an end's features all on the straight)? */
function onStraight(rt: Route, c: number, d = MONO.endLen + 2) {
  const st = segStarts(rt);
  return rt.segments.some((sg, i) => sg.kind === 'straight' && st[i] <= c - d + 1e-6 && st[i] + segLength(sg) >= c + d - 1e-6);
}

/**
 * Where to cut a stretch [a, b] of a chain for the bed: whole studs from the
 * chain's start, on straights where it can, at the supports if there are
 * any, the parts as even as they go and as long as fit.
 */
export function planCuts(rt: Route, a: number, b: number, X: number, Y: number, grid: number, supportAt: (s: number) => boolean, avoid?: (s: number) => boolean): number[] {
  const fits = (p: number, q: number) => fitAngle(footprint(rt, p, q), X, Y) !== undefined;
  if (fits(a, b)) return [];
  const minLen = 4 * MONO.stud;
  // (avoid: places never cut at, where there's another (a ramp over a support: Ramp joint over a support, Never cut there))
  const cands = (p: number) => { const out: number[] = []; for (let c = Math.ceil((p + minLen) / grid) * grid; c < b - minLen + 1e-6; c += grid) if (!avoid?.(c)) out.push(c); return out; };
  const reach = (p: number) => { let m: number | undefined; for (const c of cands(p)) { if (fits(p, c)) m = c; else if (m !== undefined && c - m > 64) break; } return m; };
  const score = (c: number, target: number) => -Math.abs(c - target) / MONO.stud + (onStraight(rt, c) ? 6 : 0) + (supportAt(c) ? 4 : 0);
  // greedy, the furthest that fits (with a little give for a better place): how many parts it takes
  const greedy = () => {
    const out: number[] = [];
    let p = a;
    while (!fits(p, b)) {
      const m = reach(p);
      if (m === undefined) return undefined;
      const opts = cands(p).filter((c) => c <= m && c >= m - 0.3 * (m - p) && fits(p, c));
      const c = opts.reduce((x, y) => (score(y, m) > score(x, m) ? y : x), m);
      out.push(c); p = c;
    }
    return out;
  };
  const g = greedy();
  if (!g) { const mid = Math.round((a + b) / 2 / grid) * grid; return mid > a && mid < b ? [mid] : []; }
  // even parts: each cut near its share of the length, where it's best
  const n = g.length + 1, out: number[] = [];
  let p = a;
  for (let k = 1; k < n; k++) {
    const target = a + ((b - a) * k) / n, m = reach(p);
    if (m === undefined) return g;
    const opts = cands(p).filter((c) => c <= m && Math.abs(c - target) <= 6 * MONO.stud && fits(p, c));
    if (!opts.length) return g;
    const c = opts.reduce((x, y) => (score(y, target) > score(x, target) ? y : x));
    out.push(c); p = c;
  }
  return fits(p, b) ? out : g;
}

// (its solids kept by what they're built from, each owned by its entry and deleted with it: solidcache.ts)
const solids = new SolidCache(400);
const cached = <V>(key: string, f: () => V): V => solids.get(key, f);
export function clearMonoCache() { solids.clear(); }
function meshPositions(wm: { triVerts: Uint32Array; vertProperties: Float32Array; numProp: number }, dz = 0) {
  const tv = wm.triVerts, vp = wm.vertProperties, np = wm.numProp, out = new Float32Array(tv.length * 3);
  for (let i = 0, o = 0; i < tv.length; i++, o += 3) { const b = tv[i] * np; out[o] = vp[b]; out[o + 1] = vp[b + 1]; out[o + 2] = vp[b + 2] + dz; }
  return out;
}
interface Baked { positions: Float32Array; supports?: Float32Array; stl: Uint8Array; volume: number; box: { min: number[]; max: number[] } }
/** A part baked: its triangles in the design (raised dz), its STL turned by `turn` degrees to fit the bed. */
function bake(m: Man, turn = 0, dz = 0): Baked {
  const wm = m.getMesh(), local = turn ? m.rotate([0, 0, -turn]) : m;
  return { positions: meshPositions(wm, dz), stl: stlBytes(turn ? local.getMesh() : wm, true), volume: m.volume(), box: m.boundingBox() };
}

/** Half a support's top and its clearance (its top 2 studs less 0.2 square): a pad's half-width, and half-length along the beam. */
const PAD_HW = MONO.stud + 0.1;
/** (mm) A ramp's breakaway ribs stop this far under what they hold. */
const RIB_GAP = 0.25;
/** The least beam left over a pad let up into it (mm, under the running surface). */
const PAD_ROOF = 2;
/**
 * A ramp's level pad over a support (as LEGO's ramps 2677 and 2678 have one
 * mid-way, a 2 x 2 plate's underside set level in the sloping beam): the
 * support's top is level at H, a whole number of plates, and the beam meets
 * it there: cut away below H over the top (a pocket up into the beam), built
 * down to H where the beam's above it (a boss under it), and the studs'
 * places cut straight up from H. In P's frame (x across, y along the beam):
 * y0 to y1 long, n = 2 a whole pad mid-part, n = 1 half of one at a part's
 * end (the support under the joint, two studs in each part; end: which, the
 * part's start 0 or its far end 1), cy the studs' middle, depth how far up
 * they're cut.
 */
interface Pad { P: Pose; y0: number; y1: number; H: number; n: 1 | 2; cy: number; depth: number; end?: 0 | 1 }

/**
 * A ramp part: the level part (its beam, rack, ends and side studs just as
 * the level track's) refined, then each point lifted by the ramp's height
 * where it is along it (z(s), s along sub), so the beam rises with its
 * cross-section upright, its ends square; then its pads (level, over the
 * supports). Printed tilted so the line between its ends lies level (the
 * least height off the bed), on thin breakaway ribs under the rest of its
 * curve, 0.25 mm below it (and below each pad: under its rim where it hangs
 * below the beam, and under the tube or pin between its studs). The ribs are
 * its supports, carried with it as any part's (supports.ts).
 */
function bakeRamp(scad: Scad, mono: Mono, flat: Man, sub: Route, z: (s: number) => number, turn0: number, X: number, Y: number, pads: Pad[] = []): Baked {
  const L = routeLength(sub);
  const zOf = (x: number, y: number) => z(Math.min(L, Math.max(0, routeSOf(sub, [x, y]))));
  const lift = (m: Man) => m.refineToLength(2).warp((v) => { v[2] += zOf(v[0], v[1]); });
  const box = (p: Pad, grow: number, y0: number, y1: number, z0: number, z1: number) => placeAt(T(scad.cube([2 * (PAD_HW + grow), y1 - y0, z1 - z0]), [-PAD_HW - grow, y0, z0]), p.P);
  let world = lift(flat);
  if (pads.length) {
    const adds: Man[] = [], cuts: Man[] = [];
    for (const p of pads) {
      // (the boss: the pad's column from H up, as far as the beam's underside (what's under the beam there, lifted as it
      // is); mid-part a little into it, through the label cut under it there (1 mm), which would be left as hollows over the pad)
      const boss = scad.intersection(box(p, 0, p.y0, p.y1, p.H, p.H + 60), lift(box(p, 1, p.y0 - 1, p.y1 + 1, -60, p.n === 2 ? 1.1 : 0.02)));
      if (!boss.isEmpty() && boss.volume() > 1e-3) adds.push(boss);
      // (the pocket: nothing of the beam below H over the support's top; a half pad's open to its end)
      cuts.push(box(p, 0, p.n === 1 ? p.y0 - 1 : p.y0, p.y1, p.H - 60, p.H));
      cuts.push(placeAt(T(mono.antistuds(p.n, p.depth), [0, p.cy, p.H]), p.P));
    }
    world = scad.difference(scad.union([world, ...adds]), cuts);
  }
  // (the print: the ends' line level; the bed under the lowest of the curve, and of a pad that hangs below the beam,
  // under that line. An end with a pad under it: the line from the pad's underside instead, if the part lies lower so)
  const pA = routePose(sub, 0), pB = routePose(sub, L), run = Math.hypot(pB[0] - pA[0], pB[1] - pA[1]) || 1;
  const dir: [number, number] = [(pB[0] - pA[0]) / run, (pB[1] - pA[1]) / run];
  const along = (q: [number, number]) => (q[0] - pA[0]) * dir[0] + (q[1] - pA[1]) * dir[1];
  const lie = (zA: number, zB: number) => {
    const chord = (q: [number, number]) => zA + ((zB - zA) * along(q)) / run;
    let drop = 0, rise = -Infinity;
    for (let k = 0; k <= 64; k++) { const sv = (L * k) / 64, q = routePose(sub, sv), d = chord([q[0], q[1]]) - z(sv); drop = Math.max(drop, d); rise = Math.max(rise, -d); }
    for (const p of pads) for (const x of [-PAD_HW, PAD_HW]) for (const y of [p.y0, p.y1]) drop = Math.max(drop, chord(poseToWorld(p.P, [x, y])) - p.H);
    return { zA, th: Math.atan2(zB - zA, run), chord, drop, tall: (drop + rise) * Math.cos(Math.atan2(zB - zA, run)) };
  };
  const endZ = (e: 0 | 1) => Math.min(z(e ? L : 0), ...pads.filter((p) => p.end === e).map((p) => p.H));
  const plain = lie(z(0), z(L)), padded = pads.some((p) => p.end !== undefined) ? lie(endZ(0), endZ(1)) : plain;
  const { zA, th, chord, drop } = padded.tall < plain.tall - 1e-6 ? padded : plain;
  const ribs: Man[] = [];
  for (let sv = 3; sv <= L - 3; sv += 6) {
    const q = routePose(sub, sv), gap = z(sv) - (chord([q[0], q[1]]) - drop);
    if (gap < 1) continue;
    // (its top level, RIB_GAP under the lowest of the beam over it: measured at its middle, its downhill edge came within 0.13 of a steep ramp)
    const w2 = MONO.beamHw - 1.5, bed = chord([q[0], q[1]]) - drop;
    const low = Math.min(...[-w2, w2].flatMap((x) => [-0.3, 0.3].map((y) => zOf(...poseToWorld(q, [x, y])))));
    if (low - bed - RIB_GAP < 0.3) continue;
    const rib = scad.cube([2 * w2, 0.6, low - bed - RIB_GAP]);
    ribs.push(T(R(T(rib, [-w2, -0.3, 0]), [0, 0, q[2]]), [q[0], q[1], bed]));
  }
  // (the pads' own ribs, up to each pad's level underside: the beam's ribs kept out of its column)
  const padRibs: Man[] = [];
  for (const p of pads) {
    const rim = [p.y0 + 0.8, p.y1 - 0.8], mid = p.n === 2 ? [p.cy - 2.4, p.cy, p.cy + 2.4] : [p.cy];
    for (const y of [...rim, ...mid]) {
      const q = poseToWorld(p.P, [0, y]), bed = chord(q) - drop, h = p.H - RIB_GAP - bed;
      // (under the rim only where it hangs below the beam: in a pocket it's held by the pocket's sides)
      if (h < 0.3 || (rim.includes(y) && zOf(q[0], q[1]) < p.H - 0.5)) continue;
      padRibs.push(placeAt(T(scad.cube([2 * (PAD_HW - 0.3), 0.6, h]), [-PAD_HW + 0.3, y - 0.3, bed]), p.P));
    }
  }
  const beamRibs = ribs.length && pads.length ? [scad.difference(scad.union(ribs), pads.map((p) => box(p, 0.3, p.y0 - 0.3, p.y1 + 0.3, -1000, 2000)))] : ribs;
  const { file, supports } = beamRibs.length || padRibs.length ? printedWith(scad.w, scad.union([world, ...[...beamRibs, ...padRibs].map((m) => support(scad, m))])) : { file: world, supports: undefined };
  // (tilted about the horizontal line through the start square to the run, by the chord's angle)
  const c = Math.cos(-th), sn = Math.sin(-th);
  const print = file.warp((v) => {
    const a2 = (v[0] - pA[0]) * dir[0] + (v[1] - pA[1]) * dir[1], zz = v[2] - zA;
    const a3 = a2 * c - zz * sn, z3 = a2 * sn + zz * c;
    v[0] += (a3 - a2) * dir[0]; v[1] += (a3 - a2) * dir[1]; v[2] = z3 + zA;
  });
  // (turned to fit the bed as it prints: tilted, it's longer in plan than its stretch of track (a 32-stud ramp 266 mm,
  // its file lay along a 256 mm bed and over it))
  const turn = fitAngle(outline(print), X, Y) ?? turn0;
  const local = turn ? print.rotate([0, 0, -turn]) : print;
  return { positions: meshPositions(world.getMesh(), 0), ...(supports && { supports: meshPositions(supports.getMesh(), 0) }), stl: stlBytes(local.getMesh(), true), volume: world.volume(), box: world.boundingBox() };
}

/** The steepest a banked beam's outer edge climbs along a transition, at its steepest: 1 mm in this many. */
export const MONO_BANK_CLIMB = 8;
/** The tilt advised at most (degrees): what ran well in a reference design's tests. */
export const MONO_BANK_ADVISED = 10;
/** A banked stretch of a chain: from a to b (its s), which way it leans (+1 a left curve), its tilt mid-way (degrees) and what was asked, each transition's length. */
export interface BankZone { a: number; b: number; sign: 1 | -1; peak: number; want: number; ramp: number }
/**
 * Where a chain's beam is banked, and how much: each run of curves the same way (and the same tilt: `deg`, or a
 * curve's own, its roll), less the stretches that stay level (`level`: points, crossings, ramps, with an end's
 * length either side; and an end's length at each end of an open beam, where it joins other track). Along each the
 * tilt eases in from level over a transition and out again over another (bankEase: no kink), both inside the curve,
 * so wherever a banked stretch ends the beam is level. A transition is `rampMm` long, or longer where the outer
 * edge would climb steeper than 1 in MONO_BANK_CLIMB; a stretch too short for two of them tilts less (in
 * proportion: as gentle as asked). A loop's zones are in its route twice round.
 */
export function monoBankZones(c: Chain, deg: number, rampMm: number, level: [number, number][] = []): BankZone[] {
  const st = segStarts(c.route), span = c.closed ? 2 * c.L : c.L, E = MONO.endLen;
  const runs: { a: number; b: number; sign: 1 | -1; want: number }[] = [];
  c.route.segments.forEach((sg, i) => {
    if (sg.kind !== 'arc') return;
    const want = Math.min(MONO_BANK_MAX, Math.max(0, sg.roll?.length ? Math.abs(sg.roll[0][1]) : deg)), sign = sg.angle > 0 ? 1 : -1, a = st[i], b = a + segLength(sg), last = runs[runs.length - 1];
    if (last && Math.abs(last.b - a) < 1e-6 && last.sign === sign && last.want === want) last.b = b; else runs.push({ a, b, sign, want });
  });
  const flat: [number, number][] = level.flatMap(([p, q]): [number, number][] => (c.closed ? [-c.L, 0, c.L, 2 * c.L] : [0]).map((k) => [p + k - E, q + k + E]));
  if (!c.closed) flat.push([-1, E], [span - E, span + 1]);
  flat.sort((x, y) => x[0] - y[0]);
  const out: BankZone[] = [];
  for (const r of runs) {
    if (!(r.want > 0)) continue;
    let p = r.a;
    const piece = (a: number, b: number) => {
      const len = b - a;
      if (len < 4 * MONO.stud) return;
      const need = Math.max(rampMm, BANK_EASE_PEAK * MONO_BANK_CLIMB * bankRise(r.want)), ramp = Math.min(need, len / 2, c.closed ? c.L / 2 : Infinity);
      out.push({ a, b, sign: r.sign, want: r.want, peak: (r.want * ramp) / need, ramp });
    };
    for (const [x, y] of flat) { if (y <= p || x >= r.b) continue; if (x > p) piece(p, x); p = Math.max(p, y); }
    if (p < r.b) piece(p, r.b);
  }
  return out;
}
/** A chain's tilt at s (degrees, signed: + a left curve's, the right side up). */
export function monoBankAt(c: Chain, zones: BankZone[], s: number): number {
  if (!zones.length) return 0;
  const x = c.closed ? ((((s - c.L / 2) % c.L) + c.L) % c.L) + c.L / 2 : s;
  const z = zones.find((q) => x > q.a && x < q.b);
  return z ? z.sign * z.peak * Math.min(bankEase((x - z.a) / z.ramp), bankEase((z.b - x) / z.ramp)) : 0;
}

/** The monorail settings from the piece options. */
export function monoOptions(o: Partial<PieceOptions>): MonoOptions {
  return { endStuds: o.monoEndStuds ?? MONO_DEFAULTS.endStuds, axleHoles: o.monoAxleHoles ?? MONO_DEFAULTS.axleHoles, legoAntistud: o.monoLegoAntistud ?? MONO_DEFAULTS.legoAntistud,
    axleLengthStuds: o.monoAxleLengthStuds ?? MONO_DEFAULTS.axleLengthStuds, axleFit: o.axleFit ?? MONO_DEFAULTS.axleFit, holeFit: o.monoAntistudFit ?? MONO_DEFAULTS.holeFit };
}
export function supportOptions(o: Partial<PieceOptions>): SupportOptions {
  return { bricks: o.monoSupportBricks ?? SUPPORT_DEFAULTS.bricks, plates: o.monoSupportPlates ?? SUPPORT_DEFAULTS.plates, baseXStuds: o.monoSupportBaseXStuds ?? SUPPORT_DEFAULTS.baseXStuds,
    baseYStuds: o.monoSupportBaseYStuds ?? SUPPORT_DEFAULTS.baseYStuds, antistud: o.monoSupportAntistud ?? SUPPORT_DEFAULTS.antistud, baseStuds: o.monoSupportBaseStuds ?? SUPPORT_DEFAULTS.baseStuds,
    solid: o.monoSupportSolid ?? SUPPORT_DEFAULTS.solid };
}

export interface MonoResult {
  pieces: Piece[]; volume: number; warnings: string[];
  issues: { at: [number, number]; r: number; text: string }[];
  /** the points' toes (mm), for the plan */
  splits: [number, number][];
}
/** The train track, to warn where a monorail beam runs into it: its routes, half-width and top. */
export interface TrainNear { routes: Route[]; half: number; top: number }

/**
 * Build the monorail routes (in mm). designName: engraved under each part
 * with its own name (labels permitting). pointsOnly: only as far as where
 * its points are (splits) and what's said of the heights, for the plan; no
 * parts built.
 */
export function buildMonorail(w: Wasm, routes: Route[], o: Partial<PieceOptions>, designName: string | undefined, train: TrainNear | undefined, report: (what: string) => void = () => {}, pointsOnly = false): MonoResult {
  const scad = new Scad(w), mo = monoOptions(o), so = supportOptions(o), mono = new Mono(scad, mo);
  const X = o.printBedX ?? 256, Y = o.printBedY ?? 256, grid = MONO.stud;
  const every = Math.max(0, Math.round(o.monoSupportStuds ?? 0)) * MONO.stud, elev0 = every ? supportHeight(so) : 0;
  const labels = o.monoLabels ?? 'name';
  const fit = o.monoSwitchFit ?? 0.3;
  const res: MonoResult = { pieces: [], volume: 0, warnings: [], issues: [], splits: [] };
  const chains = monoChains(routes);
  if (!chains.length) return res;
  // (each beam's height: its routes' own, else the supports' (with supports), else on the baseplate)
  const issue = (at: [number, number], r: number, text: string) => res.issues.push({ at, r, text });
  const studs = (q: [number, number]) => `${(q[0] / 8).toFixed(0)}, ${(q[1] / 8).toFixed(0)}`;
  // (its height at s along it: a route's own, eased from its start height to its end height (level at both ends:
  // no kink where it meets the next), else the supports' height (with supports), else on the baseplate)
  // (LEGO's own ramps' shape (2677 and 2678, from their LDraw models): two parabolas, the lower curving up from level
  // to its steepest where they meet, the upper back to level; the slope changes evenly all the way)
  const ease = (t: number) => { const u = Math.min(1, Math.max(0, t)); return u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u); };
  const zAt = (ci: number, s: number) => {
    const c = chains[ci], sw = c.closed ? ((s % c.L) + c.L) % c.L : Math.min(c.L, Math.max(0, s));
    const p = c.prof.find((q) => sw >= q.s0 - 1e-6 && sw <= q.s1 + 1e-6) ?? c.prof[c.prof.length - 1];
    if (p.z0 === undefined) return elev0;
    return p.z0 + ((p.z1 ?? p.z0) - p.z0) * ease((sw - p.s0) / Math.max(1e-9, p.s1 - p.s0));
  };
  const zRange = (ci: number, a: number, b: number) => { let lo = Infinity, hi = -Infinity; for (let k = 0; k <= 40; k++) { const z = zAt(ci, a + ((b - a) * k) / 40); lo = Math.min(lo, z); hi = Math.max(hi, z); } return [lo, hi]; };
  const elevOf = (ci: number) => zRange(ci, 0, chains[ci].L)[1];
  // (the steepest a ramp may climb: LEGO's own, 21.3° where its two ramp pieces meet (5 bricks up over 32 studs each);
  // the parabolas' steepest is twice the ramp's average)
  const MAX_GRADE = Math.tan((21.34 * Math.PI) / 180);
  chains.forEach((c, ci) => {
    c.prof.forEach((p, k) => {
      const q = c.prof[k + 1] ?? (c.closed ? c.prof[0] : undefined);
      const end = p.z1 ?? p.z0 ?? elev0, start = q ? q.z0 ?? elev0 : end;
      if (q && Math.abs(end - start) > 0.01) {
        const at = routePose(c.route, p.s1);
        issue([at[0], at[1]], 48, 'The monorail\'s height jumps here: one route ends at a different height from where the next starts');
        res.warnings.push(`monorail ${c.name}: its height jumps at ${studs([at[0], at[1]])} (studs), from ${(end / 3.2).toFixed(0)} to ${(start / 3.2).toFixed(0)} plates: make the routes meet at the same height (a route can ramp: set its end height)`);
      }
      const dz = Math.abs((p.z1 ?? p.z0 ?? 0) - (p.z0 ?? 0)), grade = (2 * dz) / Math.max(1, p.s1 - p.s0);
      if (grade > MAX_GRADE + 1e-6) {
        const at = routePose(c.route, (p.s0 + p.s1) / 2);
        issue([at[0], at[1]], 64, `A monorail ramp too steep: ${(Math.atan(grade) * 180 / Math.PI).toFixed(0)}° at its steepest (LEGO's ramps: 21°)`);
        res.warnings.push(`a monorail ramp at ${studs([at[0], at[1]])} (studs) is ${(Math.atan(grade) * 180 / Math.PI).toFixed(0)}° at its steepest, steeper than LEGO's monorail ramps (21°): the motor may slip; make it at least ${Math.ceil((2 * dz) / MAX_GRADE / 8)} studs long for that rise (LEGO's: 64 studs for 10 bricks)`);
      }
    });
    if (elevOf(ci) > 0 && !every) res.warnings.push(`monorail ${c.name} is raised ${(elevOf(ci) / 3.2).toFixed(0)} plates with nothing under it: set Support every (Settings › Monorail)`);
  });

  // ---- points: where a chain starts (or ends) on another, monorail_switch.scad's switch ----
  const branches = monoBranches(chains);
  // (each chain's stretches the switches take: [a, b] in its s)
  const taken: [number, number][][] = chains.map(() => []);
  const switches: { plan: SwitchPlan; P: Pose; key: string; elev: number }[] = [];
  for (const br of branches) {
    const M = chains[br.main], B = chains[br.branch];
    // (both run from the toe: LEGO's points, 32 studs of the main and the branch as far as LEGO's end)
    let ms0 = br.toeS;
    if (M.closed) { ms0 = ((ms0 % M.L) + M.L) % M.L; if (br.dir === -1) ms0 += M.L; }
    const mainRoom = M.closed ? M.L - 64 : br.dir === 1 ? M.L - ms0 : ms0;
    const main = oriented(M, ms0, br.dir, Math.max(0, mainRoom));
    const bo = br.branchEnd === 0 ? oriented(B, 0, 1, B.L) : oriented(B, B.L, -1, B.L);
    const plan = planSwitch(main.route, main.gaps, bo.route, bo.gaps);
    const toe = routePose(M.route, br.toeS);
    if (!plan) { res.warnings.push(`monorail points at ${studs([toe[0], toe[1]])} (studs): points are LEGO's own shape, and these routes aren't: the main route straight for 32 studs from where they part, the branch ending 20 studs on and 8 studs to the side, turned 45° (start from the Monorail points templates); not built`); continue; }
    const P = routePose(M.route, ms0);
    const Pd: Pose = br.dir === 1 ? P : [P[0], P[1], P[2] + 180];
    // (what it takes of each chain)
    taken[br.main].push(br.dir === 1 ? [ms0, ms0 + plan.mainLen] : [ms0 - plan.mainLen, ms0]);
    const bl = plan.branchLen;
    taken[br.branch].push(br.branchEnd === 0 ? [0, bl] : [B.L - bl, B.L]);
    res.splits.push([toe[0], toe[1]]);
    const elev = zAt(br.main, ms0);
    switches.push({ plan, P: Pd, elev, key: JSON.stringify({ m: plan.main.segments, b: plan.branch.segments, gm: plan.gm, gb: plan.gb, hand: plan.hand, fit, mo, elev }) });
  }
  if (pointsOnly) return res;

  // ---- level crossings: where two beams (or one coming back) cross at an angle, a piece of its own ----
  // (both beams through it, each with proper ends on its arms; each rack's ridge cut back where it's on the other beam,
  // the middle flat, so either train runs across: its gear coasts over the gap)
  const crossings: { at: [number, number]; arms: { c: number; a: number; b: number }[] }[] = [];
  /** where beams cross at heights too close to pass: said once, as that (not again as beams running along each other) */
  const tooClose: [number, number][] = [];
  {
    const poly = chains.map((c) => { const out: { q: Pose; s: number }[] = []; for (let s2 = 0; s2 <= c.L + 1e-6; s2 += 2) out.push({ q: routePose(c.route, s2), s: s2 }); return out; });
    const hits: { at: [number, number]; ci: number; si: number; cj: number; sj: number; ang: number }[] = [];
    for (let ci = 0; ci < chains.length; ci++) for (let cj = ci; cj < chains.length; cj++) {
      const P = poly[ci], Q = poly[cj];
      for (let i = 0; i + 1 < P.length; i++) for (let j = cj === ci ? i + 2 : 0; j + 1 < Q.length; j++) {
        const a = P[i].q, b = P[i + 1].q, c2 = Q[j].q, d = Q[j + 1].q;
        if (Math.max(a[0], b[0]) < Math.min(c2[0], d[0]) || Math.max(c2[0], d[0]) < Math.min(a[0], b[0]) || Math.max(a[1], b[1]) < Math.min(c2[1], d[1]) || Math.max(c2[1], d[1]) < Math.min(a[1], b[1])) continue;
        const r = [b[0] - a[0], b[1] - a[1]], t2 = [d[0] - c2[0], d[1] - c2[1]], den = r[0] * t2[1] - r[1] * t2[0];
        if (Math.abs(den) < 1e-9) continue;
        const u = ((c2[0] - a[0]) * t2[1] - (c2[1] - a[1]) * t2[0]) / den, v = ((c2[0] - a[0]) * r[1] - (c2[1] - a[1]) * r[0]) / den;
        if (u < 0 || u > 1 || v < 0 || v > 1) continue;
        const si = P[i].s + 2 * u, sj = Q[j].s + 2 * v;
        if (ci === cj && Math.abs(si - sj) < 64) continue;
        const ang = Math.abs((((P[i].q[2] - Q[j].q[2]) % 180) + 180) % 180);
        hits.push({ at: [a[0] + r[0] * u, a[1] + r[1] * u], ci, si, cj, sj, ang: Math.min(ang, 180 - ang) });
      }
    }
    for (const h of hits) {
      // (beams at different heights pass over each other: a crossing only at the same height, a warning if too close to clear)
      const dz = Math.abs(zAt(h.ci, h.si) - zAt(h.cj, h.sj));
      if (dz >= MONO.ridgeTop + 3) continue;
      if (dz > 0.01 && res.issues.some((q) => Math.hypot(q.at[0] - h.at[0], q.at[1] - h.at[1]) < 32)) continue;
      if (dz > 0.01) { if (h.ang >= 15) tooClose.push(h.at); issue(h.at, 48, 'Monorail beams cross here at heights too close to pass'); res.warnings.push(`monorail beams cross at ${studs(h.at)} (studs) ${(dz / 3.2).toFixed(0)} plates apart in height: too close to pass over each other (5 plates at least), and not level for a crossing`); continue; }
      if (crossings.some((x) => Math.hypot(x.at[0] - h.at[0], x.at[1] - h.at[1]) < 32)) continue;
      if (res.splits.some((t) => Math.hypot(t[0] - h.at[0], t[1] - h.at[1]) < 400)) continue;
      if (h.ang < 15) { issue(h.at, 48, 'Monorail beams cross here at too shallow an angle for a crossing'); res.warnings.push(`monorail beams cross at ${studs(h.at)} (studs) at ${h.ang.toFixed(0)}°: too shallow for a level crossing (15° at least)`); continue; }
      // (each arm long enough for the other beam's width at this angle and a proper end beyond, on whole studs)
      const half = (MONO.beamHw + 2) / Math.sin((h.ang * Math.PI) / 180) + MONO.endLen + 4;
      const arm = (c: number, s2: number) => {
        const C = chains[c], a = Math.floor((s2 - half) / grid) * grid, b = Math.ceil((s2 + half) / grid) * grid;
        return C.closed ? { c, a: a < 0 ? a + C.L : a, b: a < 0 ? b + C.L : b } : { c, a: Math.max(0, a), b: Math.min(C.L, b) };
      };
      const arms = [arm(h.ci, h.si), arm(h.cj, h.sj)];
      crossings.push({ at: h.at, arms });
      for (const x of arms) taken[x.c].push([x.a, x.b]);
    }
  }

  // (how much higher the beam is y along it from where a support stands, at each of SUP_YS: a ramp's slope changes all
  // the way, so its underside over a support's top isn't a plane)
  const SUP_YS = Array.from({ length: 9 }, (_, k) => -10 + 2.5 * k);
  const levelAt = (ci: number, sv: number) => SUP_YS.every((y) => Math.abs(zAt(ci, sv + y) - zAt(ci, sv)) < 1e-3 * Math.max(1, Math.abs(y)));
  // (Ramp joint over a support: 'axles', the ends keep their axle holes and the support under a joint stands under the
  // beam; 'noaxles', the two ends there without them, its pad let up into the beam as mid-part; 'apart', a ramp never cut
  // within a stud and a half of an end's length of a support, so every one's mid-part)
  const rampJoint = o.monoRampJoint ?? 'axles';
  // ---- the plain beam: each chain's stretches outside the switches, cut for the bed ----
  // ---- banked curves: the tilt asked for (the design's, or a curve's own) ----
  const bankDeg = Math.min(MONO_BANK_MAX, Math.max(0, o.monoBank ?? 0)), bankRamp = Math.min(64, Math.max(4, o.monoBankRampStuds ?? 20)) * MONO.stud;
  const tilts = chains.flatMap((c) => c.route.segments.flatMap((sg) => (sg.kind !== 'arc' ? [] : [sg.roll?.length ? Math.min(MONO_BANK_MAX, Math.abs(sg.roll[0][1])) : bankDeg])));
  const bankMax = Math.max(0, ...tilts), anyBank = bankMax > 0;
  type Part = { c: number; a: number; b: number };
  const parts: Part[] = [];
  const supportsAt: { c: number; s: number; H?: number }[] = [];
  chains.forEach((c, ci) => {
    const tk = [...taken[ci]].map(([p, q]) => (c.closed ? [((p % c.L) + c.L) % c.L, ((p % c.L) + c.L) % c.L + (q - p)] : [p, q]) as [number, number]).sort((x, y) => x[0] - y[0]);
    // free stretches
    const free: [number, number][] = [];
    if (!c.closed) {
      let p = 0;
      for (const [x, y] of tk) { if (x > p + 1) free.push([p, x]); p = Math.max(p, y); }
      if (c.L > p + 1) free.push([p, c.L]);
    } else if (tk.length) {
      for (let k = 0; k < tk.length; k++) { const y = tk[k][1], x = k + 1 < tk.length ? tk[k + 1][0] : tk[0][0] + c.L; if (x > y + 1) free.push([y, x]); }
    } else {
      // a loop on its own: opened at a good place (a straight, at a support if any), cut there
      let seam = 0, best = -Infinity;
      for (let s = 0; s < c.L; s += grid) { const sc = (onStraight(c.route, s + c.L) ? 6 : 0) + (every && Math.abs(s / every - Math.round(s / every)) < 1e-6 ? 4 : 0); if (sc > best) { best = sc; seam = s; } }
      free.push([seam, seam + c.L]);
    }
    // supports: every so many studs from the chain's start (a loop's: round it)
    if (every) {
      const lim = c.closed ? c.L - every / 2 : c.L + 1e-6;
      for (let s = 0; s <= lim; s += every) supportsAt.push({ c: ci, s });
      if (!c.closed && c.L - Math.floor(c.L / every) * every > 2 * MONO.stud) supportsAt.push({ c: ci, s: c.L });
    }
    const supAt = (s: number) => supportsAt.some((q) => q.c === ci && (Math.abs(q.s - s) < 1e-6 || (c.closed && Math.abs(q.s + c.L - s) < 1e-6)));
    for (const [a, b] of free) {
      // (the cuts on whole studs from the chain's start)
      const nearSup = (s: number) => supportsAt.some((q) => q.c === ci && [q.s, q.s + c.L, q.s - c.L].some((x) => Math.abs(x - s) < 1.5 * MONO.endLen + 1e-6) && !levelAt(ci, q.s));
      const cuts = planCuts(c.route, a, b, X, Y, grid, supAt, rampJoint === 'apart' ? nearSup : undefined);
      const bounds = [a, ...cuts, b];
      for (let k = 0; k + 1 < bounds.length; k++) parts.push({ c: ci, a: bounds[k], b: bounds[k + 1] });
    }
  });
  /**
   * How tall a support under a ramp stands (its top level, whole plates), mid-part or under a joint (end): the highest
   * whole plate that fits. Mid-part as LEGO's ramps' pads: up in the beam, as high as clears the beam all over its top
   * (LEGO's 2677: 5 plates up 16 studs along; 2678: a brick below its top end), while PAD_ROOF of beam is left over its
   * studs; under a joint under the beam (the ends' axle holes are just above their anti-studs), 0.3 into it at most (where a
   * ramp starts down from a level part, whose own underside is the support's top), and so too mid-part where the ramp's
   * all but level (where it starts and ends): the plate the level track beside it stands on. None (0) where the beam's
   * too low for one: under 2 plates up, or into the support's base (its plate and the studs on it).
   */
  const PAD_STUDS = Math.min(mono.antistudDepth, 2.2);
  const padH = (ci: number, sv: number, end: boolean) => {
    let lo = Infinity, hi = -Infinity;
    for (let k = -8; k <= 8; k++) { const u = zAt(ci, sv + (PAD_HW * k) / 8); lo = Math.min(lo, u); hi = Math.max(hi, u); }
    const allow = (end && rampJoint !== 'noaxles') || hi - lo < 0.3 ? 0.3 : MONO.beamTop - PAD_ROOF - PAD_STUDS;
    const H = Math.max(0, Math.min(Math.ceil((hi - 1e-6) / 3.2), Math.floor((lo + allow + 1e-6) / 3.2))) * 3.2;
    const half = so.baseYStuds * MONO.stud / 2, base = 3.2 + (so.baseStuds ? 1.8 : 0) + 0.2;
    return H < 6.4 - 1e-6 || [-1, -0.5, 0.5, 1].some((k) => zAt(ci, sv + half * k) < base) ? 0 : H;
  };
  // (a support near a part's end, but not at it, moved onto the joint: its studs in the two ends' anti-studs)
  const sockets = new Map<Part, number[]>();
  /** each ramp part's pads: where along the chain (the part's start or end: half a pad, the support under the joint), and how high */
  const padsOf = new Map<Part, { s: number; H: number; at: 'mid' | 'a' | 'b' }[]>();
  const pad = (p: Part, q: { s: number; H: number; at: 'mid' | 'a' | 'b' }) => padsOf.set(p, [...(padsOf.get(p) ?? []), q]);
  const isRamp = (p: Part) => { const [lo, hi] = zRange(p.c, p.a, p.b); return hi - lo > 0.05; };
  /** the joints whose ends have no axle holes (where the pad under them is up in the beam) */
  const bare: { c: number; s: number }[] = [];
  const bareAt = (p: Part, x: number) => bare.some((q) => q.c === p.c && [q.s, q.s + chains[q.c].L, q.s - chains[q.c].L].some((y) => Math.abs(y - x) < 1e-6));
  for (const sp of supportsAt) {
    const c = chains[sp.c];
    const sIn = (p: Part, s: number) => s >= p.a - 1e-6 && s <= p.b + 1e-6;
    const alt = (s: number) => (c.closed ? [s, s + c.L] : [s]);
    const p = parts.find((q) => q.c === sp.c && alt(sp.s).some((s) => sIn(q, s)));
    if (!p) { sp.s = NaN; continue; } // (on a switch: it stands under the switch's ends instead)
    const s = alt(sp.s).find((x) => sIn(p, x))!;
    if (s - p.a < 1.5 * MONO.endLen) sp.s = p.a; else if (p.b - s < 1.5 * MONO.endLen) sp.s = p.b;
    else {
      sp.s = s;
      if (levelAt(sp.c, s) || !isRamp(p)) sockets.set(p, [...(sockets.get(p) ?? []), s]);
      else { sp.H = padH(sp.c, s, false); if (sp.H) pad(p, { s, H: sp.H, at: 'mid' }); }
      continue;
    }
    // (under a joint on a ramp: half a pad on each ramp part's end there)
    if (levelAt(sp.c, sp.s)) continue;
    const H = padH(sp.c, sp.s, true);
    // (its pad let up into the beam (Ramp joint over a support: no axle holes): both ends there without their axle holes)
    if (H > zAt(sp.c, sp.s) + 0.3 + 1e-6) bare.push({ c: sp.c, s: sp.s });
    if (!H) { if (parts.some((q) => q.c === sp.c && isRamp(q) && (Math.abs(q.a - sp.s) < 1e-6 || Math.abs(q.b - sp.s) < 1e-6))) sp.H = 0; continue; }
    for (const q of parts) if (q.c === sp.c && isRamp(q)) for (const x of c.closed ? [sp.s, sp.s + c.L, sp.s - c.L] : [sp.s]) {
      if (Math.abs(q.a - x) < 1e-6) { pad(q, { s: q.a, H, at: 'a' }); sp.H = H; }
      else if (Math.abs(q.b - x) < 1e-6) { pad(q, { s: q.b, H, at: 'b' }); sp.H = H; }
    }
  }

  // ---- banked curves: where, and how much (level at points, crossings and ramp parts, and where the beam ends) ----
  const zones: BankZone[][] = chains.map(() => []);
  if (anyBank) {
    let onRamp = false;
    chains.forEach((c, ci) => {
      const ramps = parts.filter((p) => p.c === ci && isRamp(p)).map((p): [number, number] => [p.a, p.b]);
      const all = monoBankZones(c, bankDeg, bankRamp, [...taken[ci], ...ramps]);
      zones[ci] = all;
      const st = segStarts(c.route);
      if (ramps.some(([a, b]) => c.route.segments.some((sg, i) => sg.kind === 'arc' && st[i] < b - 1 && st[i] + segLength(sg) > a + 1))) onRamp = true;
      // (said once each: a loop's zones are there twice)
      for (const z of all) {
        const mid = (z.a + z.b) / 2;
        if ((c.closed && (mid < c.L / 2 || mid >= 1.5 * c.L)) || z.peak > z.want - 0.5) continue;
        const at = routePose(c.route, mid);
        issue([at[0], at[1]], 48, `This monorail curve tilts ${z.peak.toFixed(1)}°, not ${z.want}°: too short for both transitions`);
        res.warnings.push(`a monorail curve at ${studs([at[0], at[1]])} (studs) tilts ${z.peak.toFixed(1)}°, not the ${z.want}° asked: its banked stretch is ${((z.b - z.a) / MONO.stud).toFixed(0)} studs, too short for a transition in and one out as gentle as asked (${((2 * z.ramp * z.want) / z.peak / MONO.stud).toFixed(0)} studs needed); lengthen the curve, lower the tilt, or shorten Bank transition (Settings › Monorail)`);
      }
    });
    if (bankMax > MONO_BANK_ADVISED) res.warnings.push(`monorail curves tilt ${bankMax}°: more than ${MONO_BANK_ADVISED}°. In a reference design's tests ${MONO_BANK_ADVISED}° ran well, at 15° the train derailed leaving the curve and at 20° it fell off: set ${MONO_BANK_ADVISED}° or less (Settings › Monorail › Bank curves, or the curve's own bank)`);
    if (onRamp) res.warnings.push('a monorail curve on a ramp isn\'t banked: parts that climb stay upright (banked curves are level track only)');
  }
  const bankAt = (ci: number, s: number) => monoBankAt(chains[ci], zones[ci], s);

  // ---- build them ----
  const names = new Map<number, number>();
  parts.forEach((p, k) => {
    report(`Building monorail part ${k + 1} of ${parts.length}`);
    const c = chains[p.c], n = (names.get(p.c) ?? 0) + 1; names.set(p.c, n);
    const count = parts.filter((q) => q.c === p.c).length;
    const name = `monorail-${c.name}${count > 1 ? `-${n}` : ''}`;
    const tag = `${c.name.split('+')[0]}${count > 1 ? `-${n}` : ''}`.toUpperCase();
    const text = (o.labelText || designName || '').toUpperCase();
    const lines = labels === 'none' ? [] : labels === 'part' ? [tag] : [text, tag];
    const sub = subOf(c.route, p.a, p.b), gaps = c.gaps.filter((g) => g.s > p.a - 1 && g.s < p.b + 1).map((g) => ({ ...g, s: g.s - p.a }));
    const sock = (sockets.get(p) ?? []).map((s) => s - p.a);
    const [zlo, zhi] = zRange(p.c, p.a, p.b), ramp = zhi - zlo > 0.05, elev = zlo;
    const zs = ramp ? Array.from({ length: 33 }, (_, k) => zAt(p.c, p.a + ((p.b - p.a) * k) / 32)) : [];
    // (its pads: a ramp part's only (a level part's underside is the support's top as it is))
    const pq = padsOf.get(p) ?? [];
    const noAx: [boolean, boolean] = [bareAt(p, p.a), bareAt(p, p.b)], anyBare = noAx[0] || noAx[1];
    // (its tilt along it, if it's banked: never a ramp part)
    const bk = ramp || !zones[p.c].length ? [] : Array.from({ length: 65 }, (_, k) => bankAt(p.c, p.a + ((p.b - p.a) * k) / 64)), banked = bk.some((v) => v !== 0);
    const key = JSON.stringify({ seg: sub.segments, start: sub.start, gaps, sock, lines, mo, elev, zs, pads: pq.length ? pq.map((q) => [q.s - p.a, q.H, q.at]) : undefined, ...(anyBare && { noAx }), ...(banked && { bk }) });
    const turn = fitAngle(footprint(c.route, p.a, p.b), X, Y);
    const b = cached(`mp:${key}:${turn}${ramp ? `:${X}x${Y}` : ''}`, () => arena(w, () => {
      const label = underLabel(scad, lines, p.b - p.a - 20);
      // (banked: only its top tilts; its footprint, underside, sides and joints the level part's: it prints and stands as one)
      if (banked) return bake(mono.banked(sub, gaps, (sl) => bankAt(p.c, p.a + sl), sock, label, noAx), turn ?? 0, elev);
      const flat = mono.piece(sub, 0, p.b - p.a, gaps, [true, true], sock, label, [pq.some((q) => q.at === 'a'), pq.some((q) => q.at === 'b')], noAx);
      if (!ramp) return bake(flat, turn ?? 0, elev);
      const pads = pq.map((q): Pad => {
        if (q.at === 'mid') return { P: routePose(sub, q.s - p.a), y0: -PAD_HW, y1: PAD_HW, H: q.H, n: 2, cy: 0, depth: PAD_STUDS };
        // (an end's frame: the part's body at +y; its anti-studs as a level end's, less what the pad's let up into the beam)
        const P = q.at === 'a' ? routePose(sub, 0) : endFrame(sub);
        // (let up into the beam, no axle holes there: as deep as a mid-part pad's)
        const up = q.H - zAt(p.c, q.s);
        return { P, y0: MONO.endGap, y1: PAD_HW, H: q.H, n: 1, cy: MONO.axleIn, depth: up > 0.3 + 1e-6 ? PAD_STUDS : mono.antistudDepth - Math.max(0, up), end: q.at === 'a' ? 0 : 1 };
      });
      return bakeRamp(scad, mono, flat, sub, (sl) => zAt(p.c, p.a + sl), turn ?? 0, X, Y, pads);
    }, () => []));
    res.pieces.push({ name, color: 0x9aa3ad, positions: b.positions.slice(), ...(b.supports && { supports: b.supports.slice() }), stl: b.stl.slice(), monoBeam: { chain: p.c, a: p.a, b: p.b } });
    res.volume += b.volume;
    if (turn === undefined) {
      const bb = b.box;
      issue([(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2], Math.hypot(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1]) / 2, `A monorail part too big for the ${X} x ${Y} print bed`);
      res.warnings.push(`a monorail part (${name}) doesn't fit the ${X} x ${Y} print bed: there's nowhere to cut it`);
    }
  });
  switches.forEach((sw, k) => {
    report(`Building monorail points ${k + 1} of ${switches.length}`);
    const tag = switches.length > 1 ? `monorail-points${k + 1}` : 'monorail-points';
    const pts = cached(`ms:${sw.key}`, () => arena(w, () => {
      const g = monoSwitch(mono, sw.plan, fit), at = (m: Man) => placeAt(m, sw.P);
      const base = at(g.base), tb = fitAngle(outline(base), X, Y);
      // (each part's file lies as it prints: flat, its underside on the bed; the slide's with its breakaway supports,
      // as assembled without them: the view's to show or hide)
      // (the straight exit's tooth is tilted down as assembled: its file as the branch's, level)
      const part = (m: Man, turn?: number, sup?: Man, level = false) => {
        const q = at(m), f = level ? at(g.toothb) : q, a = turn ?? fitAngle(outline(f), X, Y) ?? 0, lie = (x: Man) => x.rotate([0, 0, -a]).translate([0, 0, -f.boundingBox().min[2]]);
        // (its supports carried with it, not unioned in: each a loose body of the file, kept clear of the part (supports.ts))
        const own = sup ? printedWith(w, scad.union([q, support(scad, at(sup))])) : undefined;
        return { ...bake(q, 0, sw.elev), stl: stlBytes(lie(own ? own.file : f).getMesh(), true), supports: own?.supports ? meshPositions(own.supports.getMesh(), sw.elev) : undefined };
      };
      return { base: part(g.base, tb ?? 0), deck: part(g.deck), slide: part(g.slide, undefined, g.supports), wheel: part(g.wheel), link: part(g.link), lever: part(g.lever), linkb: part(g.linkb), tootha: part(g.tootha, undefined, undefined, true), toothb: part(g.toothb), fits: tb !== undefined };
    }, () => []));
    const mp = (part?: PointsPart) => ({ P: sw.P, hand: sw.plan.hand, part, branch: sw.plan.branch });
    const piece = (n: 'base' | 'deck' | 'slide' | 'wheel' | 'link' | 'lever' | 'linkb' | 'tootha' | 'toothb', color: number) => {
      res.pieces.push({ name: `${tag}-${n}`, color, positions: pts[n].positions.slice(), stl: pts[n].stl.slice(), supports: pts[n].supports?.slice(), monoPoints: mp(n === 'base' || n === 'deck' ? undefined : n) });
      res.volume += pts[n].volume;
    };
    piece('base', 0x9aa3ad); piece('deck', 0x9aa3ad); piece('slide', 0x4682b4); piece('wheel', 0x4f8f5f); piece('link', 0x4f8f5f); piece('lever', 0xd4af37);
    piece('linkb', 0x4f8f5f); piece('tootha', 0xb5483a); piece('toothb', 0xb5483a);
    if (!pts.fits) {
      const bb = pts.base.box;
      issue([(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2], Math.hypot(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1]) / 2, `Monorail points too big for the ${X} x ${Y} print bed`);
      res.warnings.push(`the monorail points (${tag}) don't fit the ${X} x ${Y} print bed: points aren't cut`);
    }
  });
  crossings.forEach((x, k) => {
    report(`Building monorail crossing ${k + 1} of ${crossings.length}`);
    const name = crossings.length > 1 ? `monorail-crossing${k + 1}` : 'monorail-crossing';
    const elev = zAt(x.arms[0].c, (x.arms[0].a + x.arms[0].b) / 2);
    const key = JSON.stringify({ arms: x.arms.map((a) => [chains[a.c].route.segments, chains[a.c].route.start, a.a, a.b]), mo, elev });
    const b = cached(`mx:${key}`, () => arena(w, () => {
      const arms = x.arms.map((a) => {
        const C = chains[a.c], sub = subOf(C.route, a.a, a.b), gaps = C.gaps.filter((g) => g.s > a.a - 1 && g.s < a.b + 1).map((g) => ({ ...g, s: g.s - a.a }));
        return { sub, m: mono.piece(sub, 0, a.b - a.a, gaps, [true, true]) };
      });
      // (each beam's ridge off where it's on the other beam: above its top, the other's width and a little)
      const over = (sub: Route) => sweepRoute(scad, scad.square([2 * MONO.beamHw + 3, 20]).translate([-MONO.beamHw - 1.5, MONO.beamTop - 0.01]), sub);
      const m = scad.union([scad.difference(arms[0].m, [over(arms[1].sub)]), scad.difference(arms[1].m, [over(arms[0].sub)])]);
      return bake(m, fitAngle(outline(m), X, Y) ?? 0, elev);
    }, () => []));
    res.pieces.push({ name, color: 0x9aa3ad, positions: b.positions.slice(), stl: b.stl.slice() });
    res.volume += b.volume;
    if (res.warnings.every((wn) => !/level crossings are experimental/.test(wn))) res.warnings.push('monorail level crossings are experimental: the gear coasts across the middle (no rack there); test-print one first');
  });
  // ---- supports: one part each, standing under the beam ----
  const sups = supportsAt.filter((q) => Number.isFinite(q.s));
  // (under a ramp: as tall as its pad, mid-part or under a joint as it is; and under each switch's ends)
  const supPoses: { P: Pose; h: number }[] = sups.map((q) => ({ P: routePose(chains[q.c].route, q.s), h: q.H ?? zAt(q.c, q.s) }));
  if (every) for (const sw of switches) for (const e of sw.plan.ends) {
    supPoses.push({ P: [...poseToWorld(sw.P, [e[0], e[1]]), sw.P[2] + e[2]], h: sw.elev });
  }
  const seen: Pose[] = [];
  if (supPoses.length) {
    // (each a plain column as tall as its beam: whole bricks and plates, its top level and its studs straight up, under
    // level track and under a ramp alike (LEGO's stanchions; the ramp's pad comes down to it))
    const supFor = (h: number) => {
      const bricks = Math.floor((h + 0.01) / 9.6);
      const so2 = { ...so, bricks, plates: Math.max(0, Math.round((h - bricks * 9.6) / 3.2)) };
      return cached(`sup:${JSON.stringify(so2)}:`, () => arena(w, () => {
        const m = supportPart(scad, so2);
        return { stl: stlBytes(m.getMesh(), true), volume: m.volume(), mesh: m.getMesh() };
      }, () => []));
    };
    let n = 0;
    for (const { P, h } of supPoses) {
      if (h < 3.2) continue; // (a beam on the baseplate: nothing to hold up)
      const sp = supFor(h);
      if (seen.some((q) => near(q, P, 1))) continue;
      seen.push(P);
      const pos = meshPositions(sp.mesh), c = Math.cos((P[2] * Math.PI) / 180), s = Math.sin((P[2] * Math.PI) / 180);
      for (let i = 0; i < pos.length; i += 3) { const x = pos[i], y = pos[i + 1]; pos[i] = P[0] + x * c - y * s; pos[i + 1] = P[1] + x * s + y * c; }
      res.pieces.push({ name: `monorail-support${++n}`, color: 0x5a6470, positions: pos, stl: sp.stl.slice() });
      res.volume += sp.volume;
    }
  }

  // ---- where it runs into other things ----
  const samples = chains.flatMap((c, ci) => { const out: { q: Pose; ci: number; s: number }[] = []; for (let s = 0; s <= c.L; s += 8) out.push({ q: routePose(c.route, s), ci, s }); return out; });
  if (train && train.routes.length && chains.some((_, ci) => elevOf(ci) < train.top)) {
    const tp = train.routes.flatMap((rt) => { const L = routeLength(rt), out: Pose[] = []; for (let s = 0; s <= L; s += 8) out.push(routePose(rt, s)); return out; });
    const r = MONO.beamHw + train.half, spots: Pose[] = [];
    for (const m of samples) if (zAt(m.ci, m.s) < train.top && tp.some((t) => Math.abs(t[0] - m.q[0]) < r && Math.abs(t[1] - m.q[1]) < r && Math.hypot(t[0] - m.q[0], t[1] - m.q[1]) < r - 1) && !spots.some((q) => near(q, m.q, 64))) spots.push(m.q);
    for (const q of spots) issue([q[0], q[1]], 48, 'The monorail beam runs into train track here, at the same height');
    if (spots.length) res.warnings.push(`the monorail beam runs into train track at ${spots.slice(0, 4).map((q) => studs([q[0], q[1]])).join('; ')}${spots.length > 4 ? ' …' : ''} (studs), at the same height: move it, or raise the monorail on supports taller than the track`);
  }
  {
    // (beams over each other: two chains, or one coming back over itself, nearly touching away from the points)
    const spots: Pose[] = [], toes = res.splits;
    for (let i = 0; i < samples.length; i++) for (let j = i + 1; j < samples.length; j++) {
      const p = samples[i], q = samples[j];
      if (Math.abs(p.q[0] - q.q[0]) > 31 || Math.abs(p.q[1] - q.q[1]) > 31) continue;
      if (Math.abs(zAt(p.ci, p.s) - zAt(q.ci, q.s)) >= MONO.ridgeTop + 3) continue; // (one over the other)
      if (p.ci === q.ci && (Math.abs(p.s - q.s) < 64 || (chains[p.ci].closed && chains[p.ci].L - Math.abs(p.s - q.s) < 64))) continue;
      if (Math.hypot(p.q[0] - q.q[0], p.q[1] - q.q[1]) >= 31) continue;
      if (toes.some((t) => Math.hypot(t[0] - p.q[0], t[1] - p.q[1]) < 400)) continue;
      if (crossings.some((x) => Math.hypot(x.at[0] - p.q[0], x.at[1] - p.q[1]) < 80)) continue;
      if (tooClose.some((x) => Math.hypot(x[0] - p.q[0], x[1] - p.q[1]) < 80)) continue;
      if (!spots.some((s) => near(s, p.q, 64))) spots.push(p.q);
    }
    for (const q of spots) issue([q[0], q[1]], 48, 'Monorail beams run over each other here');
    if (spots.length) res.warnings.push(`monorail beams run over each other at ${spots.slice(0, 4).map((q) => studs([q[0], q[1]])).join('; ')} (studs): they run along each other (they can only cross at 15° or more)`);
  }
  return res;
}

/** A solid's outline points in plan (its box's corners, near enough to fit it to the bed: the vertices). */
function outline(m: Man): [number, number][] {
  const g = m.getMesh(), vp = g.vertProperties, np = g.numProp, out: [number, number][] = [];
  for (let i = 0; i < vp.length; i += np) out.push([vp[i], vp[i + 1]]);
  return out;
}
