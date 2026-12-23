// The trackwork solver: given any set of routes, where their rails cross, where
// the wheel flanges of one route have to pass through another's rails
// (flangeway grooves), where check rails go, and where routes split.
//
// It works the way switch.scad builds its trackwork: every rail is laid in
// full, and each route's flangeways (the band just inside each of its rails
// where the wheel flanges run) are cut into every other route's rails, so
// frogs and crossings fall out of the geometry, whatever the layout.
import { GRADE_APART, heightAt, hostedEnds, type Pose, type Pt, type Route, railOffsetOf, railPolyline, routeLat, routeLength, routePose, routeSOf } from './route';

export interface SolverOptions {
  gauge: number;        // rail centre to rail centre, mm (40 = LEGO); a route with its own (Route.gauge) uses that
  headHw: number;       // rail head half-width (1.25)
  flangeway: number;    // flangeway width (3, LEGO drawing)
  checkRailLen: number; // minimum check rail length (30)
  checkRailW: number;   // check rail width (1)
  checkAngle: number;   // crossings sharper than this (degrees) get check rails
  step: number;         // sampling step along rails, mm
}

export const SOLVER_DEFAULTS: SolverOptions = {
  gauge: 40, headHw: 1.25, flangeway: 3, checkRailLen: 30, checkRailW: 1, checkAngle: 45, step: 0.25,
};

export type Side = -1 | 1;  // -1 = left rail, +1 = right rail

export interface RailRef { route: number; side: Side; s: number }

/** Where two rails of different routes cross. */
export interface Crossing { a: RailRef; b: RailRef; point: Pt; angle: number }

/** A stretch of a rail cut by another route's flangeway. */
export interface Groove { route: number; side: Side; s0: number; s1: number; by: number }

/** A check rail inside a route's rail (side), over [s0, s1]: its edges at offset and offset + width from the centre line. */
export interface CheckRail { route: number; side: Side; s0: number; s1: number; offset: number; width: number; /** the route crossing it there (the first, where it serves more than one crossing) */ by?: number }

/** Two routes that leave a shared stretch: points up to where they part. */
/** Two routes that run together and part: the points' stretch, as arc lengths along each ([a, b] = routes). */
export interface Split {
  routes: [number, number]; s: number; spans: [[number, number], [number, number]];
  /** The second route ends on the first, arriving the same way (it merges in: trailing points), instead of starting on it. */
  merge?: boolean;
  /** Made by hand (SplitEdits.force): the second route meets the first a hair off (within FORCE_LAT, FORCE_ANGLE). */
  forced?: boolean;
  /** (refused) Points of a narrow gauge on dual-gauge track (its routes within a wider track's rails), where they aren't built: 'side', the branch leaves away from the rail both gauges share; 'centre', no rail is shared. */
  dual?: 'side' | 'centre';
}

/** A route end that meets another route nearly, but not quite, as points would: a place points could be forced (SplitEdits.force). */
export interface NearSplit {
  /** [the route met, the route whose end meets it], which end, and where (the nearest point on the route met, mm: the toe) */
  routes: [number, number]; end: 'start' | 'end'; at: Pt;
  /** how far off: to the side (mm) and in heading (degrees) */
  lat: number; angle: number;
  /** heading back along the route met (the route has to be turned round to make points) */
  opposite?: boolean;
  /** near enough to force (within FORCE_LAT and FORCE_ANGLE) */
  ok: boolean;
}

/** Hand edits to where points go: some left out, some made where the routes are a hair off. */
export interface SplitEdits {
  /** Leave out the points where these routes part at toe: their rails run through as plain fixed track. */
  drop?: (toe: Pt, routes: [number, number]) => boolean;
  /** Make points at a near miss (NearSplit) with its toe here, if it's near enough. */
  force?: (toe: Pt) => boolean;
}

export interface Solution {
  crossings: Crossing[];
  grooves: Groove[];
  checkRails: CheckRail[];
  splits: Split[];
  /** the points left out by hand (SplitEdits.drop) */
  dropped?: Split[];
  /** (mixed gauges) the points left out because their routes' gauges differ (among dropped too) */
  refused?: Split[];
  /** near misses: where points could be forced */
  near?: NearSplit[];
}

const sides: Side[] = [-1, 1];
/** (degrees) A crossing of two tracks at checkAngle to within this is not sharper than it: no check rails. */
const CHECK_ANGLE_TOL = 0.01;

/** How far off the other route's heading a route may start (or end) on it and still make points, degrees: a branch drawn a hair off true (0.2 degrees, say) is meant as a switch, not a crossing. */
const SPLIT_ANGLE = 0.5;
/** How far off a route may meet another and still have points forced there (by hand): to the side (mm) and in heading (degrees). More, and the
 * blades and the rails on from them wouldn't line up: the route has to be redrawn on the track. */
export const FORCE_LAT = 0.5, FORCE_ANGLE = 1;
/** Near misses worth offering (NearSplit): a route end within a stud of another route, heading within this of it (or of back along it). */
const NEAR_LAT = 8, NEAR_ANGLE = 10;

/** Intersection of segments p1-p2 and p3-p4, as [t, u] along each, or undefined. */
function segX(p1: Pt, p2: Pt, p3: Pt, p4: Pt): [number, number] | undefined {
  const d = (p2[0] - p1[0]) * (p4[1] - p3[1]) - (p2[1] - p1[1]) * (p4[0] - p3[0]);
  if (Math.abs(d) < 1e-12) return undefined;
  const t = ((p3[0] - p1[0]) * (p4[1] - p3[1]) - (p3[1] - p1[1]) * (p4[0] - p3[0])) / d;
  const u = ((p3[0] - p1[0]) * (p2[1] - p1[1]) - (p3[1] - p1[1]) * (p2[0] - p1[0])) / d;
  return t >= 0 && t < 1 && u >= 0 && u < 1 ? [t, u] : undefined;
}

/** Is point p within route j's flangeways (inside either of its rails), where route j runs? */
function inFlangeway(rt: Route, p: Pt, o: SolverOptions, g: number, within = -1e-9): boolean {
  const lat = Math.abs(routeLat(rt, p));
  return lat <= g - o.headHw - within && lat >= g - o.headHw - o.flangeway + within;
}

/** (mm) A route's end this near another route is on it: points, with nothing to force. */
const ON_IT = 0.01;

export function solve(routes: Route[], opts: Partial<SolverOptions> = {}, edits: SplitEdits = {}): Solution {
  const o = { ...SOLVER_DEFAULTS, ...opts };
  // (each route's rails' offset: its own gauge's where it has one, mixed gauges, else the design's)
  const gs = routes.map((rt) => railOffsetOf(rt, o.gauge / 2));
  // (track on a grade: where one passes over another they don't meet)
  const graded = routes.some((rt) => !!rt.grade);
  const rails = routes.map((rt, i) => Object.fromEntries(sides.map((sd) => [sd, railPolyline(rt, sd * gs[i], o.step)])) as Record<Side, [number, number, number][]>);
  // Each route's box (its rails, and its flangeways beside them), grown by
  // pad: routes whose boxes don't meet can't cross, cut or crowd each other,
  // which on a big layout saves nearly all the work.
  const boxes = rails.map((r) => {
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const sd of sides) for (const q of r[sd]) { b[0] = Math.min(b[0], q[1]); b[1] = Math.min(b[1], q[2]); b[2] = Math.max(b[2], q[1]); b[3] = Math.max(b[3], q[2]); }
    return b;
  });
  const pad = o.headHw + 1;
  const meet = (i: number, j: number) => boxes[i][0] - pad <= boxes[j][2] + pad && boxes[j][0] - pad <= boxes[i][2] + pad
    && boxes[i][1] - pad <= boxes[j][3] + pad && boxes[j][1] - pad <= boxes[i][3] + pad;
  const inBox = (j: number, q: Pt) => q[0] >= boxes[j][0] - pad && q[0] <= boxes[j][2] + pad && q[1] >= boxes[j][1] - pad && q[1] <= boxes[j][3] + pad;
  // a rail's samples in runs of CH segments, each with its box
  const CH = 16;
  const chunks = (A: [number, number, number][]) => {
    const out: { k0: number; k1: number; b: number[] }[] = [];
    for (let k0 = 0; k0 + 1 < A.length; k0 += CH) {
      const k1 = Math.min(A.length - 1, k0 + CH), b = [Infinity, Infinity, -Infinity, -Infinity];
      for (let k = k0; k <= k1; k++) { b[0] = Math.min(b[0], A[k][1]); b[1] = Math.min(b[1], A[k][2]); b[2] = Math.max(b[2], A[k][1]); b[3] = Math.max(b[3], A[k][2]); }
      out.push({ k0, k1, b });
    }
    return out;
  };
  const railChunks = rails.map((r) => Object.fromEntries(sides.map((sd) => [sd, chunks(r[sd])])) as Record<Side, ReturnType<typeof chunks>>);

  // Splits: a route that starts on another (at its start, or anywhere along
  // it, heading the same way), up to where their centre lines are far enough
  // apart for their rails to stand separately (two heads and a flangeway):
  // the points' stretch, built in a later phase. Grooves there are the
  // points' business, not cut here. (s: the stretch's end along the first.)
  const splits: Split[] = [];
  // (mixed gauges: where a route starts or ends on one of another gauge. Points between gauges aren't built: left
  // out as points taken out by hand are, their rails run through as fixed track, and said by the build)
  const refused: Split[] = [];
  // Two routes that start (or end) together: one set of points, the
  // straighter of them (at that end) the main route, else the first.
  const straightness = (rt: Route, end: 'start' | 'end') => {
    const sg = end === 'start' ? rt.segments[0] : rt.segments[rt.segments.length - 1];
    return !sg || sg.kind === 'straight' ? Infinity : sg.radius;
  };
  const mainOf = (i: number, j: number, end: 'start' | 'end') => {
    const a = straightness(routes[i], end), b = straightness(routes[j], end);
    return a !== b ? a > b : i < j;
  };
  const apart = 2 * o.headHw + o.flangeway;
  // (mixed gauges: a narrower track's end in a wider one's, both ending at one line (route.ts hostedEnds: the narrow
  // gauge leaving a dual-gauge track up its middle). No points are meant there, nor refused: each gauge's trains keep
  // to their own rails, fixed track, the flangeways cut as where any two tracks meet)
  const hosted = hostedEnds(routes, gs);
  const oneEnd = (i: number, j: number, end: 'start' | 'end') => hosted.some((h) => (h.route === j && h.end === end && h.host === i) || (h.host === j && h.hostEnd === end && h.route === i));
  // Near misses (a route end a little off another route, or a little off
  // its heading): offered as places to force points; true where they're
  // forced and near enough to build.
  const near: NearSplit[] = [];
  const nearMiss = (i: number, j: number, end: 'start' | 'end', sa: number, pa: Pose, lat: number, dh: number) => {
    const La = routeLength(routes[i]), opposite = dh > 90, angle = opposite ? 180 - dh : dh;
    if (angle > NEAR_ANGLE) return false;
    // (heading back along it: only along the middle, as orient() turns such routes round; at an end it's a join)
    if (opposite && (sa < 1 || sa > La - 1)) return false;
    // (both start, or end, together: once, from the main route)
    if (!opposite && (end === 'start' ? sa < 0.6 : sa > La - 0.6) && !mainOf(i, j, end)) return false;
    const ok = lat <= FORCE_LAT && angle <= FORCE_ANGLE, at: Pt = [pa[0], pa[1]];
    near.push({ routes: [i, j], end, at, lat, angle, ok, ...(opposite && { opposite: true }) });
    return ok && !opposite && !!edits.force?.(at);
  };
  // (mixed gauges: points between two routes of a narrow gauge that lie within a wider track's rails there, the narrow
  // gauge of dual-gauge track drawn as routes of its own. Built where one of the two keeps to the wider track and the
  // other leaves it on the side of the rail both gauges share: one moving blade, by the narrow gauge's own rail; the
  // shared rail is the wider track's, fixed, the branch's flangeway cut through it. Elsewhere not: leaving the other
  // way the blade would close on the shared rail, in the wider gauge's flangeway; with no rail shared, nor would it fit.
  // toe to end: each route's span, from the toe. Undefined: not on dual-gauge track, or built)
  const mixedGauges = gs.some((g) => g !== gs[0]);
  const onDual = (i: number, j: number, [a0, a1]: [number, number], [, b1]: [number, number]): Split['dual'] => {
    if (!mixedGauges) return undefined;
    const toe = routePose(routes[i], a0);
    for (let k = 0; k < routes.length; k++) {
      if (k === i || k === j || !(gs[k] > gs[i] + 1)) continue;
      const rk = routes[k], lat0 = routeLat(rk, [toe[0], toe[1]]), sk = routeSOf(rk, [toe[0], toe[1]]);
      if (Math.abs(lat0) + gs[i] > gs[k] + 0.05 || sk < -0.01 || sk > routeLength(rk) + 0.01) continue;
      const dh = Math.abs(((routePose(rk, Math.max(0, Math.min(routeLength(rk), sk)))[2] - toe[2] + 540) % 180) - 90);
      if (dh < 89) continue; // (not along it: a crossing)
      const shared = [-1, 1].find((sd) => Math.abs(lat0 + sd * gs[i] - sd * gs[k]) < 0.1);
      if (shared === undefined) return 'centre';
      const ea = routePose(routes[i], a1), eb = routePose(routes[j], b1), la = routeLat(rk, [ea[0], ea[1]]), lb = routeLat(rk, [eb[0], eb[1]]), da = la - lat0, db = lb - lat0;
      // (a wider route that ends at the toe (dual-gauge track before the points: dualbranch.ts): not the one they're on)
      if (Math.abs(la) >= 1e5 && Math.abs(lb) >= 1e5) continue;
      const [stay, leave] = Math.abs(da) <= Math.abs(db) ? [da, db] : [db, da];
      return Math.abs(stay) < 0.5 && Math.sign(leave) === shared ? undefined : 'side';
    }
    return undefined;
  };
  for (let i = 0; i < routes.length; i++)
    for (let j = 0; j < routes.length; j++) {
      if (i === j) continue;
      const a = routes[i], b = routes[j];
      const st: Pt = [b.start[0], b.start[1]];
      if (Math.abs(routeLat(a, st)) > NEAR_LAT) continue;
      const sa = routeSOf(a, st);
      const pa = routePose(a, sa);
      if (graded && Math.abs(heightAt(a, sa) - heightAt(b, 0)) >= GRADE_APART) continue; // (one over the other: no points)
      const off = Math.hypot(pa[0] - st[0], pa[1] - st[1]), dh = Math.abs(((pa[2] - b.start[2] + 540) % 360) - 180);
      if (off > NEAR_LAT) continue;
      if (sa > routeLength(a) - 0.6) continue; // (starting where the other ends: a join, not points)
      const exact = off <= ON_IT && dh <= SPLIT_ANGLE;
      const forcing = !exact;
      // (routes of different gauges: no points between them, nor a near miss to force)
      if (gs[i] !== gs[j] && forcing) continue;
      if (oneEnd(i, j, 'start')) continue;
      if (forcing && !nearMiss(i, j, 'start', sa, pa, off, dh)) continue;
      // (both start together, as near as counts as exact: once. A track placed to six decimals of a stud started 0.000004 mm
      // along the other, each was taken to leave the other, and both sets of points were built, one in the other)
      if ((forcing ? sa < 0.6 : sa <= ON_IT) && !mainOf(i, j, 'start')) continue;
      let t = 0;
      const L = Math.min(routeLength(b), routeLength(a) - sa);
      while (t < L) {
        const p = routePose(b, t);
        if (Math.abs(routeLat(a, [p[0], p[1]])) >= apart) break;
        t += o.step;
      }
      const dual = gs[i] === gs[j] ? onDual(i, j, [sa, sa + t], [0, t]) : undefined;
      (gs[i] !== gs[j] || dual ? refused : splits).push({ routes: [i, j], s: sa + t, spans: [[sa, sa + t], [0, t]], ...(forcing && { forced: true }), ...(dual && { dual }) });
    }
  // Merges: a route that ends on another, arriving the way it runs (the
  // points seen from the other end).
  for (let i = 0; i < routes.length; i++)
    for (let j = 0; j < routes.length; j++) {
      if (i === j) continue;
      const a = routes[i], b = routes[j], Lb = routeLength(b), e = routePose(b, Lb);
      if (Math.abs(routeLat(a, [e[0], e[1]])) > NEAR_LAT) continue;
      const se = routeSOf(a, [e[0], e[1]]);
      const pa = routePose(a, se);
      if (graded && Math.abs(heightAt(a, se) - heightAt(b, Lb)) >= GRADE_APART) continue;
      const off = Math.hypot(pa[0] - e[0], pa[1] - e[1]), dh = Math.abs(((pa[2] - e[2] + 540) % 360) - 180);
      if (off > NEAR_LAT) continue;
      if (se < 0.6) continue; // (ending where the other starts: a join, not points)
      const exact = off <= ON_IT && dh <= SPLIT_ANGLE;
      const forcing = !exact;
      if (gs[i] !== gs[j] && forcing) continue;
      if (oneEnd(i, j, 'end')) continue;
      if (forcing && !nearMiss(i, j, 'end', se, pa, off, dh)) continue;
      if (se > routeLength(a) - 0.6 && !mainOf(i, j, 'end')) continue; // both end together: once
      let t = 0;
      while (t < Math.min(Lb, se)) {
        const p = routePose(b, Lb - t);
        if (Math.abs(routeLat(a, [p[0], p[1]])) >= apart) break;
        t += o.step;
      }
      const dual = gs[i] === gs[j] ? onDual(i, j, [se, se - t], [Lb, Lb - t]) : undefined;
      (gs[i] !== gs[j] || dual ? refused : splits).push({ routes: [i, j], s: se - t, spans: [[se - t, se], [Lb - t, Lb]], merge: true, ...(forcing && { forced: true }), ...(dual && { dual }) });
    }

  // Points left out by hand: the routes' rails run through as fixed track
  // (and their flangeways are cut, as anywhere else they meet).
  const dropped: Split[] = [...refused];
  if (edits.drop) for (let k = splits.length - 1; k >= 0; k--) {
    const sp = splits[k], q = routePose(routes[sp.routes[0]], sp.merge ? sp.spans[0][1] : sp.spans[0][0]);
    if (edits.drop([q[0], q[1]], sp.routes)) dropped.unshift(...splits.splice(k, 1));
  }

  // Rail crossings.
  const crossings: Crossing[] = [];
  for (let i = 0; i < routes.length; i++)
    for (let j = i + 1; j < routes.length; j++)
      for (const sa of sides)
        for (const sb of sides) {
          if (!meet(i, j)) continue;
          const A = rails[i][sa], B = rails[j][sb], found: [number, number, Crossing][] = [];
          for (const ca of railChunks[i][sa]) for (const cb of railChunks[j][sb]) {
            if (ca.b[2] < cb.b[0] || cb.b[2] < ca.b[0] || ca.b[3] < cb.b[1] || cb.b[3] < ca.b[1]) continue;
            for (let k = ca.k0; k < ca.k1; k++)
            for (let m = cb.k0; m < cb.k1; m++) {
              const p1: Pt = [A[k][1], A[k][2]], p2: Pt = [A[k + 1][1], A[k + 1][2]];
              const p3: Pt = [B[m][1], B[m][2]], p4: Pt = [B[m + 1][1], B[m + 1][2]];
              // quick reject on bounding boxes
              if (Math.max(p1[0], p2[0]) < Math.min(p3[0], p4[0]) || Math.max(p3[0], p4[0]) < Math.min(p1[0], p2[0])
                || Math.max(p1[1], p2[1]) < Math.min(p3[1], p4[1]) || Math.max(p3[1], p4[1]) < Math.min(p1[1], p2[1])) continue;
              const x = segX(p1, p2, p3, p4);
              if (!x) continue;
              const [t, u] = x;
              const da = Math.atan2(p2[1] - p1[1], p2[0] - p1[0]), db = Math.atan2(p4[1] - p3[1], p4[0] - p3[0]);
              let ang = Math.abs(((da - db) * 180) / Math.PI) % 180;
              if (ang > 90) ang = 180 - ang;
              if (ang < 0.5) continue;  // rails running together (a split), not a crossing
              // (one over the other, on a grade: no crossing)
              if (graded && Math.abs(heightAt(routes[i], A[k][0] + t * (A[k + 1][0] - A[k][0])) - heightAt(routes[j], B[m][0] + u * (B[m + 1][0] - B[m][0]))) >= GRADE_APART) continue;
              found.push([k, m, {
                a: { route: i, side: sa, s: A[k][0] + t * (A[k + 1][0] - A[k][0]) },
                b: { route: j, side: sb, s: B[m][0] + u * (B[m + 1][0] - B[m][0]) },
                point: [p1[0] + t * (p2[0] - p1[0]), p1[1] + t * (p2[1] - p1[1])],
                angle: ang,
              }]);
            }
          }
          // (in the order of a plain pass along both rails)
          found.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
          crossings.push(...found.map((f) => f[2]));
        }

  // Grooves: where a rail's head runs through another route's flangeway.
  // (between gauges, a rail must be in the flangeway, not just along its edge: a narrower track within a wider one
  // shares a rail with it, on one line, and that rail's head lies along the other's flangeway all the way without being in it)
  const grooves: Groove[] = [];
  for (let i = 0; i < routes.length; i++)
    for (const sd of sides) {
      const pts = rails[i][sd];
      // (the three points across the rail's head at each sample)
      const heads = pts.map(([s]) => {
        const p = routePose(routes[i], s), r = (Math.PI * p[2]) / 180;
        return [-o.headHw, 0, o.headHw].map((d): Pt => [p[0] + (sd * gs[i] + d) * Math.cos(r), p[1] + (sd * gs[i] + d) * Math.sin(r)]);
      });
      for (let j = 0; j < routes.length; j++) {
        if (j === i || !meet(i, j)) continue;
        let open: number | undefined;
        for (let n = 0; n < pts.length; n++) {
          const s = pts[n][0];
          const cut = heads[n].some((q) => inBox(j, q) && inFlangeway(routes[j], q, o, gs[j], gs[i] !== gs[j] ? 0.01 : undefined) && !(graded && Math.abs(heightAt(routes[i], s) - heightAt(routes[j], routeSOf(routes[j], q))) >= GRADE_APART));
          if (cut && open === undefined) open = s;
          if (!cut && open !== undefined) { grooves.push({ route: i, side: sd, s0: open, s1: s, by: j }); open = undefined; }
        }
        if (open !== undefined) grooves.push({ route: i, side: sd, s0: open, s1: pts[pts.length - 1][0], by: j });
      }
    }

  const inSplit = (gr: Groove) => splits.some((sp) => {
    const k = sp.routes.indexOf(gr.route);
    return k >= 0 && sp.routes[1 - k] === gr.by && gr.s0 >= sp.spans[k][0] - 1 && gr.s1 <= sp.spans[k][1] + 1;
  });
  for (let k = grooves.length - 1; k >= 0; k--) if (inSplit(grooves[k])) grooves.splice(k, 1);

  // Check rails (switch.scad's): opposite each sharp rail crossing, inside the
  // other rail of each of the two routes, check_rail_len long, centred on the
  // crossing; shortened to stay clear of every other rail's head (dropped
  // under 12mm), and overlapping ones on the same side of a route merged.
  // (switch.scad only shortens them with three or more routes; with two they
  // are always clear on a switch.)
  const raw: CheckRail[] = [];
  const clear = (r: number, span: [number, number], s: number) => {
    const p = routePose(routes[r], s), rr = (Math.PI * p[2]) / 180;
    const pts: Pt[] = [span[0] - 0.5, span[1] + 0.5].map((off) => [p[0] + off * Math.cos(rr), p[1] + off * Math.sin(rr)]);
    return routes.every((_, j) => j === r || pts.every((q) => !inBox(j, q)) || pts.every((q) => sides.every((sd) => Math.abs(routeLat(routes[j], q) - sd * gs[j]) >= o.headHw + 0.3)));
  };
  for (const c of crossings) {
    // (sharper by more than a hair: tracks drawn to cross at the angle itself came out a millionth of a degree either
    // side of it, and two of an eight-way crossing's 24 rail crossings got check rails, the rest none. But the frog of
    // points whose routes part at the angle itself (a wye of R24 curves: 45 degrees) is guarded, as switch.scad's is)
    const frog = splits.some((sp) => sp.routes.includes(c.a.route) && sp.routes.includes(c.b.route));
    if (c.angle >= o.checkAngle - (frog ? 0 : CHECK_ANGLE_TOL)) continue;
    for (const [ref, other] of [[c.a, c.b], [c.b, c.a]]) {
      const g = gs[ref.route];
      const span: [number, number] = ref.side < 0
        ? [g - o.headHw - o.flangeway - o.checkRailW, g - o.headHw - o.flangeway]
        : [-g + o.headHw + o.flangeway, -g + o.headHw + o.flangeway + o.checkRailW];
      const reach = (dir: number) => {
        let d = 0;
        while (d < o.checkRailLen / 2 && clear(ref.route, span, ref.s + dir * (d + 1))) d += 1;
        return d;
      };
      const a = reach(-1), b = reach(+1);
      if (a + b >= 12) raw.push({ route: ref.route, side: (-ref.side) as Side, s0: ref.s - a, s1: ref.s + b, offset: span[0], width: o.checkRailW, by: other.route });
    }
  }
  const checkRails: CheckRail[] = [];
  for (const cr of raw) {
    const hit = checkRails.find((m) => m.route === cr.route && m.side === cr.side && cr.s0 <= m.s1 + 4 && cr.s1 >= m.s0 - 4);
    if (hit) { hit.s0 = Math.min(hit.s0, cr.s0); hit.s1 = Math.max(hit.s1, cr.s1); }
    else checkRails.push({ ...cr });
  }

  return { crossings, grooves, checkRails, splits, dropped, near, ...(refused.length && { refused }) };
}
