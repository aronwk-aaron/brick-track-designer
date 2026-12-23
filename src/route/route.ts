// Routes: the path a track takes, as straight and arc segments from a start
// pose (switch.scad's route maths, ported).
//
// Units: mm and degrees. A pose is [x, y, heading]: heading 0 = +y, positive
// = turned left. Offsets across a route are positive to the right.

export type Segment =
  | { kind: 'straight'; length: number; roll?: Roll }
  | { kind: 'arc'; radius: number; angle: number; roll?: Roll }; // angle signed, + = left

/**
 * A banked stretch's roll along a segment: knots [l, degrees] (l = mm from
 * the segment's start, rising), straight lines between them, the first and
 * last held beyond them. + = the right side up (a left curve's bank),
 * turned about the lower (inner) rail's foot. Left out: level.
 */
export type Roll = [number, number][];

export type Pose = [number, number, number];
export type Pt = [number, number];

export interface Route {
  id: string;
  start: Pose;
  segments: Segment[];
  /** (editor) a branch's lever side, if set per switch */
  throwSide?: 'auto' | 'left' | 'right';
  /**
   * (sleepers) the whole route this is a stretch of, so its sleepers fall where the whole route's do: where this one
   * starts along it (s0), its length (L), and whether each of its ends runs on into another route (in0, in1); even: a
   * curve on its own, no part of a switch or crossing: its sleepers spread evenly, as a curved piece's are
   */
  sleeperFrame?: { s0: number; L: number; in0: boolean; in1: boolean; even?: boolean };
  /** (monorail) the beam's height off the baseplate, mm (left out: the settings' support height, or on the baseplate) */
  elev?: number;
  /** (monorail) its height at its end, mm, if it ramps (left out: level at elev) */
  elevEnd?: number;
  /** (editor) bridge guard rails and a dual-gauge third rail along it (geom/extrarails.ts); unset: none */
  extra?: ExtraRails;
  /** (train track on a grade) its height off the baseplate at its start and end, mm: an even grade between; unset: level on it */
  grade?: [number, number];
  /** (mixed gauges) its own gauge, rail centre to rail centre, mm, where it's not the design's (left out: the design's, as the piece is built at) */
  gauge?: number;
  /** (expert) what's edited by hand along it: sleepers moved, added, taken out, lengthened, shared with the track beside; its ballast's width each side (left out: none, the track as the app lays it) */
  hand?: RouteHand;
}

/** (expert) One sleeper edited by hand, by where it is along the drawn route (mm from its start; sides as the drawn route's). */
export interface HandSleeper {
  /** where the sleeper the app lays is (the nearest one, within half the sleepers' spacing), or where an added one goes */
  at: number;
  /** one more, here */
  add?: boolean;
  /** taken out */
  off?: boolean;
  /** moved along, mm (+: towards the drawn route's end) */
  move?: number;
  /** longer on the drawn route's left, right: mm */
  left?: number; right?: number;
  /** square to the stud grid (on a curve), not to the track */
  square?: boolean;
  /** without its studs */
  bare?: boolean;
}
/** (expert) Sleepers shared with the tracks beside: along the drawn route from a to b (mm), each sleeper carried across the routes named (their ids), which have none of their own there. */
export interface HandShared { a: number; b: number; with: string[] }
/**
 * (expert) A route's hand edits, and which stretch of the route as drawn this route is (as ExtraRails: from, to, len),
 * so a route cut up or turned round still has them where they were, and "left" / "right" still mean the drawn route's.
 */
export interface RouteHand {
  from: number; to: number; len: number;
  sleepers?: HandSleeper[];
  shared?: HandShared[];
  /** its ballast's reach past the sleepers' ends, mm, on the drawn route's left and right (left out: a stud each) */
  ballast?: { left: number; right: number };
  /** (stage 5b) gaps cut through its rails: where (mm along the drawn route), which rail (-1 left, 1 right, 0 both), how wide (mm) */
  gaps?: { at: number; side: -1 | 0 | 1; w: number }[];
  /** check rails added by hand along a..b inside the rail on side, at flangeway fw (mm) */
  checks?: { a: number; b: number; side: -1 | 1; fw: number }[];
  /** its rails' ends at a cut: square, no tongue */
  square?: boolean;
  /** (expert, stage 3) stretches a..b (mm along the drawn route) where one running rail is taken out, down to the bed's top: -1 left, 1 right */
  outs?: { a: number; b: number; side: -1 | 1 }[];
  /** (stage 4) stretches a..b (mm along the drawn route) a rail or sleeper laid by hand lies over: no joint of the app's there */
  busy?: { a: number; b: number }[];
}
/** (mm) A hand edit this far past a stretch's ends still goes with the stretch (a sleeper is found from its place: the nearest). */
const HAND_REACH = 48;
/** The hand edits of a route's stretch s0..s1 (subRoute): the ones along it. Nothing left: undefined. */
export function subHand(h: RouteHand | undefined, s0: number, s1: number): RouteHand | undefined {
  if (!h) return undefined;
  const d = h.to >= h.from ? 1 : -1, from = h.from + d * s0, to = h.from + d * s1, lo = Math.min(from, to) - HAND_REACH, hi = Math.max(from, to) + HAND_REACH;
  const sleepers = h.sleepers?.filter((e) => e.at >= lo && e.at <= hi), shared = h.shared?.filter((e) => e.b >= lo && e.a <= hi);
  // (rails: only what is on this stretch itself)
  const lo0 = Math.min(from, to), hi0 = Math.max(from, to);
  const gaps = h.gaps?.filter((e) => e.at >= lo0 && e.at <= hi0), checks = h.checks?.filter((e) => e.b > lo0 && e.a < hi0), outs = h.outs?.filter((e) => e.b > lo0 && e.a < hi0), busy = h.busy?.filter((e) => e.b > lo0 && e.a < hi0);
  if (!sleepers?.length && !shared?.length && !h.ballast && !gaps?.length && !checks?.length && !outs?.length && !busy?.length && !h.square) return undefined;
  return { from, to, len: h.len, ...(sleepers?.length && { sleepers }), ...(shared?.length && { shared }), ...(h.ballast && { ballast: h.ballast }),
    ...(gaps?.length && { gaps }), ...(checks?.length && { checks }), ...(outs?.length && { outs }), ...(busy?.length && { busy }), ...(h.square && { square: true }) };
}
export const reversedHand = (h: RouteHand | undefined): RouteHand | undefined => (h ? { ...h, from: h.to, to: h.from } : undefined);
/** Does this route run the way it was drawn (its hand edits' sides are its own)? */
export const handForward = (h: RouteHand) => h.to >= h.from;
/** A place along the drawn route (mm), along this route (its stretch of it, either way round). */
export const handS = (h: RouteHand, at: number) => (h.to >= h.from ? at - h.from : h.from - at);

/** A route's rails' offset from its centre line (mm): its own gauge's (Route.gauge), else def, the design's. */
export const railOffsetOf = (rt: Route, def: number) => (rt.gauge !== undefined ? rt.gauge / 2 : def);
/** A route's sleepers' length (mm): its own gauge's, else def, the design's. */
export const sleeperLenOf = (rt: Route, def: number) => (rt.gauge !== undefined ? rt.gauge + 24 : def);

/** A route's height at arc length s (mm): on its grade, else 0. */
export function heightAt(rt: Route, s: number): number {
  if (!rt.grade) return 0;
  const L = routeLength(rt), t = L > 0 ? Math.min(1, Math.max(0, s / L)) : 0;
  return rt.grade[0] + (rt.grade[1] - rt.grade[0]) * t;
}
/** Two tracks this far apart in height (mm) or more pass over each other: no points, crossing or shared base between them. */
export const GRADE_APART = 20;

export type RouteEnds = 'none' | 'start' | 'end' | 'both';
/**
 * A route's extra rails (straight.scad / curves.scad's guard_* and dual_*
 * settings), and which stretch of the route as drawn this route is, so a
 * route cut up (tiles, sections, a self-crossing) or turned round still has
 * them where they were and "start" / "end" still mean the drawn route's.
 */
export interface ExtraRails {
  guard: boolean;
  guardEnds: RouteEnds;     // which drawn ends the guard rails come to a point at
  guardGapStuds: number;    // gap from each running rail's head
  guardTaperStuds: number;  // each pointed end's length
  guardShape: 'straight' | 'curve';
  guardRampStuds: number;   // the point's nose ramp (0: none)
  dual: boolean;
  dualStuds: number;        // the narrow gauge (studs between its rails)
  dualShared: 'right' | 'left' | 'centre'; // the running rail both gauges use (right / left of the route as drawn); centre: neither, the narrow gauge up the middle on two rails of its own
  dualPlainEnds: RouteEnds; // drawn ends meeting plain track: the third rail stops short there
  /** arc lengths along the drawn route at this route's start and end (from > to: it runs the other way), and the drawn route's length */
  from: number; to: number; len: number;
  /** where along the drawn route they may run (clear of other routes), drawn arc lengths; unset: worked out from the routes in the piece */
  clear?: [number, number][];
  /** where the third rail may run: as clear, and on through where other track crosses it at an angle (geom/extrarails.ts DUAL_CROSS), with flangeways cut both ways */
  clearDual?: [number, number][];
  /** (expert) guard rails only along these drawn stretches (mm), one side (-1 left, 1 right, as drawn) or both (0), gap: studs from the rail's head (left out: guardGapStuds). Left out: all along */
  guardOn?: { a: number; b: number; side: -1 | 0 | 1; gap?: number }[];
}

/** The extra rails of a route's stretch s0..s1 (subRoute), or of it turned round. */
export function subExtra(x: ExtraRails | undefined, s0: number, s1: number): ExtraRails | undefined {
  if (!x) return undefined;
  const d = x.to >= x.from ? 1 : -1;
  return { ...x, from: x.from + d * s0, to: x.from + d * s1 };
}
export const reversedExtra = (x: ExtraRails | undefined): ExtraRails | undefined => (x ? { ...x, from: x.to, to: x.from } : undefined);

/** The roll (degrees) at l along a segment. */
export function segRoll(sg: Segment, l: number): number {
  const k = sg.roll;
  if (!k?.length) return 0;
  if (l <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) if (l <= k[i][0]) {
    const [a, u] = k[i - 1], [b, v] = k[i];
    return b - a < 1e-9 ? v : u + ((v - u) * (l - a)) / (b - a);
  }
  return k[k.length - 1][1];
}
/** A roll's part from l0 to l1, as from 0 (undefined if level there). */
export function rollPart(k: Roll | undefined, l0: number, l1: number): Roll | undefined {
  if (!k?.length) return undefined;
  const at = (l: number) => segRoll({ kind: 'straight', length: 0, roll: k }, l);
  const out: Roll = [[0, at(l0)], ...k.filter(([l]) => l > l0 + 1e-9 && l < l1 - 1e-9).map(([l, v]): [number, number] => [l - l0, v]), [l1 - l0, at(l1)]];
  return out.some(([, v]) => Math.abs(v) > 1e-9) ? out : undefined;
}
/** A roll run the other way along a segment of length L (the right side is then the left). */
export const rollReversed = (k: Roll | undefined, L: number): Roll | undefined => k && k.map(([l, v]): [number, number] => [L - l, -v]).reverse();
/** The roll (degrees) at arc length s along a route. */
export function routeRoll(rt: Route, s: number): number {
  let acc = 0;
  for (const sg of rt.segments) {
    const l = segLength(sg);
    if (s <= acc + l) return segRoll(sg, s - acc);
    acc += l;
  }
  const last = rt.segments[rt.segments.length - 1];
  return last ? segRoll(last, segLength(last)) : 0;
}
/** Is any of the route banked? */
export const hasRoll = (rt: Route) => rt.segments.some((sg) => sg.roll?.some(([, v]) => Math.abs(v) > 1e-9));

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
const sind = (d: number) => Math.sin(rad(d));
const cosd = (d: number) => Math.cos(rad(d));

/** A point given across (x, + = right) and along (y, ahead) a pose, in world coordinates. */
export function poseToWorld(P: Pose, q: Pt): Pt {
  const c = cosd(P[2]), s = sind(P[2]);
  return [P[0] + q[0] * c - q[1] * s, P[1] + q[0] * s + q[1] * c];
}
/** A world point as across (x, + = right) and along (y, ahead) a pose. */
export function worldToPose(P: Pose, q: Pt): Pt {
  const dx = q[0] - P[0], dy = q[1] - P[1], c = cosd(P[2]), s = sind(P[2]);
  return [dx * c + dy * s, -dx * s + dy * c];
}

/**
 * A narrower track's end that lies in a wider track's end (mixed gauges: the narrow gauge leaving a dual-gauge track,
 * or shifting across it): both end at the same line, facing the same way, the narrow one's rails within the wider
 * one's. They are one track's end there: the wider one's end connector, with a rail end for each of the narrow
 * one's rails that isn't one of its own (crossing.ts), as a dual-gauge track's end has for its third rail.
 */
export interface HostedEnd { route: number; end: 'start' | 'end'; host: number; hostEnd: 'start' | 'end'; /** the narrow track's middle, to the right of the wider one's, facing along the wider one (mm) */ lat: number }
/** gs: each route's rails' offset from its middle (half its gauge, mm). */
export function hostedEnds(routes: Route[], gs: number[]): HostedEnd[] {
  if (gs.every((g) => g === gs[0])) return [];
  const ends = routes.map((rt) => (rt.segments.length ? [['start', routePose(rt, 0), 180], ['end', routePose(rt, routeLength(rt)), 0]] as ['start' | 'end', Pose, number][] : []));
  const out: HostedEnd[] = [];
  routes.forEach((rt, i) => {
    for (const [end, p, turn] of ends[i]) {
      const hit = routes.flatMap((r2, j) => (j === i || !(gs[j] > gs[i] + 1) || rt.grade || r2.grade ? [] : ends[j].flatMap(([hostEnd, q, hturn]) => {
        const dh = Math.abs(((p[2] + turn - q[2] - hturn + 540) % 360) - 180), [lat, along] = worldToPose(q, [p[0], p[1]]);
        return dh < 0.5 && Math.abs(along) < 0.05 && Math.abs(lat) + gs[i] <= gs[j] + 0.05 ? [{ route: i, end, host: j, hostEnd, lat }] : [];
      })))[0];
      if (hit) out.push(hit);
    }
  });
  return out;
}

export const segLength = (sg: Segment) => (sg.kind === 'straight' ? sg.length : (Math.abs(sg.angle) * Math.PI * sg.radius) / 180);
export const routeLength = (rt: Route) => rt.segments.reduce((a, sg) => a + segLength(sg), 0);

/** The first l of a segment. */
function subSeg(sg: Segment, l: number): Segment {
  return sg.kind === 'straight' ? { kind: 'straight', length: l } : { kind: 'arc', radius: sg.radius, angle: (Math.sign(sg.angle) * l * 180) / (Math.PI * sg.radius) };
}

/** The pose after following a segment from p (pose_after). */
export function poseAfter(p: Pose, sg: Segment): Pose {
  if (sg.kind === 'straight') return [p[0] - sg.length * sind(p[2]), p[1] + sg.length * cosd(p[2]), p[2]];
  const r = sg.radius, a = sg.angle, sn = Math.sign(a);
  const cx = p[0] - sn * r * cosd(p[2]), cy = p[1] - sn * r * sind(p[2]);
  return [cx + sn * r * cosd(p[2] + a), cy + sn * r * sind(p[2] + a), p[2] + a];
}

/** The box round some routes' centre lines (sampled every step mm), grown by pad: [x0, y0, x1, y1]. */
export function routesBox(routes: Route[], pad: number, step = 4): [number, number, number, number] {
  const b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const rt of routes) {
    const L = routeLength(rt), n = Math.max(1, Math.ceil(L / step));
    for (let k = 0; k <= n; k++) {
      const p = routePose(rt, (L * k) / n);
      b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]);
    }
  }
  return [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad];
}

/** Arc length at the start of each segment. */
export function segStarts(rt: Route): number[] {
  const out: number[] = [];
  let acc = 0;
  for (const sg of rt.segments) { out.push(acc); acc += segLength(sg); }
  return out;
}

/** The pose at arc length s along a route (route_pose); clamped to its ends. */
export function routePose(rt: Route, s: number): Pose {
  const { poses, lens, end } = walked(rt), sgs = rt.segments;
  for (let i = 0; i < sgs.length; i++) {
    const l = lens[i];
    if (s <= l) return poseAfter(poses[i], subSeg(sgs[i], Math.max(0, s)));
    s -= l;
  }
  return [end[0], end[1], end[2]]; // (its own: some turn the pose they get)
}

/** The point at arc length s, offset o to the right of the centre line (rail_point). */
export function railPoint(rt: Route, s: number, o: number): Pt {
  const p = routePose(rt, s);
  return [p[0] + o * cosd(p[2]), p[1] + o * sind(p[2])];
}

/** Signed offset (+ = right) of pt from a segment starting at pose p0, or undefined if pt isn't beside it. */
function segLat(p0: Pose, sg: Segment, pt: Pt): number | undefined {
  const dx = pt[0] - p0[0], dy = pt[1] - p0[1];
  const lx = dx * cosd(p0[2]) + dy * sind(p0[2]);
  const ly = -dx * sind(p0[2]) + dy * cosd(p0[2]);
  if (sg.kind === 'straight') return ly >= -0.01 && ly <= sg.length + 0.01 ? lx : undefined;
  const r = sg.radius, a = sg.angle;
  if (a > 0) {
    const phi = deg(Math.atan2(ly, lx + r));
    return phi >= -0.01 && phi <= a + 0.01 ? Math.hypot(lx + r, ly) - r : undefined;
  }
  const phi = deg(Math.atan2(ly, r - lx));
  return phi >= -0.01 && phi <= -a + 0.01 ? r - Math.hypot(lx - r, ly) : undefined;
}

/** Signed offset (+ = right) of pt from a route's centre line, on the segment it's nearest beside (route_lat); 1e6 if none. */
export function routeLat(rt: Route, pt: Pt): number {
  const sp = startPoses(rt);
  let best = 1e6;
  rt.segments.forEach((sg, i) => {
    const v = segLat(sp[i], sg, pt);
    if (v !== undefined && Math.abs(v) < Math.abs(best)) best = v;
  });
  return best;
}

// (each segment's start pose and length, and the route's end, kept per route: routeLat and routePose are called a great
// many times on the same routes; worked out again if the route is changed)
interface Walked { start: Pose; segments: Segment[]; n: number; poses: Pose[]; lens: number[]; end: Pose }
const walkCache = new WeakMap<Route, Walked>();
function walked(rt: Route): Walked {
  const c = walkCache.get(rt);
  if (c && c.start === rt.start && c.segments === rt.segments && c.n === rt.segments.length) return c;
  const poses: Pose[] = [], lens: number[] = [];
  let p = rt.start;
  for (const sg of rt.segments) { poses.push(p); lens.push(segLength(sg)); p = poseAfter(p, sg); }
  const w = { start: rt.start, segments: rt.segments, n: rt.segments.length, poses, lens, end: p };
  walkCache.set(rt, w);
  return w;
}
const startPoses = (rt: Route): Pose[] => walked(rt).poses;

/** Arc length along a route of the point on its centre line level with pt (route_s_of). */
export function routeSOf(rt: Route, pt: Pt, lo = 0, hi = -1, n = 40): number {
  // (the whole route: the nearest point on it, segment by segment, as a route that turns back on itself (a loop) has no
  // one way ahead to search by)
  if (lo === 0 && hi < 0) return nearestS(rt, pt);
  const h = hi < 0 ? routeLength(rt) : hi, mid = (lo + h) / 2;
  if (n === 0) return mid;
  const p = routePose(rt, mid);
  const ahead = (pt[0] - p[0]) * -sind(p[2]) + (pt[1] - p[1]) * cosd(p[2]);
  return ahead > 0 ? routeSOf(rt, pt, mid, h, n - 1) : routeSOf(rt, pt, lo, mid, n - 1);
}

/** The arc length of the point on a route's centre line nearest pt. */
function nearestS(rt: Route, pt: Pt): number {
  const sp = startPoses(rt);
  let best = 0, bd = Infinity, s0 = 0;
  rt.segments.forEach((sg, i) => {
    const p0 = sp[i], len = segLength(sg);
    const dx = pt[0] - p0[0], dy = pt[1] - p0[1];
    const lx = dx * cosd(p0[2]) + dy * sind(p0[2]), ly = -dx * sind(p0[2]) + dy * cosd(p0[2]);
    let l: number;
    if (sg.kind === 'straight') l = ly;
    else {
      const r = sg.radius, phi = sg.angle > 0 ? Math.atan2(ly, lx + r) : Math.atan2(ly, r - lx);
      // (the far side of the circle: its nearer end)
      l = phi < -Math.PI / 2 ? 0 : phi * r;
    }
    l = Math.min(len, Math.max(0, l));
    const q = poseAfter(p0, subSeg(sg, l)), d = Math.hypot(q[0] - pt[0], q[1] - pt[1]);
    if (d < bd - 1e-9) { bd = d; best = s0 + l; }
    s0 += len;
  });
  return best;
}

/** A route's rail at offset o, sampled every step mm: [s, x, y] points. */
export function railPolyline(rt: Route, o: number, step = 0.5): [number, number, number][] {
  const L = routeLength(rt), n = Math.max(1, Math.ceil(L / step));
  return Array.from({ length: n + 1 }, (_, i) => {
    const s = (L * i) / n;
    const p = railPoint(rt, s, o);
    return [s, p[0], p[1]];
  });
}
