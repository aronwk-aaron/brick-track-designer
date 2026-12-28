// Fixed trackwork pieces from any set of routes: every route's rails laid in
// full, each route's flangeways cut into the other routes' rails (so frogs
// and crossings fall out of the geometry), check rails where the solver puts
// them, a track bed under all the routes, end connectors and breakaway
// supports at every route end, and an underside as a LEGO plate's on the grid
// of the first route's start (hollow, with anti-stud tubes: underside.ts), so
// the piece sits on plates and baseplates.
import type { Pose, Route } from '../route/route';
import { handForward, handS, hasRoll, hostedEnds, poseToWorld, railPoint, routeLat, routeLength, routePose, routeRoll, routesBox, routeSOf, worldToPose } from '../route/route';
import { solve, type Solution, type SolverOptions, SOLVER_DEFAULTS } from '../route/solver';
import { clipNear, Scad, T, R, type CS, type Man, type Vec2 } from './scad';
import { type Bank, bankPoint, sweepRoute, trackBank } from './sweep';
import { ANTISTUD_FIT, connectorKeep, connectorUnderside, type Grip, hollowGrid, rowUnderside, sleeperUnderside } from './underside';
import { type ExtraBuilt, extraRails } from './extrarails';
import { laySleepers, localSleepers, shapedSleeper } from './handsleepers';
import { DEFAULTS, PLATE_H, RAIL_PROFILE, scadParity, STUD, Track, type TrackOptions } from './track';
import { StudPlaces } from './studs';
import { pitchRow, studGap } from './studpitch';
import { BUFFER_DEFAULTS, BUFFER_RAIL_END, type BufferOptions, bufferStop, couplerSupports, endAxleHoles, inBufferPost, trackSeat } from './extras';

export interface CrossingOptions extends TrackOptions {
  flangeway: number;       // 3 (LEGO drawing)
  flangewayDepth: number;  // 3, down from the rail top
  checkRailW: number;      // 1
  /** The check rails' ends flared away from the rail they guard by this much over their last 4 mm (as the switches' are), mm; 0: square. */
  checkRailFlare?: number;
  supports: boolean;       // breakaway print supports at the route ends
  /**
   * Underside: 'edges' is hollow like a LEGO plate, with anti-stud tubes that
   * grip along the edges and every 4 studs inside, and thin posts elsewhere;
   * 'all' has a tube at every corner between four studs, as a LEGO plate
   * (holds harder); 'cells' a square cell for each stud, the rest solid, so
   * the first layer is one web (underside.ts cellGrid).
   */
  grip: Grip;
  /** On ballast (switch.scad's generate_ballast), with the wider bottom ("buddy") layer, or none: track only. */
  ballast?: 'none' | 'ballast' | 'buddy';
  /** With ballast: the underside, anti-stud (hollow with tubes) or float (flat). */
  bottomStyle?: 'antistud' | 'float';
  /**
   * The studs on the bed (on the sleepers, between and beside the rails):
   * 'grid', on the baseplate's stud grid, wherever they're clear; 'follow',
   * in rows along each track, on lines across it a stud apart at its centre
   * line, as the OpenSCAD curves have them (straight rows across a curve that
   * LEGO tiles fit on), off the baseplate's grid on a curve.
   */
  curveStuds?: 'grid' | 'follow';
  /**
   * Track only: under the rails a solid bed ('bed', as LEGO's switches), or
   * where the track is plain, sleepers with gaps between them ('sleepers', as
   * LEGO's straights and curves: straight.scad's), sleeperWidthStuds wide and
   * sleeperGapStuds apart; the bed kept where it meets another route and
   * under the points.
   */
  sleepers?: 'bed' | 'sleepers';
  /** Track only: the underside's tubes on the baseplate's stud grid ('baseplate'), or in rows along the track and turned with it ('track', as LEGO track's: for track off the grid, or on other studs) */
  undersideGrid?: 'baseplate' | 'track';
  sleeperGapStuds?: number;
  /**
   * Track only, on sleepers: the ties where routes part past a frog. 'long' (or left out): long ties square to the first
   * route, across them all, for as long as their sleepers would overlap. 'route': past the frog each route has its own,
   * square to it, cut short in whole studs on its side of the line midway to the other route (ownTie).
   */
  tiesPastFrog?: 'long' | 'route';
  /** Track only, on sleepers: where routes cross at 50 degrees or less, a solid bed ('solid', or left out) or long ties through the crossing ('ties'). */
  diamondBed?: 'solid' | 'ties';
  /** (buffer.scad) Route ends that end in a buffer stop, by where they are (mm), and the buffers' settings. */
  buffers?: [number, number][]; buffer?: BufferOptions;
  /** (straight.scad's technic_axle_holes) On ballast with the buddy: LEGO axle holes through each end. */
  axleHoles?: boolean;
  /** (clip_and_peg_on_ballast) On ballast: the end connectors keep their snap peg and C-clip. */
  pegOnBallast?: boolean;
  /** (expert, stage 6) End connectors set by hand, by where they are (mm): with their peg and clip or without, over the default. */
  pegs?: { at: [number, number]; peg: boolean; /** square rail ends: no tongues either, the rails run flush to the end */ square?: boolean }[];
  /** (expert) On ballast, at a buffer stop's end: the ballast's steps carried on round the end ('stepped'), not cut off square with it. */
  ballastEnds?: 'square' | 'stepped';
  /** (generate_track off, generate_ballast on) The ballast alone, with a seat (this much clear each side, mm) the separately printed track drops into. */
  ballastOnly?: number;
  /** No two studs closer than a stud's pitch (studpitch.ts): the ones that would be left out, and the ballast's rows spaced a pitch or more. Off: only never touching. */
  studsFullPitch?: boolean;
  /** (expert, stage 7) Areas kept free of studs, by hand (mm, the design's frame, [x0, y0, x1, y1]): a stud whose middle is inside one isn't made, whole (an end connector's, a sleeper's, a tie's, the bed's). */
  studsOff?: [number, number, number, number][];
}

export const CROSSING_DEFAULTS: CrossingOptions = { ...DEFAULTS, flangeway: 3, flangewayDepth: 3, checkRailW: 1, supports: true, grip: 'edges' };

const RAIL_TOP = PLATE_H + 6.4;
const HEAD_HW = 1.25;
const END = 4;        // rails stop this far from a route end (the connector takes over)
/** (mm) How long the flare at each end of a check rail is. */
export const CHECK_FLARE = 4;
/** (mm) How far a rail runs on into its end connector's tongue (rooted, below). */
const RAIL_ROOT = 0.05;
const BED_END = 8;    // the track bed stops here (the connector's base is the rest)
/** (mm) With sleepers, a check rail may run this far over no sleeper, tie or bed (a gap between sleepers crossed at a slant); further, it gets bed under it. */
export const CHECK_UNHELD = 24;
/** (mm) How far from a cut's line its joint reaches: a rail's tongues' room is 8 square, its corners 5.7 out (cutter.ts tongueCut). */
const CUT_JOINT = 6;
/** (mm) A long tie crosses a gap wider than this to the next track beside (sleeper end to sleeper end: two studs) only if it gets to it. */
const TIE_GAP = 16;
/** (mm3) With sleepers, a bit of check rail smaller than this, cut off by other routes' flangeways and over nothing, is taken out: it would be loose. */
const CHECK_STUB = 80;
/** (mm) How deep into an end connector the room for the next piece's rail ends goes (track.ts endpointRoom); the ends themselves reach 4 in, so solid from JOINT_IN on is clear of them. */
const JOINT_ROOM = 4.4, JOINT_IN = 4.2;
/** (mm) How high the bed may go under the lower kind of the next piece's rail ends (their foot is 2.4 up). */
const UNDER_LOW = 2.2;
/** (mm) A check rail stops this far short of the points' blades where they swing. */
const CHECK_CLEAR = 1;

/** Place a shape given in a pose's frame (origin at the pose, +y along the heading). */
/** (mm) Rows of studs closer than a stud apart less this are one row (a short piece's two ends': crossingPiece). */
export const ROW_CLEAR = 0.05;
/** (mm) What's left beside a short piece's channel thinner than this is taken out with it (crossingPiece). */
const THIN = 0.6;
/** (mm) A tube or post in the hollow this far at least from a single row's channel (its pins in it). */
const ROW_GAP = 0.4;
type P3 = [number, number, number];
const atPose = (m: Man, p: P3) => T(R(m, [0, 0, p[2]]), [p[0], p[1], 0]);

// Banked track (curves.scad's bank_piece): the track bed (the bed, rails,
// check rails and the studs on it, and the ballast's top layer, which is the
// bed) turned along a banked route by its roll about the bed's inner edge (not the inner rail's foot, as curves.scad's:
// the bed inside the rail came down onto the baseplate's studs under it),
// the gap opened under the raised side filled, and kept above z = 0: the
// ballast's lower layers and the underside stay flat on the baseplate.
// (A route's roll comes from its segments: see route.ts.)
/** A shape in a route end's frame turned by roll degrees about the bank's pivot (as sweepRoute turns the track there). */
const bankTurn = (m: Man, b: Bank, roll: number): Man => {
  if (Math.abs(roll) < 1e-12) return m;
  const px = roll > 0 ? -b.pivotX : b.pivotX;
  return T(R(T(m, [-px, 0, -b.pivotZ]), [0, -roll, 0]), [px, 0, b.pivotZ]);
};
/** What of m is above z (banked track kept above the bed's bottom, as curves.scad's bank_piece). */
const aboveZ = (s: Scad, m: Man, z: number) => { const big = 1e5; return s.intersection(m, T(s.cube([2 * big, 2 * big, 400]), [-big, -big, z])); };
/** A banked route's bed: the bed's section run 20 mm down, swept turned, cut off at z = floor (0; on ballast a little into the layer under it, to fuse with it) (the gap under the raised side filled). */
function bankedBed(s: Scad, rt: Route, b: Bank, hw: number, floor = 0, s0 = 0, s1 = Infinity): Man {
  const big = 1e5;
  return s.intersection(sweepRoute(s, s.square([2 * hw, PLATE_H + 20]).translate([-hw, -20]), rt, s0, s1, b), T(s.cube([2 * big, 2 * big, 200]), [-big, -big, floor]));
}
/** A sleeper (in its frame, at its middle) on a banked route: turned by the roll there, filled under, cut off at z = 0. */
function bankedSleeper(s: Scad, m: Man, b: Bank, roll: number, sleeperLen: number, w: number): Man {
  if (Math.abs(roll) < 1e-9) return m;
  const fill = T(s.cube([sleeperLen, w, 20]), [-sleeperLen / 2, -w / 2, -20]);
  return aboveZ(s, bankTurn(s.union([m, fill]), b, roll), 0);
}
/** The top t of each banked route's bed, turned with it (kept clear of the underside's cuts: the inner side comes down to near the bottom). */
function bankedRoof(s: Scad, routes: Route[], sleeperLens: number[], t: number): Man {
  return s.union(routes.map((rt, k) => { const hw = sleeperLens[k] / 2 + 1; return hasRoll(rt) ? sweepRoute(s, s.square([2 * hw, 20 + t]).translate([-hw, PLATE_H - t]), rt, 0, Infinity, trackBank(sleeperLens[k])) : undefined; }).filter((m): m is Man => !!m));
}
/** A connector (or anything at a route end, in its frame, y into the route) at a banked end: turned with the bed, filled under, cut off at z = 0. */
function bankedEnd(s: Scad, m: Man, b: Bank, roll: number, sleeperLen: number, start: boolean): Man {
  const fill = T(s.cube([sleeperLen, 8, 20]), [-sleeperLen / 2, start ? 0 : -8, -20]), big = 1e4;
  return s.intersection(bankTurn(s.union([m, fill]), b, roll), T(s.cube([2 * big, 2 * big, 200]), [-big, -big, 0]));
}
/** A route end's breakaway supports (down to z0) at a banked end: made longer, turned with the rail ends, cut off at z0. */
function bankedSupports(s: Scad, mk: (z0: number) => Man, b: Bank, roll: number, z0: number): Man {
  const big = 1e4;
  return s.intersection(bankTurn(mk(z0 - 15), b, roll), T(s.cube([2 * big, 2 * big, 200]), [-big, -big, z0]));
}
/** A stud on the bed at q, on a banked route there: turned with the bed (undefined: level there). */
function bankedStud(routes: Route[], sleeperLens: number[], q: [number, number], z: number, stud: Man): Man | undefined {
  const k = routes.findIndex((r2, j) => hasRoll(r2) && Math.abs(routeLat(r2, q)) <= sleeperLens[j] / 2);
  if (k < 0) return undefined;
  const rt = routes[k], b = trackBank(sleeperLens[k]);
  const sq = routeSOf(rt, q), roll = routeRoll(rt, sq);
  if (Math.abs(roll) < 1e-9) return undefined;
  const [x, zz] = bankPoint(b, roll, routeLat(rt, q), z), p = railPoint(rt, sq, x);
  return T(R(stud, [0, -roll, routePose(rt, sq)[2]]), [p[0], p[1], zz]);
}

/** What a network piece (switch/network.ts) adds to the fixed trackwork: points built in. */
export interface CrossingExtras {
  /** cuts to each route's rails only (by route index): blades replacing rails, planed stock feet */
  railCuts?: Map<number, Man[]>;
  /** route ends inside the piece ("i:start" / "i:end"), where a route starts or ends on another: no connector there */
  innerEnds?: Set<string>;
  /** added to the piece, and cut from it at the end */
  adds?: Man[]; cuts?: Man[];
  /** (expert) where a rail runs through another route's flangeway uncut (a frog's "runs through"): no flangeway is cut in a rail inside these */
  keeps?: Man[];
  /** the stud grid's origin and heading (default: the first route's start), so tiles of one layout share it */
  gridPose?: Pose;
  /** more floor to hollow out underneath with tubes, like the track bed's (the throw arms): rectangles [x0, x1, y0, y1] in frame P */
  hollows?: { P: Pose; r: [number, number, number, number] }[];
  /** (sleepers) the lines the piece will be cut along (for the bed, the baseplates): the bed kept across each, so the parts have floor there to join with */
  bedAt?: { p: [number, number]; d: [number, number]; len?: number; /** how far either side of it, mm (10) */ reach?: number }[];
  /** (sleepers) which piece of trackwork each route is of (a number each; app/jointcuts.ts trackGroups), where the piece is cut at its tracks' joints: no long tie from a route across to one of another piece, which would hold the two together past the cut */
  groups?: number[];
  /** where studs stand though something's added there (a throw arm under other track: that track's studs on it) */
  /** (points with a lip over the blades' fronts) whether an end connector's stud at q would stand into the lip's wall (network.ts lipMeets): it's left out */
  lipMeets?: (q: [number, number]) => boolean;
  studsOn?: (q: [number, number]) => boolean;
  /** (the points' adds) where studs can't stand for them (network.ts studsOffOf): in their boxes, studs stand elsewhere; unset, nowhere in their boxes */
  studsOff?: (q: [number, number]) => boolean;
  /** (expert, stage 5) where no stud stands at all, in or out of the adds' boxes: under a points blade made longer by hand */
  studsAlsoOff?: (q: [number, number]) => boolean;
  /**
   * (points another route's track runs through: studsOff is their adds' boxes there, as it was) where a stud can't
   * stand for the points' parts, for studs put in after all the others: a spot the boxes alone turned down is tried
   * again once every other stud has its place, so no stud the piece had is moved or left out for a new one
   */
  studsAfter?: (q: [number, number]) => boolean;
  /**
   * (out) studsAfter's studs: where each would stand. They aren't made here: the piece is cut into its parts as it was
   * without them (a stud on a cut, or a part's size with them, changed what the cuts left), and each is stood on the
   * part that has all its footing afterwards (build.ts standStuds). Not given: none are worked out.
   */
  after?: [number, number][];
  /** the points' blades, where each swings (network.ts: what each takes out of the rails it replaces): no check rail comes within CHECK_CLEAR of one */
  blades?: Man[];
  /** (the ballast alone) the seat to cut, from the bed up, in place of the track's own outline: a bought piece's footprint */
  seat?: Man;
  /**
   * each route that the next piece of the same track runs on from inside the piece, and that piece (by index) (two pieces of one
   * track built together, app/sections.ts): its rails, bed and ballast run FUSE_ON on into that one, so the two fuse
   * into one solid there. Laid end to end only, their faces met all but exactly on a curve (each piece's swept from its
   * own start), and the part had a wall of no thickness across the track there: edges shared by four triangles
   */
  fuse?: Map<number, number>;
}

/** (mm) How far a piece's rails, bed and ballast run on into the next piece of its track (CrossingExtras.fuse), as sweepRoute runs each segment into the next. */
export const FUSE_ON = 0.02;

/** Route ends that another route runs on from, end to end (a route drawn in two, the track into a wye's toe): "i:start" / "i:end". */
export function joinedEnds(routes: Route[]): Set<string> {
  const out = new Set<string>();
  const endsAll = routes.flatMap((rt, i) => { const a = routePose(rt, 0), b = routePose(rt, routeLength(rt)); return [{ k: `${i}:start`, p: a, leave: a[2] }, { k: `${i}:end`, p: b, leave: b[2] + 180 }]; });
  for (const a of endsAll) for (const b of endsAll)
    if (a !== b && Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1]) < 0.01 && Math.abs(((((a.leave - b.leave) % 360) + 540) % 360) - 180) > 179.5) out.add(a.k); // (leaving opposite ways: one runs on from the other; a loop's own ends too)
  return out;
}

/** (degrees) */
const SQUARE_NEAR = 0.1;
/**
 * The routes whose end meets another route's end, the two drawn toward each other, a hair off square to the axes (within
 * SQUARE_NEAR degrees): one of the two. Square to them the two end faces are one plane exactly; a hair off, each worked
 * out along its own track, they lie a rounding apart, and what's between them is a sheet of no thickness across the part.
 * Found only there: none on ballast where the one starts at the other's end, nor at a real slant (22.5, 45 degrees),
 * where running on moved a set's cuts for nothing.
 * starts: (without ballast) also a route whose end meets another's start, the two one line: the same sheet there, up
 * the bed and across both rails ('Double pass-through crossover R40, left', two of its straights drawn in two lengths
 * 0.003 degrees off the axis: most of its edges shared by more than two triangles).
 */
export function skewMeets(routes: Route[], starts = false): Set<number> {
  const out = new Set<number>(), ends = routes.map((rt) => routePose(rt, routeLength(rt)));
  ends.forEach((e, i) => {
    const off = Math.abs(e[2] - 90 * Math.round(e[2] / 90));
    if (!routes[i].segments.length || off < 1e-7 || off > SQUARE_NEAR) return;
    if (starts && routes.some((q, j) => j !== i && q.segments.length && Math.hypot(e[0] - q.start[0], e[1] - q.start[1]) < 0.01 && Math.abs((((e[2] - q.start[2] + 180) % 360) + 360) % 360 - 180) < 0.5)) out.add(i);
    else if (ends.some((q, j) => j > i && routes[j].segments.length && Math.hypot(e[0] - q[0], e[1] - q[1]) < 0.01 && Math.abs(((((e[2] - q[2]) % 360) + 360) % 360) - 180) < 0.5)) out.add(i);
  });
  return out;
}

/**
 * Sleeper centres along a route of length L (mm), as straight.scad's
 * sleeper_js: gapStuds apart, the first that far from the end connector (half
 * of it from an end that runs on into another route), spread round the middle
 * by whole studs, so on a straight that starts on the stud grid their posts are
 * on it too.
 */
export function sleeperSpots(L: number, in0: boolean, in1: boolean, gapStuds: number, wStuds: number, curved = false): number[] {
  const sp = gapStuds + wStuds, ja = in0 ? sp / 2 : 1 + gapStuds + wStuds / 2, jb = in1 ? sp / 2 : 1 + gapStuds + wStuds / 2;
  const jMax = L / STUD - jb;
  // (a piece too short for a sleeper that far from both connectors, but with room for one between them (each a stud
  // deep): one in its middle, on a whole stud. Without it nothing joined its rails: each stood on one connector's half
  // only, and the piece came as two loose halves)
  if (jMax < ja - 1e-9) return !in0 && !in1 && L / STUD >= 2 + wStuds - 1e-9 ? [Math.floor(L / STUD / 2 + 1e-9) * STUD] : [];
  // (a curve with connectors both ends: off the stud grid anyway, so the arc split evenly from end to end, as many
  // gaps as come nearest the gap set (curves.scad's sleeper_angles, as LEGO's R40 and BrickTracks' curves: a
  // BrickTracks R120 piece, 23.6 studs, 6 gaps of 3.9, not 4 at 4 and the 3.6 left over at one end))
  const g = Math.round(L / STUD / sp);
  if (curved && !in0 && !in1 && g >= 2 && L / STUD / g >= wStuds + 1) return Array.from({ length: g - 1 }, (_, k) => ((k + 1) * L) / g);
  const n = Math.floor((jMax - ja) / sp + 1e-9) + 1, j0 = ja + Math.floor(((jMax - ja) - (n - 1) * sp) / 2 + 1e-9);
  return Array.from({ length: n }, (_, k) => (j0 + k * sp) * STUD);
}

/**
 * A route's own sleepers' centres along it (mm), built as a piece: as the whole route has them, unless this stretch of
 * it has an end connector of its own partway along it (then its own, from its connectors). in0, in1: its ends that run
 * on into another route.
 */
export function ownSleeperSpots(rt: Route, in0: boolean, in1: boolean, gapStuds: number, wStuds: number): number[] {
  const L = routeLength(rt), wf = rt.sleeperFrame;
  const f = wf && (in0 || wf.s0 < 0.01) && (in1 || wf.s0 + L > wf.L - 0.01) ? wf : { s0: 0, L, in0, in1 };
  const curved = (f !== wf || !!wf.even) && rt.segments.every((sg) => sg.kind === 'arc');
  return sleeperSpots(f.L, f.in0, f.in1, gapStuds, wStuds, curved).map((v) => v - f.s0).filter((v) => v >= 0 && v <= L);
}

/** grips, if given, gets the centres of the gripping anti-stud tubes under the bed (mm). */
export function crossingPiece(s: Scad, routes: Route[], o: CrossingOptions = CROSSING_DEFAULTS, solution?: Solution, grips?: [number, number][], x0: CrossingExtras = {}): Man {
  // (route ends that another route runs on from, end to end (a route drawn in two, the track into a wye's toe): inner
  // ends too, the piece one through there, not two connectors laid over each other inside it)
  const joined = new Set([...(x0.innerEnds ?? []), ...joinedEnds(routes)]);
  const x: CrossingExtras = { ...x0, innerEnds: joined };
  // (ends that run on into another route's end, or a loop's own: its bed runs on through there, no rim across it)
  const runOn = joinedEnds(routes);
  // (one track running on into another's end a hair off square: on FUSE_ON past it too, as a piece of one track into
  // the next (x.fuse). The bed and ballast, 68 to 96 mm across, had a sheet of no thickness between the two there
  // ('Double turnout R56 and R40', its two straights set 0.001 degrees off the axis))
  const skew = skewMeets(routes, !o.ballast || o.ballast === 'none');
  // (a route's sweep from a to b; at an end in x.fuse, on FUSE_ON past it along its last segment, a piece of its own:
  // the route's own sweep as ever, so its faces are as they were up to its end)
  // (its piece past the end alone, from FUSE_ON back: none where it isn't fused)
  // (rails: rail true. A rail on a curve running on into the next piece's curve: the route with a segment added, swept from
  // FUSE_ON back, so one sweep starts at the joint itself. Swept as one segment, its chord crossed the joint a hair off the
  // two pieces' own ends, and where another route's flangeway cuts the rail there (an R104 switch's branch built in two
  // lengths, its joint across the straight's rail) the cut left a strip on the joint: edges shared by more than two
  // triangles)
  const runOnPast = (cs: CS, i: number, a = 0, bank?: Bank, rail = false) => {
    const rt = routes[i], L = routeLength(rt), sg = rt.segments[rt.segments.length - 1];
    if (!(nextOf[i] >= 0 || skew.has(i)) || !sg || hasRoll(rt)) return undefined;
    const seg = (l: number): Route['segments'][number] => (sg.kind === 'straight' ? { kind: 'straight', length: l } : { kind: 'arc', radius: sg.radius, angle: (Math.sign(sg.angle) * l * 180) / (Math.PI * sg.radius) });
    const a0 = Math.max(a, L - FUSE_ON);
    if (rail && sg.kind === 'arc' && nextOf[i] >= 0 && routes[nextOf[i]].segments[0]?.kind === 'arc') return sweepRoute(s, cs, { ...rt, segments: [...rt.segments, seg(FUSE_ON)] }, a0, L + FUSE_ON, bank);
    // (anywhere else one sweep of one segment, FUSE_ON back to FUSE_ON on: the route with a segment added, swept from FUSE_ON
    // back, ran its last segment on into the added one by sweepRoute's own 0.02 mm, the two lying on each other there, their
    // end faces at one place: slivers too fine for a file, which the cuts after (cutter.ts cellOf) read back another shape)
    return sweepRoute(s, cs, { ...rt, start: routePose(rt, a0), segments: [seg(L + FUSE_ON - a0)] }, 0, Infinity, bank);
  };
  const sweepOn = (cs: CS, i: number, a = 0, b = Infinity, bank?: Bank, rail = false) => {
    const m = sweepRoute(s, cs, routes[i], a, b, bank), past = b >= routeLength(routes[i]) - 1e-6 ? runOnPast(cs, i, a, bank, rail) : undefined;
    return past ? s.union([m, past]) : m;
  };
  const t = new Track(s, o), c = t.c;
  // (mixed gauges: a route with a gauge of its own (Route.gauge) has its own track: its rails' offset, its sleepers'
  // length, its end connectors. The rest, and every route of a design with one gauge, the piece's)
  const tOf = routes.map((rt) => (rt.gauge === undefined || rt.gauge === c.trackGauge ? t : new Track(s, { ...o, gaugeStuds: rt.gauge / STUD - 1 })));
  const cOf = tOf.map((tt) => tt.c), gOf = cOf.map((ci) => ci.railOffset), lenOf = cOf.map((ci) => ci.sleeperLen);
  // (mixed gauges: a narrower route's end in a wider one's (route.ts hostedEnds) is at the piece's edge, though the
  // points' routes run on from one another there (a narrow-gauge switch's toe on dual-gauge track): not an inner end, its
  // rails cut back and its sleepers clear of the end for the next piece's, as the wider one's are)
  const hosted = hostedEnds(routes, gOf);
  for (const h of hosted) joined.delete(`${h.route}:${h.end}`);
  // (route ends that end in a buffer stop: no connector, the rails run into its posts, the bed and ballast to the end)
  const bufAt = (q: Pose) => !!o.buffers?.some((b) => Math.hypot(b[0] - q[0], b[1] - q[1]) < 0.5);
  const bufEnd = (i: number, end: 'start' | 'end') => !x.innerEnds?.has(`${i}:${end}`) && bufAt(end === 'start' ? routes[i].start : routePose(routes[i], routeLength(routes[i])));
  // (expert, stage 6: an end connector set by hand to have its peg and clip, or not, by where it is; else as ever)
  const pegAt = (i: number, end: 'start' | 'end') => { const q = end === 'start' ? routes[i].start : routePose(routes[i], routeLength(routes[i])); return o.pegs?.find((p) => Math.hypot(p.at[0] - q[0], p.at[1] - q[1]) < 0.5); };
  const pegSet = (i: number, end: 'start' | 'end') => pegAt(i, end)?.peg;
  // (square rail ends: where the app asks for them, which has already kept them off where they can't be (app/connectors.ts
  // squareBlocked: tilted track, extra rails ending in tongues, the ballast alone's seat), and said so)
  const squareSet = (i: number, end: 'start' | 'end') => !!pegAt(i, end)?.square && !scadParity();
  // (the ballast alone, printed apart from the track: no supports, the track's connectors with their peg and clip for its seat)
  const alone = o.ballastOnly !== undefined;
  if (alone) o = { ...o, supports: false };
  const sol = solution ?? solve(routes, { ...SOLVER_DEFAULTS, gauge: c.trackGauge, flangeway: o.flangeway, checkRailW: o.checkRailW } as SolverOptions);
  const rect = (x0: number, x1: number, z0: number, z1: number) => s.square([x1 - x0, z1 - z0]).translate([x0, z0]);
  // (a check rail stops CHECK_CLEAR short of a set of points' blades, where they swing (x.blades): it never runs over
  // or into the moving parts. Cut back from either end; under 12 mm left, none (as the solver drops one so short))
  const checkRails = !x.blades?.length || !sol.checkRails.length ? sol.checkRails : (() => {
    // (the blades' outline, once, as plain points: tested in plain sums, no kernel shapes made for each step along a check
    // rail, which the kernel kept: the memory test's builds grew by 60 MB)
    const projs = x.blades!.map((m) => m.project()), foot = s.w.CrossSection.union(projs), fb = foot.bounds(), polys = foot.toPolygons() as Vec2[][];
    for (const cs of [...projs, foot]) cs.delete();
    const segD = (q: Vec2, a: Vec2, b: Vec2) => { const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l2)) : 0; return Math.hypot(q[0] - a[0] - t * dx, q[1] - a[1] - t * dy); };
    const inside = (q: Vec2) => { let n = 0; for (const pg of polys) for (let k = 0, j = pg.length - 1; k < pg.length; j = k++) { const [xi, yi] = pg[k], [xj, yj] = pg[j]; if ((yi > q[1]) !== (yj > q[1]) && q[0] < ((xj - xi) * (q[1] - yi)) / (yj - yi) + xi) n++; } return n % 2 === 1; };
    const near = (q: Vec2, r: number) => inside(q) || polys.some((pg) => pg.some((a, k) => segD(q, a, pg[(k + 1) % pg.length]) < r));
    return sol.checkRails.flatMap((cr) => {
      const rt = routes[cr.route], L = routeLength(rt), mid = cr.offset + cr.width / 2, r = cr.width / 2 + (o.checkRailFlare ?? 1.5) + CHECK_CLEAR;
      const blocked = (v: number) => {
        const q = railPoint(rt, Math.max(0, Math.min(L, v)), mid) as Vec2;
        if (q[0] < fb.min[0] - r || q[0] > fb.max[0] + r || q[1] < fb.min[1] - r || q[1] > fb.max[1] + r) return false;
        return near(q, r);
      };
      let a = cr.s0, b = cr.s1;
      while (a < b && blocked(a)) a += 0.5;
      while (b > a && blocked(b)) b -= 0.5;
      if (a === cr.s0 && b === cr.s1) return [cr];
      return b - a >= 12 ? [{ ...cr, s0: a, s1: b }] : [];
    });
  })();

  // Each route's flangeways: the band just inside each rail, from flangeway
  // depth below the rail top up, swept along the whole route.
  const bands = routes.map((rt, i) => { const g = gOf[i]; return sweepRoute(s,
    rect(g - HEAD_HW - o.flangeway, g - HEAD_HW, RAIL_TOP - o.flangewayDepth, RAIL_TOP + 1)
      .add(rect(-g + HEAD_HW, -g + HEAD_HW + o.flangeway, RAIL_TOP - o.flangewayDepth, RAIL_TOP + 1)), rt, 0, Infinity, trackBank(lenOf[i])); });
  // (only the routes near enough to cut each other: on a big layout, every
  // route against every other is most of the work)
  const boxes = routes.map((rt, i) => routesBox([rt], lenOf[i] / 2 + 4));
  const meet = (a: number[], b: number[]) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
  // (nor one piece of a track by the next piece of it, fused to it (x.fuse): one track's flangeways don't cut its own
  // rails. They cut each other's rails' ends there, the faces all but on each other, and left edges shared by four
  // triangles at the joint)
  // (the piece each one runs on into, fused (x.fuse); and each fused run of pieces' first, its chain)
  // (by the build's own pairing, not where they meet: at a toe, every track setting out from there starts on the one end)
  const nextOf = routes.map((_, p) => { const q = x0.fuse?.get(p); return q !== undefined && q >= 0 && q < routes.length && q !== p ? q : -1; });
  const chainOf = routes.map((_, i) => i);
  for (let n = 0; n < routes.length; n++) nextOf.forEach((q, p) => { if (q >= 0) chainOf[q] = chainOf[p]; });
  const inChain = (i: number) => nextOf[i] >= 0 || nextOf.includes(i), fused = (i: number, j: number) => inChain(i) && inChain(j) && chainOf[i] === chainOf[j];
  const othersBands = (i: number) => bands.filter((_, j) => j !== i && meet(boxes[i], boxes[j]) && !fused(i, j));
  const nearCuts = (i: number, ms: Man[]) => ms.filter((m) => { const bb = m.boundingBox(); return meet(boxes[i], [bb.min[0], bb.min[1], bb.max[0], bb.max[1]]); });

  // On ballast (track_lib.scad's, as the switches have it): two plates
  // thick, its top at the sleepers' top, the top layer as wide as the
  // sleepers and each step below a stud wider; with buddy, a wider bottom
  // layer under it.
  const onBallast = !!o.ballast && o.ballast !== 'none', buddy = o.ballast === 'buddy', antistud = (o.bottomStyle ?? 'antistud') === 'antistud';
  const topWOf = (i: number) => lenOf[i], midWOf = (i: number) => lenOf[i] + 2 * STUD, botWOf = (i: number) => lenOf[i] + 4 * STUD, thick = 2 * PLATE_H, bz0 = -PLATE_H;
  // (expert: a route's ballast wider or narrower on a side, by hand (Route.hand.ballast: past the sleepers' ends, on the
  // drawn route's left and right): each layer's reach on side sd (-1 left, 1 right) of the route as it runs here)
  const handBal = (i: number, sd: number) => { const h = routes[i].hand; return h?.ballast ? ((sd < 0) === handForward(h) ? h.ballast.left : h.ballast.right) : undefined; };
  const midHalf = (i: number, sd: number) => { const b = handBal(i, sd); return b === undefined ? midWOf(i) / 2 : lenOf[i] / 2 + b; };
  const botHalf = (i: number, sd: number) => { const b = handBal(i, sd); return b === undefined ? botWOf(i) / 2 : lenOf[i] / 2 + b + STUD; };
  const buddyT = antistud ? PLATE_H : thick / 4, bottomZ = onBallast ? (buddy ? bz0 - buddyT : bz0) : 0;
  const parts: Man[] = [];
  // Track only with sleepers: where each route needs the bed after all (s ranges): near another route (their beds
  // meet: switches, crossings, tracks side by side), and under the points and the throw's floor
  const sleepered = !onBallast && o.sleepers === 'sleepers';
  // (as real turnouts: where tracks run close together at a small angle (points, crossovers), long ties across them
  // all with gaps between, frogs and all, not a solid bed; solid only by the points' parts, across tracks crossing at
  // an angle, and at the cuts)
  const headingDiff = (a: number, b: number) => { const d = Math.abs((((a - b) % 360) + 540) % 360 - 180); return Math.min(d, 180 - d); };
  const zoned = sleepered ? routes.map((_, i) => bedZones(i)) : [];
  const zones: [number, number][][] = zoned.map((z) => z.core);
  const tieZones: [number, number][][] = zoned.map((z) => z.tie);
  // (with sleepers: where each is, by route and along it, and its ends across the track (a long tie's reach further), for the underside)
  const sleeperAt: { i: number; v: number; lo: number; hi: number; P?: Pose }[] = [];
  const inZone = (i: number, sAt: number, m = 0) => zones[i].some(([a, b]) => sAt >= a + m && sAt <= b - m);
  const inTie = (i: number, sAt: number) => tieZones[i].some(([a, b]) => sAt >= a && sAt <= b);
  // (a long tie square to a route at P, reaching lo to hi across it: too near an end connector to be built)
  const tieEnds = routes.flatMap((r2, k) => [!x.innerEnds?.has(`${k}:start`) && { e: routePose(r2, 0), len: lenOf[k] }, !x.innerEnds?.has(`${k}:end`) && { e: routePose(r2, routeLength(r2)), len: lenOf[k] }]).filter((e): e is { e: Pose; len: number } => !!e);
  // (the ties and sleepers built so far, the lower routes' first: a route's spot under one of them, within half a tie
  // spacing, is served)
  const tiesBuilt: { i: number; P: Pose; lo: number; hi: number }[] = [];
  const served = (i: number, q: Vec2) => tiesBuilt.some((tb) => {
    if (tb.i === i) return false;
    const [across, along] = worldToPose(tb.P, q);
    return across >= tb.lo - 1 && across <= tb.hi + 1 && Math.abs(along) <= ((o.sleeperGapStuds ?? 2) + (o.sleeperWidthStuds ?? 2)) * STUD / 2 + 1;
  });
  /** (a point o across a tie at P, its middle or either edge, on another route's tie or sleeper) */
  const onOtherTie = (i: number, P: Pose, o2: number) => {
    return [-c.sleeperW / 2, 0, c.sleeperW / 2].some((dy) => {
      const q = poseToWorld(P, [o2, dy]);
      return tiesBuilt.some((tb) => {
        if (tb.i === i) return false;
        const [across, along] = worldToPose(tb.P, q);
        return across > tb.lo - 0.5 && across < tb.hi + 0.5 && Math.abs(along) < c.sleeperW / 2 + 0.5;
      });
    });
  };
  // (a point o across the tie inside an end connector's box: the end's width across, its length in from the end and
  // the tie's half-width more)
  const inEndBox = (P: Pose, o2: number) => {
    const q = poseToWorld(P, [o2, 0]);
    return tieEnds.some(({ e, len }) => {
      const [across, along] = worldToPose(e, q);
      return Math.abs(across) < len / 2 + 2 && Math.abs(along) < c.sleeperW / 2 + BED_END + 2;
    });
  };
  /** (route i's tie at P, its reach cut back short of any end connector or other route's tie out to the side; undefined: one is under its own track) */
  const tieClear = (i: number, P: Pose, lo: number, hi: number): [number, number] | undefined => {
    const half = lenOf[i] / 2, blocked = (o2: number) => inEndBox(P, o2) || onOtherTie(i, P, o2);
    let lo2 = lo, hi2 = hi;
    for (let o2 = -half; o2 <= half + 1e-9; o2 += 4) if (blocked(o2)) return undefined;
    for (let o2 = -half; o2 >= lo - 1e-9; o2 -= 4) if (blocked(o2)) { lo2 = o2 + 4; break; }
    for (let o2 = half; o2 <= hi + 1e-9; o2 += 4) if (blocked(o2)) { hi2 = o2 - 4; break; }
    // (whole studs across, from the track's own sleeper's ends)
    lo2 = -half - Math.floor((-half - lo2) / STUD + 1e-9) * STUD; hi2 = half + Math.floor((hi2 - half) / STUD + 1e-9) * STUD;
    return [lo2, hi2];
  };
  /**
   * (Does route k, the nearest of it to a tie at P at s, end before it gets to the tie's line, and clear of it: its end
   * further off than an end connector's room, which stops a tie by itself (inEndBox)? Not at an end inside the piece, where
   * the track goes on as another route)
   */
  const endsShort = (P: Pose, r2: Route, k: number, s2: number): boolean => {
    const at = routePose(r2, s2), y = worldToPose(P, [at[0], at[1]])[1], ahead = y > 0 !== Math.cos(((at[2] - P[2]) * Math.PI) / 180) > 0;
    if (x.innerEnds?.has(`${k}:${ahead ? 'end' : 'start'}`)) return false;
    const e = routePose(r2, ahead ? routeLength(r2) : 0), ye = worldToPose(P, [e[0], e[1]])[1];
    return ye * y > 0 && Math.abs(ye) >= c.sleeperW / 2 + BED_END + 2;
  };
  /** (a long tie on route i at v: its reach across, from the left of every track it runs under to the right) */
  const longTie = (i: number, v: number, beside: [number, number][] = []): [number, number] => {
    const rt = routes[i], P = routePose(rt, v), q = [P[0], P[1]] as Vec2, half = lenOf[i] / 2;
    let lo = -half, hi = half;
    for (const [k, r2] of routes.entries()) {
      if (k === i) continue;
      const sk = routeSOf(r2, q), Lk = routeLength(r2);
      if (sk <= 0.01 || sk >= Lk - 0.01) continue;
      const lat = routeLat(r2, q), dh = headingDiff(P[2], routePose(r2, sk)[2]);
      if (Math.abs(lat) > 2 * lenOf[i] || dh > 35) continue;
      // (not one drawn the other way: its left and right are the other way round, and the tie was made longer on the wrong
      // side, away from it, into the next part's sleepers: 435 to 727 mm3 on the T-junction of R104 and R120. That track
      // has its own sleepers, as it had. Reaching under it too, as under one drawn this way, would make bigger parts)
      if (!scadParity() && Math.cos(((P[2] - routePose(r2, sk)[2]) * Math.PI) / 180) < 0) continue;
      // (nor one that ends before the tie's line gets to it: what's there is the next part's track, on its own sleepers. Its
      // nearest point is still well inside it where it runs at a slant to the tie's own, and the tie went on under where it
      // would have been: 1565 mm3 in the next part, on the T-junction of R40 and R56 cut for a 150 mm bed)
      if (!scadParity() && endsShort(P, r2, k, sk)) continue;
      const off = -lat / Math.cos((dh * Math.PI) / 180);
      lo = Math.min(lo, off - lenOf[k] / 2); hi = Math.max(hi, off + lenOf[k] / 2);
      beside.push([off - lenOf[k] / 2, off + lenOf[k] / 2]);
    }
    return [Math.max(lo, -2 * lenOf[i]), Math.min(hi, 2 * lenOf[i])];
  };
  /**
   * (a long tie's span as cleared (tieClear), on route i: across a gap wider than TIE_GAP to the next track beside, only
   * if it gets there, a stud or more under that track's sleeper; else it stops where the last track it got to does, in
   * whole studs from its own sleeper's ends: cut short of the next track by an end connector or another route's tie, it
   * would hang over the gap. Ties that run across a wide gap to the next track are kept: a crossover's (the kits' modules
   * are cut along the line between the tracks, through them). One that ends part way under that track: underServed)
   */
  const tieLanded = (i: number, span: [number, number], beside: [number, number][]): [number, number] => {
    const half = lenOf[i] / 2;
    const reach = (end: number, dir: 1 | -1) => {
      // (the tracks out on that side, nearest first, as distances out from the sleeper's middle)
      const out = beside.map(([a, b]): [number, number] => (dir > 0 ? [a, b] : [-b, -a])).filter(([, b]) => b > half + 1e-6).sort((x, y) => x[0] - y[0]);
      let got = half, reached = false;
      for (const [a, b] of out) {
        // (and across a gap from its own sleeper's end, no track under it yet on that side, only if it gets a stud past
        // that track's middle: one cut off at its reach (longTie, two sleepers' length) ended under a track 16 studs over
        // at its middle, as at a double slip's end where the diagonal it's tied to is on its other side (bridged, it
        // joined the two tracks' slips in one part too big for the bed). A dual-gauge switch's branch beside it is reached)
        if (a > got + TIE_GAP && (end < a + STUD - 1e-6 || (!reached && end < (a + b) / 2 + STUD - 1e-6))) return Math.min(end, half + Math.floor((got - half) / STUD + 1e-9) * STUD);
        if (end < a) break;
        got = Math.max(got, b); reached = true;
      }
      return end;
    };
    return [-reach(-span[0], -1), reach(span[1], 1)];
  };
  const tieStuds: Vec2[] = [];
  /** (expert) A sleeper built as a tie on route i: at P, from lo to hi across it, with its rows of studs unless bare; v: where along the route. */
  const handTie = (i: number, v: number, P: Pose, lo: number, hi: number, bare = false) => {
    const w = cOf[i].sleeperW, nW = o.sleeperWidthStuds ?? 2;
    tiesBuilt.push({ i, P, lo, hi });
    sleeperAt.push({ i, v, lo, hi, P });
    parts.push(atPose(T(s.cube([hi - lo, w, PLATE_H]), [lo, -w / 2, 0]), P));
    if (!bare) for (let r = 0; r < nW; r++) for (let lt = lo + STUD / 2; lt <= hi - STUD / 2 + 1e-9; lt += STUD) tieStuds.push(poseToWorld(P, [lt, (r - (nW - 1) / 2) * STUD]));
  };
  /** (expert) A sleeper at P from lo to hi across it, square to the stud grid: turned to the grid's nearest way, its ends and sides put on the grid's lines. */
  const squared = (P: Pose, lo: number, w: number): Pose => {
    const gp = x.gridPose ?? routePose(routes[0], 0), hd = gp[2] + Math.round((P[2] - gp[2]) / 90) * 90, Ps: Pose = [P[0], P[1], hd];
    const [gx, gy] = worldToPose(Ps, [gp[0], gp[1]]), near = (v: number) => v - Math.round(v / STUD) * STUD;
    return [...poseToWorld(Ps, [near(gx - lo), near(gy + w / 2)]), hd] as Pose;
  };
  // (expert) Each route's sleepers with its hand edits made (handsleepers.ts); and the sleepers shared with the tracks
  // beside (Route.hand.shared): each of the route's own there carried across them as one tie, built first, and those
  // tracks left without their own as far as the ties reach
  const autoSpots = (i: number) => ownSleeperSpots(routes[i], x.innerEnds?.has(`${i}:start`) ?? false, x.innerEnds?.has(`${i}:end`) ?? false, o.sleeperGapStuds ?? 2, o.sleeperWidthStuds);
  const spacing = ((o.sleeperGapStuds ?? 2) + (o.sleeperWidthStuds ?? 2)) * STUD;
  const laidOf = routes.map((rt, i) => { const hs = sleepered ? localSleepers(rt) : []; return hs.length ? laySleepers(autoSpots(i), hs, spacing / 2).laid : undefined; });
  /**
   * (Ties past the frog: Square to each route) Route i's own tie at v (P), square to it, where the tracks beside it there
   * have parted from it past a frog (their rails no longer between its own): its reach across, lo to hi, cut back on a
   * side in whole studs from its own sleeper's end until it's on its own side of the line midway to the track on that
   * side (so two routes' ties never overlap, nor run under the other's rails, and every stud on one is whole).
   * undefined: not there (before the frog; so near it that the tie would end short of its own rail; beside a track
   * running along it, not parting from it; where another tie or an end connector lies): the long ties as ever.
   */
  const ownTie = (i: number, P: Pose): [number, number] | undefined => {
    const rt = routes[i], q = [P[0], P[1]] as Vec2, half = lenOf[i] / 2, w = cOf[i].sleeperW, cover = gOf[i] + 3.9;
    if (hasRoll(rt)) return undefined;
    let lo = -half, hi = half, any = false;
    for (const [k, r2] of routes.entries()) {
      if (k === i || (x.groups && x.groups[i] !== x.groups[k])) continue;
      const sk = routeSOf(r2, q), Lk = routeLength(r2);
      if (sk <= 0.01 || sk >= Lk - 0.01) continue;
      const p2 = routePose(r2, sk), lat = routeLat(r2, q), dh = headingDiff(P[2], p2[2]);
      if (Math.abs(lat) > 2 * lenOf[i] || dh > 35) continue;
      if (dh < 2 || Math.abs(lat) < gOf[i] + gOf[k] + 1) return undefined;
      const sd = worldToPose(P, [p2[0], p2[1]])[0] > 0 ? 1 : -1;
      const mine = (r: number) => [-w / 2, w / 2].every((dv) => Math.abs(routeLat(r2, poseToWorld(P, [sd * r, dv]))) >= r + 0.5);
      let r = half;
      while (r >= cover && !mine(r)) r -= STUD;
      if (r < cover) return undefined;
      if (sd > 0) hi = Math.min(hi, r); else lo = Math.max(lo, -r);
      any = true;
    }
    if (!any) return undefined;
    const span = tieClear(i, P, lo, hi);
    return span && span[0] <= -cover && span[1] >= cover ? span : undefined;
  };
  const sharedV = routes.map(() => new Set<number>()), noOwn: [number, number][][] = routes.map(() => []);
  if (sleepered) routes.forEach((rt, i) => {
    const h = rt.hand;
    if (!h?.shared?.length) return;
    const spots = laidOf[i]?.filter((q) => !shapedSleeper(q.e)) ?? autoSpots(i).map((v) => ({ v, e: undefined })), half = lenOf[i] / 2;
    for (const sh of h.shared) {
      const a = Math.min(handS(h, sh.a), handS(h, sh.b)), b = Math.max(handS(h, sh.a), handS(h, sh.b));
      const mates = routes.map((_, k) => k).filter((k) => k !== i && sh.with.includes(routes[k].id.replace(/[~:]\d+$/, '')));
      for (const { v, e } of spots) {
        if (v < a - 1e-6 || v > b + 1e-6 || inZone(i, v) || sharedV[i].has(v)) continue;
        const P = routePose(rt, v), under: [number, number][] = [];
        let lo = -half, hi = half;
        for (const k of mates) {
          const r2 = routes[k], sk = routeSOf(r2, [P[0], P[1]]), Lk = routeLength(r2);
          if (sk <= 0.01 || sk >= Lk - 0.01) continue;
          const p2 = routePose(r2, sk), dh = headingDiff(P[2], p2[2]);
          if (dh > 35) continue;
          const off = worldToPose(P, [p2[0], p2[1]])[0] / Math.cos((dh * Math.PI) / 180);
          lo = Math.min(lo, off - lenOf[k] / 2); hi = Math.max(hi, off + lenOf[k] / 2);
          under.push([k, sk]);
        }
        if (!under.length) continue;
        // (whole studs out from the track's own sleeper's ends, as far as the furthest track's)
        lo = -half - Math.ceil((-half - lo) / STUD - 1e-6) * STUD; hi = half + Math.ceil((hi - half) / STUD - 1e-6) * STUD;
        const span = tieClear(i, P, lo, hi);
        if (!span) continue;
        handTie(i, v, P, span[0], span[1], !!e?.bare);
        sharedV[i].add(v);
        for (const [k, sk] of under) { const last = noOwn[k].find((r) => sk >= r[0] - spacing && sk <= r[1] + spacing); if (last) { last[0] = Math.min(last[0], sk - spacing / 2); last[1] = Math.max(last[1], sk + spacing / 2); } else noOwn[k].push([sk - spacing / 2, sk + spacing / 2]); }
      }
    }
  });
  /** (expert: check rails added by hand, anywhere along a track: every stud kept clear of them, as beside a hosted one's) */
  const handCheck = routes.some((rt) => !!rt.hand?.checks?.length);
  /** (a stud at q within a flare and a stud's half width of any check rail, along it and past its ends by a stud: hand check rails run anywhere, on curves too) */
  const byCheckWide = (q: Vec2) => sol.checkRails.some((cr) => {
    const rt = routes[cr.route], lat = routeLat(rt, q), mid = cr.offset + cr.width / 2, sq2 = routeSOf(rt, q);
    return Math.abs(lat - mid) < c.postD / 2 + cr.width / 2 + (o.checkRailFlare ?? 1.5) + 0.9 && sq2 >= cr.s0 - c.postD && sq2 <= cr.s1 + c.postD;
  });
  /** (a stud at q too near a check rail: beside it, or beside one of its flared ends) */
  const byCheckRail = (q: Vec2) => checkRails.some((cr) => {
    const rt = routes[cr.route], lat = routeLat(rt, q), mid = cr.offset + cr.width / 2, near = c.postD / 2 + cr.width / 2 + 0.6;
    // (and of its flared ends, which lean away from the rail it guards by the flare: a stud beside one was sliced by it)
    const flared = o.checkRailFlare ?? 1.5, away = -cr.side * (lat - mid);
    if (Math.abs(lat - mid) > near && !(away > 0 && away <= near + flared)) return false;
    const sq2 = routeSOf(rt, q);
    if (Math.abs(lat - mid) > near) return (sq2 >= cr.s0 - 3 && sq2 <= cr.s0 + 4 + 3) || (sq2 >= cr.s1 - 4 - 3 && sq2 <= cr.s1 + 3);
    return sq2 >= cr.s0 - 3 && sq2 <= cr.s1 + 3;
  });
  // (each route's guard rails and third rail, if it has them: extrarails.ts)
  // (mixed gauges: a narrower route's end in a wider one's (route.ts hostedEnds): no connector of its own there; the
  // wider one's has a rail end for each of its rails that isn't the wider one's own, in that connector's frame)
  const isHosted = (i: number, end: 'start' | 'end') => hosted.some((h) => h.route === i && h.end === end);
  /**
   * An inner end that lies in another route's end connector: a branch that leaves at the piece's very end (the points'
   * toe at the connector), its start the main route's start. The route whose connector it is, or -1. Its rails, bed and
   * ballast are cut back there as that route's are: left running to the end (an inner end's are, where the track runs
   * on) they filled the room the next piece's rail-end tongue, peg and clip go in, and the two wouldn't join (a switch
   * whose points are at its first part's end, 2026-11-30).
   */
  const sharedEnd = (i: number, end: 'start' | 'end'): number => {
    if (scadParity() || !x.innerEnds?.has(`${i}:${end}`)) return -1;
    const at = (k: number) => (end === 'start' ? routePose(routes[k], 0) : routePose(routes[k], routeLength(routes[k]))), q = at(i);
    return routes.findIndex((_, k) => {
      if (k === i || x.innerEnds?.has(`${k}:${end}`) || bufEnd(k, end) || isHosted(k, end) || Math.abs(gOf[k] - gOf[i]) > 1e-6 || Math.abs(lenOf[k] - lenOf[i]) > 1e-6) return false;
      const e = at(k);
      return Math.hypot(e[0] - q[0], e[1] - q[1]) < 0.01 && Math.abs(((((e[2] - q[2]) % 360) + 540) % 360) - 180) < 0.01;
    });
  };
  const hostXfs = (i: number, end: 'start' | 'end', have: number[] = []) => {
    const out = [...have];
    for (const h of hosted) if (h.host === i && h.hostEnd === end) for (const sd of [-1, 1]) {
      const xr = h.lat + sd * gOf[h.route], xf = end === 'start' ? xr : -xr;
      if (Math.abs(Math.abs(xr) - gOf[i]) > 0.1 && out.every((v) => Math.abs(v - xf) > 0.1)) out.push(xf);
    }
    return out;
  };
  // (with sleepers: each route's rails' solid's place in parts, and its check rails as cut, for the stubs taken out after)
  const railsAt: number[] = [], checksCut: Man[] = [];
  const chains = new Map<number, { at: number; raw: Man[]; cuts: Man[] }>();
  const extras = routes.map((_, i) => extraRails(s, tOf[i], routes, i, !!x.innerEnds?.has(`${i}:start`), !!x.innerEnds?.has(`${i}:end`), { w: o.flangeway, depth: o.flangewayDepth }));
  // (a third rail through a crossing: its own flangeway (the narrow gauge's wheels') cut through the other routes' rails
  // and third rails, as each route's flangeways are; and theirs through it)
  const dualBands = (i: number) => extras.flatMap((ex, j) => (j !== i && ex?.dualBand && meet(boxes[i], boxes[j]) && !fused(i, j) ? [ex.dualBand] : []));
  // Studs never overlap or touch (studs.ts): each one takes its place, and none stands closer than STUD_APART to one
  // already there. First the end connectors' rows, whole where they can be (two ends side by side at an angle: the
  // later one's studs that would stand in the first one's left out); then the sleepers' and ties'; then the bed's.
  // (a piece too short for a row at each end (the two closer than a stud's pitch, run into each other): one whole row, in
  // its middle, where both ends' rows have a stud; the ends without theirs. oneRows: its pose and its studs across it)
  const taken = new StudPlaces(), apart = studGap(o.studD, o.studsFullPitch);
  // (an end's stud against another end's: only where they'd run into each other. Two ends side by side, their rows
  // in line, have studs a hair apart, each on its own part once the piece is cut between them)
  const claim = (q: [number, number], d = apart) => { if (taken.near(q, d)) return false; taken.add(q); return true; };
  // (expert, stage 7: a stud whose middle is in an area kept free of studs by hand isn't made at all: whole, never cut)
  const handOff = o.studsOff?.length ? (q: readonly number[]) => o.studsOff!.some((r) => q[0] > r[0] && q[0] < r[2] && q[1] > r[1] && q[1] < r[3]) : () => false;
  const oneRows = new Map<number, { P: Pose; xs: number[] }>(), rowStuds: [number, number][] = [];
  /** (an end's stud at q clear of the other routes' rails, as the bed's studs are: a branch's end beside the straight, in a
   * short coupon, had a stud standing against the straight's rail) */
  const clearOfRails = (i: number, q: [number, number]) => routes.every((r2, k) => {
    if (k === i) return true;
    // (nor on its rails' lines past an end of it at the piece's edge, a stud deep: the next piece's rails lie there, and
    // this route's own rail ends' tongues. A branch's end row beside the straight's end, where the two tracks have
    // yet to part (a kit's base module on its own), had a stud standing through the straight's rail's tongue)
    const Lk = routeLength(r2);
    for (const [end, e, dir] of [['start', routePose(r2, 0), -1], ['end', routePose(r2, Lk), 1]] as const) {
      if (x.innerEnds?.has(`${k}:${end}`) || bufEnd(k, end) || isHosted(k, end)) continue;
      const l = worldToPose(e, q), past = l[1] * dir;
      if (past > 0 && past < STUD + c.postD / 2 && Math.abs(Math.abs(l[0]) - gOf[k]) < c.postD / 2 + HEAD_HW + 0.6) return false;
    }
    const sk = routeSOf(r2, q);
    if (sk < 0 || sk > Lk) return true;
    return Math.abs(Math.abs(routeLat(r2, q)) - gOf[k]) >= c.postD / 2 + HEAD_HW + 0.6;
  });
  const connPlan = routes.map((rt, i) => {
    const L = routeLength(rt), tt = tOf[i], ex: ExtraBuilt | undefined = extras[i], e0 = routePose(rt, 0), e1 = routePose(rt, L);
    const noConn0 = !!x.innerEnds?.has(`${i}:start`) || bufEnd(i, 'start') || isHosted(i, 'start'), noConn1 = !!x.innerEnds?.has(`${i}:end`) || bufEnd(i, 'end') || isHosted(i, 'end');
    const xfs0 = hostXfs(i, 'start', ex?.xfs[0]), xfs1 = hostXfs(i, 'end', ex?.xfs[1]);
    const oneRow = !noConn0 && !noConn1 && L - STUD < STUD - ROW_CLEAR;
    const all0 = tt.endpointPosts(xfs0, ex?.guardX), all1 = tt.endpointPosts(xfs1, ex?.guardX);
    if (oneRow) {
      const Pm = routePose(rt, L / 2), xs = all0.filter((px) => all1.some((q) => Math.abs(q + px) < 1e-6)).filter((px) => !handOff(poseToWorld(Pm, [px, 0])) && claim(poseToWorld(Pm, [px, 0]) as [number, number], tt.c.postD));
      oneRows.set(i, { P: Pm, xs });
      rowStuds.push(...xs.map((px) => poseToWorld(Pm, [px, 0]) as [number, number]));
    }
    const posts0 = oneRow || noConn0 ? [] : all0.filter((px) => { const q = poseToWorld(e0, [px, 4]) as [number, number]; return clearOfRails(i, q) && !x.lipMeets?.(q) && !handOff(q) && claim(q, tt.c.postD); });
    const posts1 = oneRow || noConn1 ? [] : all1.filter((px) => { const q = poseToWorld(e1, [-px, -4]) as [number, number]; return clearOfRails(i, q) && !x.lipMeets?.(q) && !handOff(q) && claim(q, tt.c.postD); });
    return { xfs0, xfs1, noConn0, noConn1, oneRow, posts0, posts1 };
  });
  // (a route's end connectors, each in its end's frame; on ballast no peg and clip, as the switches')
  const connOf = (i: number) => {
    const t = tOf[i], ex: ExtraBuilt | undefined = extras[i], peg = !onBallast || !!o.pegOnBallast || alone, { xfs0, xfs1, posts0, posts1 } = connPlan[i];
    // (each end's own where it's set by hand; not for the ballast alone, whose seat is the track's with its peg and clip)
    const sq0 = squareSet(i, 'start'), sq1 = squareSet(i, 'end');
    const peg0 = alone ? peg : sq0 ? false : pegSet(i, 'start') ?? peg, peg1 = alone ? peg : sq1 ? false : pegSet(i, 'end') ?? peg;
    // (square rail ends: the connector's base alone, and solid under each rail's end where the tongues were, the rail
    // standing on it to the end: nothing over air)
    const end = (pg: boolean, sq: boolean, xfs: number[], posts: number[]) => (sq ? t.squareEndpoint(xfs, ex?.guardX, posts) : t.fullEndpoint(pg, xfs, ex?.guardX, posts));
    let conn0 = T(end(peg0, sq0, xfs0, posts0), [0, 4, 0]), conn1 = T(R(end(peg1, sq1, xfs1, posts1), [0, 0, 180]), [0, -4, 0]);
    // (a piece so short that each end's connector reaches into the room the other keeps for the next piece's rail ends,
    // peg and clip: that room taken out of it, and the bed made solid under each rail between the two rooms, which is
    // all that joins the bed outside the rails to the rest. A 1.33-stud straight's connectors stood 1.3 mm in the way of
    // the next pieces' tongues: they didn't close up. Not one too short for anything between the rooms, 1.2 studs)
    const L = routeLength(routes[i]), g = gOf[i], { noConn0, noConn1 } = connPlan[i];
    if (!scadParity() && !noConn0 && !noConn1 && !sq0 && !sq1 && !hasRoll(routes[i]) && L < BED_END + JOINT_ROOM && L - 2 * JOINT_IN > 1) {
      const p0 = routePose(routes[i], 0), p1 = routePose(routes[i], L), rel = (a: P3, b: P3): P3 => [...worldToPose(a, [b[0], b[1]]), b[2] - a[2]];
      const room0 = T(t.endpointRoom(xfs0), [0, 4, 0]), room1 = T(R(t.endpointRoom(xfs1), [0, 0, 180]), [0, -4, 0]);
      const under = [-g, g].map((x2) => T(s.cube([8.6, L - 2 * JOINT_IN, PLATE_H + 0.3]), [x2 - 4.3, JOINT_IN, 0]));
      conn0 = s.union([s.difference(conn0, [atPose(room1, rel(p0, p1))]), ...under]);
      conn1 = s.difference(conn1, [atPose(room0, rel(p1, p0))]);
    } else if (!scadParity() && !noConn0 && !noConn1 && !sq0 && !sq1 && !hasRoll(routes[i]) && L >= STUD - 1e-6 && L < BED_END + JOINT_ROOM) {
      // (shorter still, 1 stud: the two rooms meet, with nothing between them, and the bed outside each rail came out a
      // part of its own, half the rail on it. Joined under the next pieces' rail ends instead: a rail's end is one of two
      // kinds, its foot from 2.4 up or from 3.5 up (track.ts railEndpointRight, railEndpointLeft), so the bed goes on
      // under each to just short of it, solid but for the studs' room underneath. The next piece slides on over it)
      const p0 = routePose(routes[i], 0), p1 = routePose(routes[i], L), rel = (a: P3, b: P3): P3 => [...worldToPose(a, [b[0], b[1]]), b[2] - a[2]];
      const room0 = T(t.endpointRoom(xfs0), [0, 4, 0]), room1 = T(R(t.endpointRoom(xfs1), [0, 0, 180]), [0, -4, 0]);
      // (each end's half in its own frame: the next piece's low foot lies left of the middle there, its high one right)
      const under = s.union([T(s.cube([8.6, L / 2 + 0.3, UNDER_LOW]), [-g - 4.3, 0, 0]), T(s.cube([8.6, L / 2, PLATE_H]), [g - 4.3, 0, 0])]);
      const c0 = conn0, c1 = conn1;
      conn0 = s.union([s.difference(c0, [atPose(room1, rel(p0, p1))]), under]);
      conn1 = s.union([s.difference(c1, [atPose(room0, rel(p1, p0))]), R(under, [0, 0, 180])]);
    }
    return { peg, peg0, peg1, sq0, sq1, conn0, conn1 };
  };
  // (fans: routes whose inner ends meet at one spot (a yard's ladder end and the routes out of it, a wide switched
  // section's three ends))
  const fanOf: (number | undefined)[] = routes.map(() => undefined);
  if (!scadParity()) {
    const ends = routes.flatMap((rt, i) => (hasRoll(rt) ? [] : ([[0, 'start'], [routeLength(rt), 'end']] as const).filter(([, e]) => x.innerEnds?.has(`${i}:${e}`)).map(([at]) => ({ i, q: routePose(rt, at) }))));
    const up = routes.map((_, i) => i), root = (i: number): number => (up[i] === i ? i : (up[i] = root(up[i])));
    for (const a of ends) for (const b2 of ends) if (a.i < b2.i && Math.hypot(a.q[0] - b2.q[0], a.q[1] - b2.q[1]) < 0.01) up[root(b2.i)] = root(a.i);
    const size = new Map<number, number>();
    routes.forEach((_, i) => size.set(root(i), (size.get(root(i)) ?? 0) + 1));
    routes.forEach((rt, i) => { if (!hasRoll(rt) && (size.get(root(i)) ?? 0) > 1) fanOf[i] = root(i); });
  }
  // (a fan's beds joined into one solid first, before the rails or anything else goes on: as solids, one's end face lay
  // flush on the others' start faces, and the routes out of the fan start as the same bed twice, every face on another;
  // the kernel joined them one way or the other by the order they came in, and left a hole through the bed beside the
  // seam one way ('Yard R148, three tracks, right' track3: 97 mm2). Joined level (their outlines cut at half height,
  // joined in 2D, which is exact, and stood up again), no faces are left to choose between)
  const fanBeds = new Map<number, Man[]>();
  const pushBed = (i: number, m: Man) => { const g = onBallast ? undefined : fanOf[i]; if (g === undefined) parts.push(m); else fanBeds.set(g, [...(fanBeds.get(g) ?? []), m]); };
  // (not on ballast: there the bed is one with the ballast's top layer, its bottom on that layer's top, and joined level its
  // outline's edges no longer the layer's: the cells cut from it read back with pinched edges there ('aaron3-tongues' track8,
  // a monster switch's: hundreds of mm3 one way and not the other))
  // (a bed joined level only where it's a slab straight up and down, 0 to PLATE_H: its outline at half height stood up
  // has its volume. Else (rooted into a connector's back, a bed shaped some other way) joined as solids, as before)
  const joinBeds = (beds: Man[]): Man => {
    const flats = beds.map((m) => { const bb = m.boundingBox(); if (Math.abs(bb.min[2]) > 1e-4 || Math.abs(bb.max[2] - PLATE_H) > 1e-4) return undefined; const cs = m.slice(PLATE_H / 2); return Math.abs(cs.area() * PLATE_H - m.volume()) < 0.01 ? cs : undefined; });
    return flats.every((cs) => !!cs) ? s.extrude(s.w.CrossSection.union(flats as CS[]), PLATE_H) : s.union(beds);
  };
  routes.forEach((rt, i) => {
    const L = routeLength(rt), ex: ExtraBuilt | undefined = extras[i];
    // (this route's own track: the piece's, or its own gauge's)
    const t = tOf[i], c = t.c, g = c.railOffset;
    // Rails and this route's check rails, grooved by the other routes' flangeways.
    const p0 = routePose(rt, 0), p1 = routePose(rt, L);
    // Ends cut square to each end, as curves.scad does (so a curve's rails end
    // where the next piece's rail ends begin): boxes from the end in, in each
    // end's frame.
    const bufS = bufEnd(i, 'start'), bufE = bufEnd(i, 'end');
    const inStart = x.innerEnds?.has(`${i}:start`) || bufS, inEnd = x.innerEnds?.has(`${i}:end`) || bufE;
    // (an end in another route's connector: cut back as that route's is, sharedEnd)
    const sh0 = sharedEnd(i, 'start'), sh1 = sharedEnd(i, 'end');
    const endBoxes = (depth: number, bufDepth?: number) => {
      const w = c.sleeperLen + 2 * STUD;
      const box = (d: number, y: number) => T(s.cube([w, d + 1, 30]), [-w / 2, y, -5]);
      return [(!inStart || sh0 >= 0) && atPose(box(depth, -1), p0), (!inEnd || sh1 >= 0) && atPose(box(depth, -depth), p1),
        bufS && bufDepth !== undefined && atPose(box(bufDepth, -1), p0), bufE && bufDepth !== undefined && atPose(box(bufDepth, -bufDepth), p1)];
    };
    // (each rail run on RAIL_ROOT into its end connector's tongue, inside the tongue only, so nothing is added: cut
    // flush with the tongue's root, on a piece ending part way round a curve (a curve built in two lengths, its joint
    // at 59.3 degrees) the rail's end and the tongue's root only nearly met: a crack no wider than the kernel's
    // rounding, which the part's mesh read back in closed up wrongly, a wedge of rail where the next part's tongue
    // lies (11 mm3 in both parts). As a cut's tongue runs on into its rail (track.ts cutTongueEnd))
    // (and into the small block beside the left tongue (track.ts fullEndpoint's cube([1, 4, 3.6])): the rail's cut end
    // lay flush on its back too, and the part came out one way or another by the order its solids were joined in)
    const rooted = (box: Man, start: boolean) => {
      const tg = s.union([T(t.railEndpointLeft(), [-(g + 4), -8, 0]), T(t.railEndpointRight(), [g - 4, -8, 0]), T(s.cube([1, 4, 3.6]), [-(g + 3.8), -4, 0])]), w = c.sleeperLen + 2 * STUD;
      const root = s.intersection(start ? T(tg, [0, 4, 0]) : T(R(tg, [0, 0, 180]), [0, -4, 0]), T(s.cube([w, RAIL_ROOT, 30]), [-w / 2, start ? END - RAIL_ROOT : -END, -5]));
      return s.difference(box, [root]);
    };
    // (and the bed run on RAIL_ROOT into each end connector, inside the connector only, as the rails into their tongues: its
    // end face flush with the connector's back, at an angle to everything else of the piece (a branch's end beside the
    // straight's), was joined with a sheet of no thickness and a hollow corner between the two, edges shared by four
    // triangles in the part's file). Not on ballast: the bed is one with the ballast there, and rooted at a peg it
    // lost 12 mm3 of it.)
    const bedEnds = (): (Man | false | undefined)[] => {
      if (scadParity() || hasRoll(rt) || onBallast) return endBoxes(BED_END);
      // (its own copies of the connectors, made here: the ones built onto the piece are made after the bed, as ever)
      const { conn0, conn1 } = connOf(i);
      const w = c.sleeperLen + 2 * STUD, box = (d: number, y: number) => T(s.cube([w, d + 1, 30]), [-w / 2, y, -5]);
      const { noConn0, noConn1 } = connPlan[i];
      const inConn = (conn: Man, y: number) => s.intersection(conn, T(s.cube([w, RAIL_ROOT, PLATE_H]), [-w / 2, y, 0]));
      // (an end in another route's connector: cut back plain: that route's own bed is the one run on into the connector)
      return [(!inStart || sh0 >= 0) && atPose(noConn0 ? box(BED_END, -1) : s.difference(box(BED_END, -1), [inConn(conn0, BED_END - RAIL_ROOT)]), p0),
        (!inEnd || sh1 >= 0) && atPose(noConn1 ? box(BED_END, -BED_END) : s.difference(box(BED_END, -BED_END), [inConn(conn1, -BED_END)]), p1)];
    };
    const railEnds = (): (Man | false | undefined)[] => {
      if (scadParity() || hasRoll(rt)) return endBoxes(END, BUFFER_RAIL_END);
      const w = c.sleeperLen + 2 * STUD, box = (d: number, y: number) => T(s.cube([w, d + 1, 30]), [-w / 2, y, -5]);
      const { noConn0, noConn1 } = connPlan[i], sq0 = !noConn0 && squareSet(i, 'start'), sq1 = !noConn1 && squareSet(i, 'end');
      // (square rail ends: the rails run on to the end, cut square there by the piece's end: flush with the next piece's)
      // (in another route's connector: its tongues, or its square ends)
      const shSq0 = sh0 >= 0 && squareSet(sh0, 'start'), shSq1 = sh1 >= 0 && squareSet(sh1, 'end');
      return [(!inStart || sh0 >= 0) && !sq0 && !shSq0 && atPose(noConn0 && sh0 < 0 ? box(END, -1) : rooted(box(END, -1), true), p0), (!inEnd || sh1 >= 0) && !sq1 && !shSq1 && atPose(noConn1 && sh1 < 0 ? box(END, -END) : rooted(box(END, -END), false), p1),
        bufS && atPose(box(BUFFER_RAIL_END, -1), p0), bufE && atPose(box(BUFFER_RAIL_END, -BUFFER_RAIL_END), p1)];
    };
    const rails = s.difference(s.union([-g, g].map((x) =>
      sweepOn(s.polygon(RAIL_PROFILE.map(([px, py]) => [px + x, py + PLATE_H] as Vec2)), i, 0, Infinity, trackBank(c.sleeperLen), true))), railEnds());
    // (each end flared away from the rail it guards, so a flange coming in is led into the gap, as the switches' are)
    const fl = CHECK_FLARE, flare = o.checkRailFlare ?? 1.5;
    const checks = checkRails.filter((cr) => cr.route === i).flatMap((cr) => {
      const sec = (x: number) => rect(cr.offset + x, cr.offset + cr.width + x, PLATE_H - 0.01, RAIL_TOP), away = -cr.side * flare, bk = trackBank(c.sleeperLen);
      const flared = !!flare && cr.s1 - cr.s0 >= 3 * fl;
      // (one that runs on into the next piece of its track, fused to it (x.fuse): on FUSE_ON into the next one's, as it is
      // at its end, flared or not: the two flare alike there, and where the section is cut there its parts are as they were)
      const past = cr.s1 >= L - 1e-6 ? runOnPast(sec(flared ? away : 0), i, 0, bk, true) : undefined;
      if (!flared) return [sweepRoute(s, sec(0), rt, cr.s0, cr.s1, bk), ...(past ? [past] : [])];
      const slice = (a: number, x: number) => sweepRoute(s, sec(x), rt, a - 0.05, a + 0.05, bk);
      return [sweepRoute(s, sec(0), rt, cr.s0 + fl, cr.s1 - fl, bk),
        s.w.Manifold.hull([slice(cr.s0 + 0.05, away), slice(cr.s0 + fl, 0)]), s.w.Manifold.hull([slice(cr.s1 - fl, 0), slice(cr.s1 - 0.05, away)]), ...(past ? [past] : [])];
    });
    // (expert: a rail kept through another route's flangeway, by hand: that flangeway cut round it)
    const kept = x.keeps?.length ? nearCuts(i, x.keeps) : [], cutBy = kept.length ? othersBands(i).map((m) => s.difference(m, kept)) : othersBands(i);
    const railCutsI = [...cutBy, ...dualBands(i), ...nearCuts(i, x.railCuts?.get(i) ?? [])];
    // (pieces of one track fused (x.fuse): their rails as one, each other route's flangeways cut from them all at once.
    // Cut each on its own, the same flangeway's faces in the two met at the joint all but on each other: edges shared by
    // four triangles there)
    const ch = inChain(i) ? (chains.get(chainOf[i]) ?? (chains.set(chainOf[i], { at: -1, raw: [], cuts: [] }), chains.get(chainOf[i])!)) : undefined;
    if (ch) { ch.raw.push(s.union([rails, ...checks])); ch.cuts.push(...railCutsI); }
    const railsAll = ch && ch.raw.length > 1 ? s.difference(s.union(ch.raw), ch.cuts) : s.difference(s.union([rails, ...checks]), railCutsI);
    // (only where one of its check rails runs into another route's flangeway or rail, which can cut a bit off it: looked at
    // along its line first, no solid made (geom/kernel.ts bodyCount, why))
    const bitable = (cr: (typeof checkRails)[number]) => { const mid = cr.offset + cr.width / 2; for (let v = Math.max(0, cr.s0); v <= Math.min(L, cr.s1); v += 0.5) { const q = railPoint(rt, v, mid) as Vec2; if (routes.some((r2, j) => { if (j === i) return false; const sj = routeSOf(r2, q); if (sj < 0 || sj > routeLength(r2)) return false; const l = Math.abs(routeLat(r2, q)); return l >= gOf[j] - HEAD_HW - o.flangeway - cr.width - 1 && l <= gOf[j] + HEAD_HW + cr.width + 1; })) return true; } return false; };
    if (sleepered && checks.length) { railsAt[i] = parts.length; if (checkRails.some((cr) => cr.route === i && bitable(cr))) checksCut[i] = s.difference(s.union(checks), railCutsI); }
    if (ch && ch.at >= 0) { parts[ch.at] = hasRoll(rt) ? aboveZ(s, railsAll, 0) : railsAll; if (railsAt[i] !== undefined) railsAt[i] = ch.at; } else { if (ch) ch.at = parts.length;
    parts.push(hasRoll(rt) ? aboveZ(s, railsAll, 0) : railsAll); } // (banked: the rails' feet, run down through the bed, turned, kept above its bottom)
    const banked = hasRoll(rt), roll0 = banked ? routeRoll(rt, 0) : 0, roll1 = banked ? routeRoll(rt, L) : 0;
    const bedAlong = (a = 0, b = Infinity) => (banked ? bankedBed(s, rt, trackBank(c.sleeperLen), c.sleeperLen / 2, onBallast ? -1 : 0, a, b) : sweepOn(rect(-c.sleeperLen / 2, c.sleeperLen / 2, 0, PLATE_H), i, a, b));
    // Track bed under the route (with sleepers: only where it needs it, sleepers elsewhere).
    if (!sleepered) pushBed(i, s.difference(bedAlong(), bedEnds()));
    else {
      const bed = zones[i].map(([a, b]) => bedAlong(a, b));
      if (bed.length) pushBed(i, s.difference(s.union(bed), bedEnds()));
      // (as the whole route has them, unless this stretch of it has an end connector of its own partway along it: a
      // plain track built in lengths, each a piece of its own, LEGO's way; then each piece's own, from its connectors)
      const in0 = x.innerEnds?.has(`${i}:start`) ?? false, in1 = x.innerEnds?.has(`${i}:end`) ?? false;
      const laid = laidOf[i], bareAt = new Set<number>();
      const spotsAll = (laid ? laid.filter((q) => !shapedSleeper(q.e)).map((q) => { if (q.e?.bare) bareAt.add(q.v); return q.v; }) : ownSleeperSpots(rt, in0, in1, o.sleeperGapStuds ?? 2, o.sleeperWidthStuds))
        .filter((v) => !inZone(i, v) && !sharedV[i].has(v) && !noOwn[i].some(([a, b]) => v >= a && v <= b));
      // (expert: the ones with a shape of their own, longer on a side or square to the grid: each a tie, where the bed isn't solid)
      for (const q of laid ?? []) {
        if (!shapedSleeper(q.e) || inZone(i, q.v) || sharedV[i].has(q.v)) continue;
        const lo = -c.sleeperLen / 2 - (q.e!.left ?? 0), hi = c.sleeperLen / 2 + (q.e!.right ?? 0), P0 = routePose(rt, q.v);
        handTie(i, q.v, q.e!.square ? squared(P0, lo, c.sleeperW) : P0, lo, hi, !!q.e!.bare);
      }
      // (a piece too short for a sleeper of its own between its two end connectors, a printed 5.625-degree R40 curve, 31 mm:
      // nothing joined its two sides (an end connector's bar across is one with one side only), and it came out as two
      // halves, a rail each. Its bed laid between its connectors, as a piece on a solid bed has it)
      if (!laid && !bed.length && !connPlan[i].noConn0 && !connPlan[i].noConn1 && !ownSleeperSpots(rt, in0, in1, o.sleeperGapStuds ?? 2, o.sleeperWidthStuds).length) pushBed(i, s.difference(bedAlong(), bedEnds()));
      const atAll = spotsAll.filter((v) => !inTie(i, v));
      // (long ties: square to this route, out under the tracks beside it; clear of every end connector)
      const underServed: number[] = [];
      for (const v of spotsAll.filter((v2) => inTie(i, v2))) {
        const P = routePose(rt, v);
        const own = o.tiesPastFrog === 'route' ? ownTie(i, P) : undefined;
        if (own) { handTie(i, v, P, own[0], own[1], bareAt.has(v)); continue; }
        // (served by another route's tie; but one that stops part way under this track, a rail of it off the tie's
        // end (the R40 double crossover's straights' ties reach the other straight's middle), gets its own sleeper
        // there too: its far rail had nothing under it)
        if (served(i, [P[0], P[1]])) { if ([-gOf[i], gOf[i]].some((o2) => !onOtherTie(i, P, o2))) underServed.push(v); continue; }
        const beside: [number, number][] = [], span0 = tieClear(i, P, ...longTie(i, v, beside));
        if (!span0) continue;
        const span = tieLanded(i, span0, beside);
        tiesBuilt.push({ i, P, lo: span[0], hi: span[1] });
        sleeperAt.push({ i, v, lo: span[0], hi: span[1] });
        parts.push(atPose(T(s.cube([span[1] - span[0], c.sleeperW, PLATE_H]), [span[0], -c.sleeperW / 2, 0]), P));
        // (its studs: rows as a sleeper's, a stud apart across it)
        const nW = o.sleeperWidthStuds ?? 2;
        for (let r = 0; r < nW; r++) for (let lt = span[0] + STUD / 2; lt <= span[1] - STUD / 2 + 1e-9; lt += STUD) {
          const dy = (r - (nW - 1) / 2) * STUD;
          tieStuds.push(poseToWorld(P, [lt, dy]));
        }
      }
      // (its own sleepers, but none on another route's tie or sleeper)
      const half = c.sleeperLen / 2, at = [...atAll.filter((v) => { const P = routePose(rt, v); return !Array.from({ length: 17 }, (_, k) => -half + (k * half) / 8).some((o2) => onOtherTie(i, P, o2)); }), ...underServed];
      for (const v of at) { tiesBuilt.push({ i, P: routePose(rt, v), lo: -half, hi: half }); sleeperAt.push({ i, v, lo: -half, hi: half }); }
      // (where the gauges of dual-gauge track part (a narrower route out of this piece's wider one's end), a check rail
      // can run over a plain sleeper past the fan: its studs kept clear of it, as the bed's are. Elsewhere as it was)
      const exOk = ex ? (P: Pose) => ex.postOk(P) : undefined;
      const sleeperPostOk = (P: Pose) => ((hosted.length && checkRails.length) || handCheck ? (p: Vec2) => (exOk?.(P)(p) ?? true) && !byCheckRail(poseToWorld(P, p)) && !(handCheck && byCheckWide(poseToWorld(P, p))) : exOk?.(P));
      // (banked: each sleeper turned by the roll at it)
      // (and each stud clear of the ones there already: an end's row, a sleeper's before it)
      const clearOk = (P: Pose) => { const ok = sleeperPostOk(P); return (p: Vec2) => (ok?.(p) ?? true) && !handOff(poseToWorld(P, p)) && claim(poseToWorld(P, p) as [number, number]); };
      // (one under another route's tie's end (underServed): bare, the ties' studs about it; with its own, they stood
      // against the tie's beside them)
      if (at.length) parts.push(s.union(at.map((v) => { const P = routePose(rt, v), sl = t.sleeper(bareAt.has(v) || underServed.includes(v) ? () => false : clearOk(P)); return atPose(banked ? bankedSleeper(s, sl, trackBank(c.sleeperLen), routeRoll(rt, v), c.sleeperLen, c.sleeperW) : sl, P); })));
    }
    // End connectors and breakaway supports, at both ends.
    // (on ballast: no peg and clip, as the switches')
    // (at a banked end, a route left banked to its end: turned with the bed)
    // (solid underneath here: the underside's cut under them, below)
    const { xfs0, xfs1, noConn0, noConn1 } = connPlan[i];
    const { peg0, peg1, sq0, sq1, conn0, conn1 } = connOf(i);
    if (!noConn0) parts.push(atPose(roll0 ? bankedEnd(s, conn0, trackBank(c.sleeperLen), roll0, c.sleeperLen, true) : conn0, p0));
    if (!noConn1) parts.push(atPose(roll1 ? bankedEnd(s, conn1, trackBank(c.sleeperLen), roll1, c.sleeperLen, false) : conn1, p1));
    // (buffer stops, in their end's frame; the peg and clip above the bed on ballast held up by breakaway supports)
    if (bufS) parts.push(atPose(R(bufferStop(t, o.buffer ?? BUFFER_DEFAULTS, onBallast), [0, 0, 180]), p0));
    if (bufE) parts.push(atPose(bufferStop(t, o.buffer ?? BUFFER_DEFAULTS, onBallast), p1));
    if (onBallast && (peg0 || peg1) && o.supports) {
      const cs = couplerSupports(t, bottomZ - 0.02);
      if (cs && !noConn0 && peg0) parts.push(atPose(T(cs, [0, 4, 0]), p0));
      if (cs && !noConn1 && peg1) parts.push(atPose(T(R(cs, [0, 0, 180]), [0, -4, 0]), p1));
    }
    if (o.supports) {
      const zs = bottomZ - 0.02;
      // (no support under an extra rail's end (a guard rail's, between the running rails) over the C-clip: the clip holds
      // it up, and its support reached in under the clip and printed as one with the part, not broken away)
      const offClip = (xfs?: number[]) => xfs?.filter((xf) => !(c.hasCoupler && xf > 0 && Math.abs(xf - c.couplerX) < 6.8));
      // (and one by the peg (a dual gauge's third rail's) kept clear of it, as the footing is: its rib and foot ran into
      // the peg, so the end's supports, footing and all, printed as one with the part and lay 7 mm under the next one)
      const offPeg = (m: Man, dir: number, xfs: number[] | undefined, peg: boolean) => (c.hasCoupler && peg && xfs?.length ? s.difference(m, [T(s.cylinder(40, 2.5, 2.5, 32), [dir * c.couplerX, 0, zs - 1])]) : m);
      const sup0 = (z: number) => offPeg(t.startRailSupports(z, offClip(xfs0)), -1, xfs0, peg0), sup1 = (z: number) => offPeg(t.endRailSupports(z, offClip(xfs1)), 1, xfs1, peg1);
      // (no tongues at a square end: nothing to hold up there. A footing at an end set by hand without its peg and clip a
      // millimetre shorter (track.ts supportFooting); the app's own ends as ever)
      if (!noConn0 && !sq0) parts.push(atPose(roll0 ? s.union([bankedSupports(s, sup0, trackBank(c.sleeperLen), roll0, zs), t.supportFooting(zs, 0, -1, !peg0 && pegAt(i, 'start') !== undefined)]) : s.union([sup0(zs), t.supportFooting(zs, 0, -1, !peg0 && pegAt(i, 'start') !== undefined)]), p0));
      if (!noConn1 && !sq1) parts.push(atPose(roll1 ? s.union([bankedSupports(s, sup1, trackBank(c.sleeperLen), roll1, zs), t.supportFooting(zs, 0, +1, !peg1 && pegAt(i, 'end') !== undefined)]) : s.union([sup1(zs), t.supportFooting(zs, 0, +1, !peg1 && pegAt(i, 'end') !== undefined)]), p1));
    }
    // (its third rail through a crossing, or another's through its own: the flangeways cut through it)
    const exCuts = ex?.solid && (ex.dualBand || dualBands(i).length) ? [...othersBands(i), ...dualBands(i)] : [];
    const exSolid = ex?.solid && exCuts.length ? s.difference(ex.solid, exCuts) : ex?.solid;
    if (exSolid) parts.push(banked ? aboveZ(s, exSolid, 0) : exSolid); // (banked: turned with the track, kept above the bed's bottom)
  });
  for (const beds of fanBeds.values()) parts.push(joinBeds(beds));
  // (with sleepers: a check rail sits on bed. One that runs further than CHECK_UNHELD over no sleeper, tie or bed (in the
  // gap between two long ties, where another route's ties were left out) has a sleeper put under its middle: it was a loose
  // length of rail in the part)
  /**
   * A check rail held somewhere along it (by: the parts by it; held: is there a tie or bed at a point), but with a
   * stretch longer than CHECK_UNHELD over nothing: along that stretch the foot of the running rail beside it reaches on
   * under it, in the track's own gauge and clear of the studs' next row in. Only where the bed at an end of the stretch
   * is under both rails, and no cut's joint there parts them, so it joins nothing on that wasn't one already (an R40
   * switch's on a 150 mm bed are in two parts). The stretch is measured between its flares, which lean out off its line;
   * the foot goes on beside them, to the bed or the check rail's end.
   */
  const underFoot = (cr: Solution['checkRails'][number], by: () => Man[], held: (q: Vec2) => boolean) => {
    const i = cr.route, rt = routes[i], L = routeLength(rt), mid = cr.offset + cr.width / 2, sd = mid > 0 ? 1 : -1;
    const inner = sd * (sd > 0 ? cr.offset : cr.offset + cr.width);
    if (hasRoll(rt) || inner < gOf[i] - 5.5) return;
    const flare = o.checkRailFlare ?? 1.5, off = flare && cr.s1 - cr.s0 >= 12 ? 4 * Math.max(0, 1 - cr.width / 2 / flare) : 0;
    const a0 = Math.max(0, cr.s0) + off, b0 = Math.min(L, cr.s1) - off, n = Math.ceil((b0 - a0) / 0.5), at = (k: number) => Math.min(b0, a0 + k * 0.5);
    // (by the ties and beds as laid first, nothing asked of the kernel: every solid it works out early shifts how it
    // triangulates the piece. Those miss an end's connector or the points' bed, never the other way)
    let run0 = -1, long = 0;
    for (let k = 0; k <= n; k++) if (held(railPoint(rt, at(k), mid) as Vec2)) run0 = -1; else { if (run0 < 0) run0 = at(k); long = Math.max(long, at(k) - run0); }
    if (long < CHECK_UNHELD - 1) return;
    const rings = by().flatMap((m) => { const cs = m.slice(PLATE_H - 0.3), ps = cs.toPolygons() as [number, number][][]; cs.delete(); return [ps]; });
    const over = (q: Vec2) => rings.some((ps) => { let inside = false; for (const ring of ps) for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) { const [xa, ya] = ring[a], [xb, yb] = ring[b]; if ((ya > q[1]) !== (yb > q[1]) && q[0] < xa + ((q[1] - ya) * (xb - xa)) / (yb - ya)) inside = !inside; } return inside; });
    const bare = (v: number) => !over(railPoint(rt, v, mid) as Vec2);
    // (where it leaves its bed or comes onto it, between one with nothing under it and one with)
    const edge = (off1: number, on: number) => { for (let k = 0; k < 14; k++) { const m = (off1 + on) / 2; if (bare(m)) off1 = m; else on = m; } return off1; };
    let from: number | undefined;
    for (let k = 0; k <= n + 1; k++) {
      if (k <= n && bare(at(k))) { from ??= k ? edge(at(k), at(k - 1)) : at(0); continue; }
      const to = k > n ? b0 : from === undefined ? 0 : edge(at(k - 1), at(k));
      if (from !== undefined && to - from > CHECK_UNHELD + 0.0005) {
        while (from <= a0 && from > cr.s0 && bare(from)) from -= 0.25;
        let end = to;
        while (end >= b0 && end < cr.s1 && bare(end)) end += 0.25;
        // (the bed there, up to 4 mm in from its edge, a tie's at a slant: from the one rail across to the other)
        const one = (v: number) => v >= 0 && v <= L && [0, 0.25, 0.5, 0.75, 1].every((f) => over(railPoint(rt, v, mid + (sd * gOf[i] - mid) * f) as Vec2));
        const byCut = (v: number) => { const q = railPoint(rt, v, mid); return (x.bedAt ?? []).some((ln) => { const t2 = (q[0] - ln.p[0]) * ln.d[0] + (q[1] - ln.p[1]) * ln.d[1]; return Math.abs((q[0] - ln.p[0]) * -ln.d[1] + (q[1] - ln.p[1]) * ln.d[0]) < CUT_JOINT && (ln.len === undefined || (t2 > -CUT_JOINT && t2 < ln.len + CUT_JOINT)); }); };
        if (byCut(from) || byCut(end) || ![0.5, 2, 4].some((d) => one(from! - d) || one(end + d))) { from = undefined; continue; }
        const a = Math.max(from - 0.5, connPlan[i].noConn0 ? 0 : BED_END), b = Math.min(end + 0.5, connPlan[i].noConn1 ? L : L - BED_END), foot = gOf[i] - 2.8;
        if (b > a) parts.push(sweepRoute(s, sd > 0 ? rect(inner, foot, 0, PLATE_H) : rect(-foot, -inner, 0, PLATE_H), rt, a, b));
      }
      from = undefined;
    }
  };
  if (sleepered) for (const cr of checkRails) {
    const i = cr.route, rt = routes[i], L = routeLength(rt), mid = cr.offset + cr.width / 2;
    const held = (q: Vec2) => routes.some((r2, k) => Math.abs(routeLat(r2, q)) <= lenOf[k] / 2 && inZone(k, routeSOf(r2, q)))
      || tiesBuilt.some((tb) => { const [across, along] = worldToPose(tb.P, q); return across >= tb.lo && across <= tb.hi && Math.abs(along) <= cOf[tb.i].sleeperW / 2; });
    let run = 0, worst = 0;
    for (let v = Math.max(0, cr.s0); v <= Math.min(L, cr.s1) + 1e-9; v += 1) { run = held(railPoint(rt, v, mid) as Vec2) ? 0 : run + 1; worst = Math.max(worst, run); }
    if (worst <= CHECK_UNHELD) continue;
    // (and only one held by nothing at all, which would be loose: a slab just under it, in none of the piece's sleepers,
    // ties, bed or points. One held somewhere along it gets none: a detachable section's branch, its check rail
    // over the gap to the straight's module, got a sleeper that joined the two modules into one part. Its own rail's foot
    // is made wider there instead, underFoot)
    const s0c = Math.max(0, cr.s0), s1c = Math.min(L, cr.s1), slab = sweepRoute(s, rect(cr.offset - 0.5, cr.offset + cr.width + 0.5, PLATE_H - 0.05, PLATE_H + 0.01), rt, s0c, s1c), sb = slab.boundingBox();
    const others = [...parts.filter((_, k) => k !== railsAt[i]), ...(x.adds ?? [])], near = (m: Man) => { const q = m.boundingBox(); return [0, 1, 2].every((k) => q.min[k] <= sb.max[k] && sb.min[k] <= q.max[k]); };
    if (others.some((m) => near(m) && slab.intersect(m).volume() > 1e-4)) { underFoot(cr, () => others.filter(near), held); continue; }
    // (a sleeper of its own track under its middle, as the others are made, its studs clear of it: not a stretch of bed
    // as wide as the track, which beside another track's part (a detachable section's branch by its straight) joined the
    // two into one; nor one near an end, where the connector holds it)
    const v = Math.min(Math.max((Math.max(0, cr.s0) + Math.min(L, cr.s1)) / 2, BED_END + c.sleeperW), L - BED_END - c.sleeperW), P = routePose(rt, v), half = lenOf[i] / 2;
    if (Array.from({ length: 9 }, (_, k) => -half + (k * half) / 4).some((o2) => inEndBox(P, o2))) continue;
    const okPost = (p: Vec2) => { const q = poseToWorld(P, p) as [number, number]; return !byCheckRail(q) && !handOff(q) && claim(q); };
    const sl = tOf[i].sleeper(okPost);
    tiesBuilt.push({ i, P, lo: -half, hi: half }); sleeperAt.push({ i, v, lo: -half, hi: half });
    parts.push(atPose(hasRoll(rt) ? bankedSleeper(s, sl, trackBank(lenOf[i]), routeRoll(rt, v), lenOf[i], cOf[i].sleeperW) : sl, P));
  }
  // (and a bit of check rail the other routes' flangeways or rails cut off, smaller than CHECK_STUB mm3, over no sleeper,
  // tie or bed: taken out. Left, it stood loose on nothing (stubs of 15 to 52 mm3, the yards', the wye with a crossover's))
  if (sleepered) checksCut.forEach((cc, i) => {
    if (!cc) return;
    const bits = cc.decompose().filter((m) => m.volume() < CHECK_STUB);
    if (!bits.length) return;
    const heldAt = (q: Vec2) => routes.some((r2, k) => Math.abs(routeLat(r2, q)) <= lenOf[k] / 2 && inZone(k, routeSOf(r2, q)))
      || tiesBuilt.some((tb) => { const [across, along] = worldToPose(tb.P, q); return across >= tb.lo && across <= tb.hi && Math.abs(along) <= cOf[tb.i].sleeperW / 2; });
    const loose = bits.filter((m) => { const b = m.boundingBox(); return ![[0.5, 0.5], [0.1, 0.1], [0.9, 0.9], [0.1, 0.9], [0.9, 0.1]].some(([u, v]) => heldAt([b.min[0] + (b.max[0] - b.min[0]) * u, b.min[1] + (b.max[1] - b.min[1]) * v])); });
    if (loose.length) parts[railsAt[i]] = s.difference(parts[railsAt[i]], loose);
  });
  // Studs on the bed, as on LEGO track's sleepers: on the stud grid (of the
  // grid pose), between and beside the rails, wherever they're clear of
  // every rail (and its flangeway), of the end connectors (which have their
  // own) and of the points (their parts lie on the bed).
  const addBoxes = (x.adds ?? []).map((m) => m.boundingBox());
  const bufPoses = routes.flatMap((rt, i) => [bufEnd(i, 'start') && { e: reversePose(routePose(rt, 0)), t: tOf[i] }, bufEnd(i, 'end') && { e: routePose(rt, routeLength(rt)), t: tOf[i] }]).filter((e): e is { e: Pose; t: Track } => !!e);
  const studPts: [number, number][] = [];
  {
    const gp = x.gridPose ?? routePose(routes[0], 0), clearR = c.postD / 2 + HEAD_HW + 0.6;
    // (the piece so far joined only if a stud by the points asks whether it stands free (below): joined just to be measured,
    // it was joined twice, here and again with the studs, a big piece's longest step. Nor are its parts measured, each
    // worked out on its own: the kernel then joins them in another order, and the same piece comes out in other triangles)
    let joinedNow: Man | undefined;
    const partsNow = () => (joinedNow ??= parts.length ? s.union(parts) : undefined);
    // (every spot a stud can stand is on some route's bed or on a tie)
    const [ba, bb, bc, bd] = routesBox(routes, Math.max(...lenOf) / 2 + STUD), bb0 = { min: [ba, bb], max: [bc, bd] };
    for (const q of tieStuds) for (const k of [0, 1]) { bb0.min[k] = Math.min(bb0.min[k], q[k]); bb0.max[k] = Math.max(bb0.max[k], q[k]); }
    const [i0, i1, j0, j1] = gridOver(gp, bb0);
    const ends = routes.flatMap((rt, i) => [!x.innerEnds?.has(`${i}:start`) && { e: routePose(rt, 0), len: lenOf[i] }, !x.innerEnds?.has(`${i}:end`) && { e: routePose(rt, routeLength(rt)), len: lenOf[i] }]).filter((e): e is { e: Pose; len: number } => !!e);
    // (the spots to try: the stud grid's, or along each track at the straight track's places across it, a stud apart along it)
    const spots: [number, number][] = [];
    if (o.curveStuds === 'follow') for (const [ri, rt] of routes.entries()) {
      const L = routeLength(rt), lats: number[] = [];
      for (let lt = 4; lt <= lenOf[ri] / 2; lt += STUD) lats.push(lt, -lt);
      // (a full pitch apart (studsFullPitch): each row along its own line, evenly, a pitch or more apart, so a curve's inner
      // rows lose a stud rather than every other one; rows a stud apart across, so never closer than that to the next row's)
      if (o.studsFullPitch) for (const lt of lats) for (const sAt of pitchRow(rt, lt, 4, L - 4)) spots.push(railPoint(rt, sAt, lt) as [number, number]);
      else for (let sAt = 4; sAt <= L - 4 + 1e-9; sAt += STUD) for (const lt of lats) spots.push(railPoint(rt, sAt, lt) as [number, number]);
    } else for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      spots.push(poseToWorld(gp, [4 + i * STUD, 4 + j * STUD]));
    }
    // (nor where the piece is cut (another set's pockets, a slip's grooves): a stud there was left in part)
    let cutPolys: [number, number][][] | undefined;
    const inCuts = (q: [number, number]) => {
      if (!cutPolys) {
        const ps = (x.cuts ?? []).filter((m) => !m.isEmpty()).map((m) => m.project()), u = s.w.CrossSection.union(ps), o = u.offset(c.postD / 2 + 0.3, 'Round', 2, 24);
        cutPolys = o.toPolygons() as [number, number][][];
        for (const q of [...ps, u, o]) q.delete();
      }
      let inside = false;
      for (const ring of cutPolys) for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
        const [xa, ya] = ring[a], [xb, yb] = ring[b];
        if ((ya > q[1]) !== (yb > q[1]) && q[0] < xa + ((q[1] - ya) * (xb - xa)) / (yb - ya)) inside = !inside;
      }
      return inside;
    };
    // (a stud along the points standing free: nothing of the piece above the bed's top within its radius and by more
    // (a rail's foot, a check rail, a blade's rest: the piece as it is so far, cut level at five heights up a stud).
    // One that only just ran into something was a stud in part, a millimetre cubed of it in a check rail)
    const standing = new Map<number, [number, number][][]>();
    const free = (q: [number, number], by: number) => {
      let rings = standing.get(by);
      if (!rings) {
        const secs = [...(partsNow() ? [partsNow()!] : []), ...(x.adds ?? [])].flatMap((m) => [0.05, 0.3, 0.7, 1.2, c.postH - 0.25].map((dz) => m.slice(PLATE_H + dz))), u = s.w.CrossSection.union(secs), g = u.offset(c.postD / 2 + by, 'Round', 2, 24);
        rings = g.toPolygons() as [number, number][][];
        standing.set(by, rings);
        for (const k of [...secs, u, g]) k.delete();
      }
      let inside = false;
      for (const ring of rings) for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
        const [xa, ya] = ring[a], [xb, yb] = ring[b];
        if ((ya > q[1]) !== (yb > q[1]) && q[0] < xa + ((q[1] - ya) * (xb - xa)) / (yb - ya)) inside = !inside;
      }
      return !inside;
    };
    const onTie = new Set<[number, number]>(tieStuds as [number, number][]);
    const after: [number, number][] = [];
    const inAdds = (q: [number, number]) => addBoxes.some((bb) => q[0] > bb.min[0] - 3 && q[0] < bb.max[0] + 3 && q[1] > bb.min[1] - 3 && q[1] < bb.max[1] + 3);
    spots.push(...(tieStuds as [number, number][]));
    for (const q of spots) {
      if (q[0] < bb0.min[0] || q[0] > bb0.max[0] || q[1] < bb0.min[1] || q[1] > bb0.max[1]) continue;
      // (following the tracks: not two at one place, where tracks meet)
      if (o.curveStuds === 'follow' && studPts.some((p) => Math.hypot(p[0] - q[0], p[1] - q[1]) < c.postD + 0.6)) continue;
      // (on some route's bed, well inside it)
      if (!onTie.has(q) && !routes.some((r2, k) => Math.abs(routeLat(r2, q)) <= lenOf[k] / 2 - c.postD / 2 - 0.5 && (!sleepered || inZone(k, routeSOf(r2, q), c.postD / 2 + 0.5)))) continue;
      // (clear of every rail and its flangeway)
      if (!routes.every((r2, k) => Math.abs(Math.abs(routeLat(r2, q)) - gOf[k]) >= clearR)) continue;
      // (and of the guard rails and third rails)
      if (extras.some((ex) => ex && !ex.clearOf(q))) continue;
      // (and of check rails added by hand)
      if (handCheck && byCheckWide(q)) continue;
      // (clear of the end connectors: 8 mm in from each end)
      if (ends.some(({ e, len }) => Math.hypot(q[0] - e[0], q[1] - e[1]) < len && Math.abs(worldToPose(e, q)[1]) < 10)) continue;
      if (x.studsAlsoOff?.(q) || handOff(q)) continue;
      // (in what the points add: only where they say a stud can stand (studsOff), clear of the piece's cuts)
      if (inAdds(q) && (!x.studsOff || x.studsOff(q) || inCuts(q)) && !x.studsOn?.(q)) {
        // (turned down by the boxes alone: tried again after the rest, studsAfter)
        if (x.studsAfter && !x.studsAfter(q) && !inCuts(q)) after.push(q);
        continue;
      }
      // (along the points, where they let one stand: only one standing free)
      if (x.studsOff && inAdds(q) && !x.studsOn?.(q) && !free(q, 0.05)) continue;
      if (bufPoses.some(({ e, t: tb }) => inBufferPost(tb, worldToPose(e, q), c.postD / 2 + 0.6, (o.buffer ?? BUFFER_DEFAULTS).style ?? 'frame'))) continue;
      // (and of the check rails)
      if (byCheckRail(q)) continue;
      // (and of every stud there already: the ends' rows, the sleepers' and the ties')
      if (!claim(q)) continue;
      studPts.push(q);
    }
    // (points another route's track runs through: the studs outside their stock rails, in the room the others left,
    // each standing free, 0.15 clear, so each adds a whole stud's volume and nothing else)
    // (not made here, x.after: stood on the parts once the piece is cut; none on banked track)
    if (x.after && !routes.some(hasRoll)) for (const q of after) {
      if (!free(q, 0.15) || handOff(q)) continue;
      if ([...studPts, ...x.after].some((p) => Math.hypot(p[0] - q[0], p[1] - q[1]) < c.postD + 0.6)) continue;
      if (bufPoses.some(({ e, t: tb }) => inBufferPost(tb, worldToPose(e, q), c.postD / 2 + 0.6, (o.buffer ?? BUFFER_DEFAULTS).style ?? 'frame'))) continue;
      if (byCheckRail(q)) continue;
      if (!claim(q)) continue;
      x.after.push(q);
    }
    // (and the short pieces' one row each)
    studPts.push(...rowStuds);
  }
  const anyBank = routes.some(hasRoll), bedStud = t.stud(c.postD, c.postH);
  const bedStuds = studPts.length ? s.union(studPts.map(([px, py]) => (anyBank && bankedStud(routes, lenOf, [px, py], PLATE_H - 0.2, bedStud)) || T(t.stud(c.postD, c.postH), [px, py, PLATE_H - 0.2]))) : undefined;
  // (points on a narrower route whose toe is in a wider one's end (a narrow-gauge switch's on dual-gauge track): what
  // they add kept off the wider one's end connector, which is the joint, as the route's own bed is)
  const hostBoxes = hosted.map((h) => {
    const k = h.host, rt = routes[k], w = lenOf[k] + 2 * STUD, P = h.hostEnd === 'start' ? routePose(rt, 0) : routePose(rt, routeLength(rt));
    return atPose(T(s.cube([w, BED_END + 8, 30]), [-w / 2, h.hostEnd === 'start' ? -8 : -BED_END, -5]), P);
  });
  // (and off every end connector's joint: the room for the next piece's rail-end tongues, peg and clip (track.ts
  // endpointRoom). The points' bed starts 2 before the toe: with the toe at the piece's end it lay in the connector
  // there and filled the clip's hole and the recess round the peg. Only what reaches an end is cut)
  // (each room made only when something added has a corner in its end connector: every solid made shifts how the kernel
  // triangulates the ones after it, and a room nothing was in still left the parts after it made another way)
  const addBbs = (x.adds ?? []).map((m) => m.boundingBox());
  const endRooms = scadParity() || !addBbs.length ? [] : routes.flatMap((rt, i) => {
    const { noConn0, noConn1, xfs0, xfs1 } = connPlan[i], L = routeLength(rt), reach = lenOf[i] / 2 + STUD;
    return ([['start', noConn0, xfs0, routePose(rt, 0)], ['end', noConn1, xfs1, routePose(rt, L)]] as const).flatMap(([end, none, xfs, P]) => {
      if (none || routeRoll(rt, end === 'start' ? 0 : L)) return [];
      let made: Man | undefined;
      const room = () => made ??= atPose(end === 'start' ? T(tOf[i].endpointRoom(xfs, squareSet(i, end)), [0, 4, 0]) : T(R(tOf[i].endpointRoom(xfs, squareSet(i, end)), [0, 0, 180]), [0, -4, 0]), P);
      // (is a point in the connector, in plan: its end's frame)
      const inEnd = (q: readonly number[]) => { const l = worldToPose(P, [q[0], q[1]]), d = end === 'start' ? l[1] : -l[1]; return Math.abs(l[0]) < lenOf[i] / 2 + 0.5 && d > -0.5 && d < BED_END + 0.1; };
      return [{ box: [P[0] - reach, P[1] - reach, P[0] + reach, P[1] + reach], room, inEnd }];
    });
  });
  const offJoints = (m: Man, k: number) => {
    const bb = addBbs[k], near = endRooms.filter((r) => bb.max[0] > r.box[0] && bb.min[0] < r.box[2] && bb.max[1] > r.box[1] && bb.min[1] < r.box[3]);
    if (!near.length) return m;
    // (from its own mesh, no solid made to find out: a corner of it in the connector)
    const g = m.getMesh(), vp = g.vertProperties, np = g.numProp;
    const rooms = near.filter((r) => { for (let v = 0; v < vp.length; v += np) if (r.inEnd([vp[v], vp[v + 1]])) return true; return false; }).map((r) => r.room());
    return rooms.length ? s.difference(m, rooms) : m;
  };
  const adds = (hostBoxes.length ? (x.adds ?? []).map((m) => s.difference(m, hostBoxes)) : (x.adds ?? [])).map(offJoints);
  const body = s.union([...parts, ...adds, bedStuds]);
  if (onBallast) return withAxleHoles(ballastPiece());

  // The underside, on the stud grid of the first route's start (spots at
  // 4 + 8k across and along in that frame, as on a straight).
  const box = body.boundingBox();
  const p0 = x.gridPose ?? routePose(routes[0], 0);
  const [gi0, gi1, gj0, gj1] = gridOver(p0, box);
  const world = (lx: number, ly: number) => poseToWorld(p0, [lx, ly]);
  const spots: { i: number; j: number; x: number; y: number }[] = [];
  for (let i = gi0; i <= gi1; i++)
    for (let j = gj0; j <= gj1; j++) {
      const [x, y] = world(4 + i * STUD, 4 + j * STUD);
      if (x < box.min[0] - 4 || x > box.max[0] + 4 || y < box.min[1] - 4 || y > box.max[1] + 4) continue;
      spots.push({ i, j, x, y });
    }
  const cavH = o.studH + 0.21;
  // (banked: the underside's hollows kept 0.8 mm under the bed's turned top, which comes down on the inner side)
  // (a hollow's outline tidied before it's drawn up: an outline that touches itself (a tube's ring just meeting the
  // hollow's edge, where a throw arm's floor on its own grid joins the bed's) had the kernel join its top and bottom
  // faces wrongly, a solid whose volume was right but which cut wrong: on the double slip monster crossover with the
  // reference's levers the section came out 12000 mm3 too big, with sheets from the floor up to the roof across the
  // tubes' bores. simplify() gives each loop that touches itself as loops of their own (there 3689 -> 3693))
  // (the outline as it was deleted at once: the kernel's memory only grows, memory.test.ts)
  const tidy = (cs: CS) => { const out = cs.simplify(1e-6); cs.delete(); return out; };
  const roofed = (ms: Man[]) => (anyBank ? [s.difference(s.union(ms), [bankedRoof(s, routes, lenOf, 0.8)])] : ms);
  // 'edges': hollow like a LEGO plate, a rim round each route's bed (not
  // under the end connectors), with anti-stud tubes between the studs that
  // grip along the edges and every 4 studs inside; elsewhere thin posts hold
  // the roof up without touching the studs, so it is easy to pull off ('all':
  // a tube at every corner). No socket for a stud of its own anywhere: every
  // stud under the piece is in a hollow (underside.ts).
  const WALL = 1.39, TUBE_OD = 6.51 - (o.antistudFit ?? ANTISTUD_FIT), TUBE_ID = 4.8;
  const hwOf = (i: number) => lenOf[i] / 2 - WALL;
  // each route's bed, less the rim, cut square to each end's frame (on a
  // curve a cut across the bed at one arc length isn't square to the end)
  // (whether a route that has a hollow of its own runs on from the joint at e: any other end there, or a loop's own)
  const hollowed = (i: number) => { const L = routeLength(routes[i]), cut = BED_END + WALL; return !(sleepered && !zones[i].length) && L > (bufEnd(i, 'start') ? WALL : cut) + (bufEnd(i, 'end') ? WALL : cut); };
  const hollowOn = (e: Pose, leave: number) => routes.some((rt, j) => hollowed(j) && [0, routeLength(rt)].filter((v) => runOn.has(`${j}:${v ? 'end' : 'start'}`)).some((v) => { const q = routePose(rt, v), lq = v ? q[2] + 180 : q[2]; return Math.hypot(q[0] - e[0], q[1] - e[1]) < 0.01 && Math.abs(((((lq - leave) % 360) + 540) % 360) - 180) > 179.5; }));
  const beds = routes.map((rt) => {
    const L = routeLength(rt), cut = BED_END + WALL, i0 = routes.indexOf(rt), hw = hwOf(i0);
    // (a buffered end has no connector: the hollow runs on under the buffer's slab to the rim at the end, as the rest)
    const cutAt = (k: number) => (bufEnd(i0, k > 0 ? 'start' : 'end') ? WALL : cut);
    if (L <= cutAt(1) + cutAt(-1)) return undefined;
    const n = Math.max(2, Math.ceil(L));
    const side = (o2: number, a = 0, b = L) => Array.from({ length: n + 1 }, (_, k) => railPoint(rt, a + ((b - a) * k) / n, o2) as Vec2);
    // (with sleepers, only where the bed is, a rim across each of its ends that isn't the route's end)
    const i = routes.indexOf(rt);
    if (sleepered && !zones[i].length) return undefined;
    let bed = !sleepered ? s.polygon([...side(-hw), ...side(hw).reverse()])
      : s.w.CrossSection.union(zones[i].map(([a, b]) => [a > 0 ? a + WALL : a, b < L ? b - WALL : b]).filter(([a, b]) => b > a + 1).map(([a, b]) => s.polygon([...side(-hw, a, b), ...side(hw, a, b).reverse()])));
    for (const [e, k] of [[routePose(rt, 0), 1], [routePose(rt, L), -1]] as const) {
      // (a loop's start and end are one place: their half-planes, opposite ways, left no hollow at all)
      // (where it runs on into a route with no hollow of its own (a stub a stud long, all end connector), the hollow ends
      // RAIL_ROOT short of the joint: ended on it, its face lay on the connector's back, and the cells cut from the piece
      // read back with a sheet of no thickness there ('Wide switched triple parallel curve section', its fan's seam))
      const runs = runOn.has(`${i0}:${k > 0 ? 'start' : 'end'}`);
      if (runs && hollowOn(e, k > 0 ? e[2] : e[2] + 180)) {
        // (a hair off square (skewMeets), on into the next one's hollow, as its bed runs on: a sheet was left standing between the two)
        if (k < 0 && skew.has(i0) && (!sleepered || zones[i].some(([, b]) => b >= L))) bed = bed.add(s.w.CrossSection.square([2 * hw, 2 * FUSE_ON], true).rotate(e[2]).translate([e[0], e[1]]));
        continue;
      }
      const big = 4 * (L + lenOf[i0]);
      // the half-plane beyond the cut, in the end's frame (+y into the route at the start)
      const keep = s.w.CrossSection.square([2 * big, big]).translate([-big, runs ? RAIL_ROOT : cutAt(k)]).rotate(k > 0 ? 0 : 180).rotate(e[2]).translate([e[0], e[1]]);
      bed = bed.intersect(keep);
    }
    return bed;
  }).filter((b): b is NonNullable<typeof b> => !!b);
  // (and the extra floor: each rectangle less the rim)
  const extra = (x.hollows ?? []).map(({ P, r }) => ({ P, r: [r[0] + WALL, r[1] - WALL, r[2] + WALL, r[3] - WALL] as const }))
    .filter(({ r }) => r[1] > r[0] && r[3] > r[2]);
  for (const { P, r } of extra) beds.push(s.w.CrossSection.square([r[1] - r[0], r[3] - r[2]]).translate([r[0], r[2]]).rotate(P[2]).translate([P[0], P[1]]));
  // (what the piece's own cuts take out down in the hollow (the slider's groove and the lever's opening, the points'
  // pockets): a tube or post there would be cut part way, a broken ring that grips nothing, so it's left out: whole
  // tubes only)
  const lowCut = x.cuts?.length ? s.w.CrossSection.union(x.cuts.map((m) => m.slice(cavH - 0.06))) : undefined;
  const whole = (cs: CS) => !lowCut || cs.intersect(lowCut).area() < 0.01;
  // (each end connector hollow underneath as a 1 x N plate, as the rest of the piece, its studs held between the
  // channel's walls and pins (underside.ts): in its own frame where that's on the grid the underside is lined up with
  // (the track's, always; the baseplate's where the end is square to it, on its studs); elsewhere hollow inside its
  // wall, as the bed, solid only round its peg and clip)
  const connPoses = routes.flatMap((rt, i) => {
    const L = routeLength(rt);
    if (L < STUD || oneRows.has(i)) return [];
    return ([['start', routePose(rt, 0), 4, 0], ['end', routePose(rt, L), -4, 180]] as const)
      .filter(([end]) => !x.innerEnds?.has(`${i}:${end}`) && !bufEnd(i, end))
      .map(([, e, dy, turn]) => ({ P: [...poseToWorld(e, [0, dy]), e[2] + turn] as Pose, i }));
  });
  const onGrid = (P: Pose) => o.undersideGrid === 'track' || [4, 12].every((lx) => worldToPose(p0, poseToWorld(P, [lx, 0])).every((v) => { const e = (((v - 4) % STUD) + STUD) % STUD; return Math.min(e, STUD - e) < 1e-6; }));
  const conns = connPoses.filter(({ P }) => onGrid(P)), connCSs = new Map<Track, CS>();
  const connCS = (i: number) => { let cs = connCSs.get(tOf[i]); if (!cs) connCSs.set(tOf[i], cs = connectorUnderside(s, tOf[i])); return cs; };
  // (a short piece with one row of studs: one channel and its pins, as a 1 x N plate's, on the grid the underside is
  // lined up with: under its own row (the track's grid, always; the baseplate's where the row is on its studs), else under
  // the row of the baseplate's studs wholly under it that an end's own row would be on (the start's first), if any. Solid
  // round both ends' pegs and clips. On the baseplate's grid, the rest of it hollow inside its wall where there's 2 mm
  // or more of that, and the wall cut away where the plate's other studs stand (hollowGrid))
  const rowCSs: CS[] = [], rowAt: { P: Pose; i: number }[] = [];
  for (const [i, { P: Pm, xs }] of oneRows) {
    const rt = routes[i], L = routeLength(rt), tt = tOf[i], e0 = routePose(rt, 0), e1 = routePose(rt, L);
    const P0: Pose = [...poseToWorld(e0, [0, 4]), e0[2]] as Pose, P1: Pose = [...poseToWorld(e1, [0, -4]), e1[2] + 180] as Pose;
    const P = [Pm, P0, P1].find((q) => onGrid(q));
    const wide = lenOf[i] / 2, mid = P === Pm || !P;
    // (the studs the pegs' and clips' walls make room for: the piece's own row, where the channel's under it; else the baseplate's)
    const row = (E: Pose) => (P ? (mid ? xs : [-wide + 4, ...Array.from({ length: Math.round(lenOf[i] / STUD) - 1 }, (_, k) => -wide + 12 + k * STUD)]).map((px) => worldToPose(E, poseToWorld(P, [px, 0])) as [number, number]) : undefined);
    const keeps = [P0, P1].flatMap((E) => connectorKeep(s, tt, row(E)).map((cs) => cs.rotate(E[2]).translate([E[0], E[1]])));
    const less = (cs: CS) => (keeps.length ? cs.subtract(s.w.CrossSection.union(keeps)) : cs);
    if (P) {
      const ch = less(rowUnderside(s, tt, -wide, wide).rotate(P[2]).translate([P[0], P[1]]));
      // (and what's left beside it thinner than can be printed taken out with it: a hair of the far end's floor, where
      // the two ends' floors, one over the other, aren't the same shape)
      const left = body.slice(cavH / 2).intersect(s.w.CrossSection.square([4 * wide, tt.c.rowW + 2 * WALL], true).rotate(P[2]).translate([P[0], P[1]])).subtract(ch);
      const thin = left.subtract(left.offset(-THIN / 2, 'Miter', 4).offset(THIN / 2, 'Miter', 4)).decompose().filter((cs) => cs.area() > 0.1)
        // (a 1-stud piece's lie along the walls of the pegs' recesses: a hair over them, not flush, which left sheets of no thickness)
        .map((cs) => (L - 2 * JOINT_IN > 1 ? cs : cs.offset(0.02, 'Miter', 4)));
      rowCSs.push(thin.length ? s.w.CrossSection.union([ch, ...thin]) : ch);
      rowAt.push({ P, i });
    }
    if (o.undersideGrid === 'track') continue;
    let rest = s.w.CrossSection.square([2 * (wide - WALL), L - 2 * WALL], true).rotate(Pm[2]).translate([Pm[0], Pm[1]]);
    if (P) rest = rest.subtract(s.w.CrossSection.square([4 * wide, tt.c.rowW + 2 * WALL], true).rotate(P[2]).translate([P[0], P[1]]));
    const strips = rest.decompose().filter((cs) => !cs.offset(-1, 'Miter', 4).isEmpty());
    if (strips.length) beds.push(less(s.w.CrossSection.union(strips)));
  }
  const connCSAll = [...conns.map(({ P, i }) => connCS(i).rotate(P[2]).translate([P[0], P[1]])), ...rowCSs];
  const connCut = connCSAll.length ? T(s.extrude(s.w.CrossSection.union(connCSAll), cavH), [0, 0, -0.01]) : undefined;
  const inConn = (q: [number, number]) => [...conns, ...rowAt].some(({ P, i }) => { const l = worldToPose(P, q); return Math.abs(l[0]) <= lenOf[i] / 2 && Math.abs(l[1]) <= STUD / 2; });
  /** Where a stud of a track's own rows would stand in what's left solid beside the hollow, in plan: its room. */
  const wallBites = (hollow: CS): CS[] => {
    const R0 = t.o.studD / 2 + 0.1, solid = clipNear(s.w, body.slice(cavH / 2).subtract(hollow), 4), out: CS[] = [];
    for (const [i, rt] of routes.entries()) for (let sAt = STUD / 2; sAt < routeLength(rt); sAt += STUD) {
      if (sleepered && !inZone(i, sAt, -STUD)) continue;
      for (let lt = STUD / 2; lt < lenOf[i] / 2; lt += STUD) for (const sd of [-1, 1]) {
        const q = railPoint(rt, sAt, sd * lt) as [number, number];
        // (only where that's a stud of the baseplate the design is on: a track at an angle to it has none on its own rows)
        if (inConn(q) || worldToPose(p0, q).some((v) => { const e = (((v - STUD / 2) % STUD) + STUD) % STUD; return Math.min(e, STUD - e) > 0.05; })) continue;
        const c = s.w.CrossSection.circle(R0, 24).rotate(routePose(rt, sAt)[2] + 7.5).translate(q);
        if (c.intersect(solid(q)).area() > 0.01) out.push(c);
      }
    }
    return out;
  };
  // (lined up with the track: hollow as LEGO track's underside, with anti-stud tubes in rows along each track a stud
  // apart, turned with it, between its rows of studs; none in the end connectors (they have their own), none two at a
  // place where tracks meet)
  if (o.undersideGrid === 'track') {
    const at: Vec2[] = [], tubesT: { c: Vec2; cs: CS }[] = [];
    const tubeAt = (q: Vec2) => tubesT.push({ c: q, cs: s.w.CrossSection.circle(TUBE_OD / 2, 24).subtract(s.w.CrossSection.circle(TUBE_ID / 2, 24)).translate(q) });
    for (const [ri, rt] of routes.entries()) {
      const L = routeLength(rt), m = TUBE_OD / 2 + 0.2;
      const lo = (runOn.has(`${ri}:start`) ? 0 : bufEnd(ri, 'start') ? WALL : BED_END + WALL) + m, hi = L - (runOn.has(`${ri}:end`) ? 0 : bufEnd(ri, 'end') ? WALL : BED_END + WALL) - m;
      for (let sAt = STUD; sAt <= L - STUD + 1e-9; sAt += STUD) {
        if (sAt < lo || sAt > hi) continue;
        if (sleepered && !zones[ri].some(([a, b]) => sAt >= (a > 0 ? a + WALL + m : a) && sAt <= (b < L ? b - WALL - m : b))) continue;
        for (let lt = 0; lt <= lenOf[ri] / 2 - STUD + 1e-9; lt += STUD) for (const sd of lt ? [-1, 1] : [1]) {
          const q = railPoint(rt, sAt, sd * lt) as Vec2;
          if (at.some((p) => Math.hypot(p[0] - q[0], p[1] - q[1]) < TUBE_OD + 0.5)) continue;
          at.push(q);
          tubeAt(q);
        }
      }
    }
    // (and the throw arms' floor (the extra rectangles): tubes on the stud corners of the arm's own frame, the points'
    // (on the track's rows there), as on the bed; the arm hollow without them gripped nothing)
    for (const { P, r } of extra) {
      const m = TUBE_OD / 2 + 0.2;
      for (let lx = Math.ceil((r[0] + m) / STUD) * STUD; lx <= r[1] - m + 1e-9; lx += STUD)
        for (let ly = Math.ceil((r[2] + m) / STUD) * STUD; ly <= r[3] - m + 1e-9; ly += STUD) {
          const q = poseToWorld(P, [lx, ly]) as Vec2;
          if (at.some((p) => Math.hypot(p[0] - q[0], p[1] - q[1]) < TUBE_OD + 0.5)) continue;
          at.push(q);
          tubeAt(q);
        }
    }
    // (and each sleeper hollow under it too, as LEGO's: two studs wide, a row of tubes down its middle; one stud wide,
    // a channel along its row of studs with a pin between each two, as a 1 x N plate's)
    const nW = o.sleeperWidthStuds ?? 2, rowsT: CS[] = [];
    for (const { i, v, lo, hi, P: P1 } of sleeperAt) {
      const P = P1 ?? routePose(routes[i], v), toW = (lx: number, ly: number) => poseToWorld(P, [lx, ly]);
      if (nW >= 2) {
        const ha = (nW * STUD) / 2 - WALL;
        beds.push(s.w.CrossSection.square([hi - lo - 2 * WALL, 2 * ha]).translate([lo + WALL, -ha]).rotate(P[2]).translate([P[0], P[1]]));
        for (let k = 0; k <= nW - 2; k++) for (let lt = lo + STUD; lt <= hi - STUD + 1e-9; lt += STUD)
          tubeAt(toW(lt, (k - (nW - 2) / 2) * STUD) as Vec2);
      } else rowsT.push(sleeperUnderside(s, t, lo, hi, nW).cut.rotate(P[2]).translate([P[0], P[1]]));
    }
    // (and the end connectors: connCut)
    const cutsT: Man[] = [...(rowsT.length ? [T(s.extrude(s.w.CrossSection.union(rowsT), cavH), [0, 0, -0.01])] : []), ...(connCut ? [connCut] : [])];
    if (beds.length) {
      let hollow = s.w.CrossSection.union(beds);
      const kept = tubesT.filter((q) => whole(q.cs));
      grips?.push(...kept.map((q) => q.c as [number, number]));
      // (a wall of it across a stud's place, on the track's own rows: cut away where the stud stands, as with the underside
      // on the baseplate's grid (hollowGrid). A bed kept across a cut, or where tracks meet, ends where it ends, not
      // between two rows of studs: 11 mm3 of its wall in a stud's place, and the part stood on the stud)
      const bites = wallBites(hollow);
      if (bites.length) hollow = s.w.CrossSection.union([hollow, ...bites]);
      if (kept.length) hollow = hollow.subtract(s.w.CrossSection.union(kept.map((q) => q.cs)));
      cutsT.push(T(s.extrude(tidy(hollow), cavH), [0, 0, -0.01]));
    }
    return s.difference(body, [...roofed(cutsT), ...(x.cuts ?? [])]);
  }
  // (on the baseplate's grid. Each sleeper hollow inside its wall, as the bed; and each end connector that isn't on the
  // grid (connCut has the others), solid only round its peg and clip)
  const nW = o.sleeperWidthStuds ?? 2;
  for (const { i, v, lo, hi, P: P1 } of sleeperAt) {
    const P = P1 ?? routePose(routes[i], v), ha = (nW * STUD) / 2 - WALL;
    if (hi - lo > 2 * WALL + 1) beds.push(s.w.CrossSection.square([hi - lo - 2 * WALL, 2 * ha]).translate([lo + WALL, -ha]).rotate(P[2]).translate([P[0], P[1]]));
  }
  const keepOf = new Map<Track, CS[]>(), offConn: CS[] = [], offKeep: CS[] = [];
  for (const { P, i } of connPoses.filter(({ P: P2 }) => !onGrid(P2))) {
    const half = lenOf[i] / 2 - WALL;
    let keep = keepOf.get(tOf[i]);
    if (!keep) keepOf.set(tOf[i], keep = connectorKeep(s, tOf[i]));
    const strip = s.w.CrossSection.square([2 * half, STUD - 2 * WALL], true);
    beds.push((keep.length ? strip.subtract(s.w.CrossSection.union(keep)) : strip).rotate(P[2]).translate([P[0], P[1]]));
    if (o.grip === 'cells') { offConn.push(beds[beds.length - 1]); offKeep.push(...keep.map((cs) => cs.rotate(P[2]).translate([P[0], P[1]]))); }
  }
  const cuts: Man[] = [];
  if ((beds.length || oneRows.size) && spots.length) {
    const is = spots.map((q) => q.i), js = spots.map((q) => q.j);
    // (whole tubes only: a sleeper has no floor under the rails' feet, and a tube half under one is a broken ring; a thin
    // post there instead (hollowGrid), a hair of it under the rail's foot)
    // (foot: all the piece has down by the studs, the rails' feet between sleepers too: a stud that isn't in the hollow
    // and stands in any of it has that much cut away, hollowGrid)
    // (banked: lower down, where the hollow's lower on the inner side)
    const foot = body.slice(anyBank ? 0.3 : cavH / 2), low0 = sleepered ? clipNear(s.w, foot, 4) : undefined;
    const ok = (cs: CS) => whole(cs) && (!low0 || (() => { const b = cs.bounds(); return cs.subtract(low0([(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2])).area() < (b.max[0] - b.min[0] < 4 ? 0.3 : 0.01); })());
    // (banked: and only where the piece is thick enough for a roof over it: at a banked sleeper's low end, 1 mm thick, the
    // hollow comes through its top (as the studs under it would), and a tube or post there stood loose in the hole)
    const high = anyBank ? clipNear(s.w, body.slice(cavH - 0.1), 4) : undefined;
    // (and clear of the single rows' channels (a short piece's, the end connectors') and their pins by ROW_GAP: a tube in the
    // hollow beside a row stood 4 mm from a pin, the two one lump; a 1 x N plate's channel has none beside it)
    const rowKeep = connCSAll.length ? s.w.CrossSection.union(connCSAll).offset(ROW_GAP, 'Round', 2, 16) : undefined;
    const okAll = (cs: CS) => ok(cs) && (!rowKeep || cs.intersect(rowKeep).area() < 1e-4) && (!high || (() => { const b = cs.bounds(); return cs.subtract(high([(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2])).area() < 0.01; })());
    const hg = hollowGrid(s, t, beds.length ? s.w.CrossSection.union(beds) : foot.subtract(foot), world, Math.min(...is), Math.max(...is), Math.min(...js), Math.max(...js), o.grip, { ok: okAll, skip: inConn, foot, stubs: anyBank, bare: !beds.length, ...(offConn.length && { open: s.w.CrossSection.union(offConn), ...(offKeep.length && { keep: s.w.CrossSection.union(offKeep) }) }) });
    grips?.push(...hg.grips);
    // (nothing to cut: a piece that's all channel, no stud of the plate's standing in its walls)
    if (!hg.cut.isEmpty()) cuts.push(T(s.extrude(tidy(hg.tubes ? hg.cut.subtract(hg.tubes) : hg.cut), cavH), [0, 0, -0.01]));
  }
  if (connCut) cuts.push(connCut);
  return s.difference(body, [...roofed(cuts), ...(x.cuts ?? [])]);

  /**
   * (sleepers) Where route i keeps its bed: the stretches (s ranges) near
   * another route (closer than a sleeper's length: their beds meet), or by the
   * points' parts and the throw's floor, a sleeper's half-width more each way.
   */
  function bedZones(i: number): { core: [number, number][]; tie: [number, number][] } {
    const rt = routes[i], L = routeLength(rt), step = 2, n = Math.max(1, Math.ceil(L / step));
    const ends = (k: number) => [routePose(routes[k], 0), routePose(routes[k], routeLength(routes[k]))];
    // (a route this one runs on from, end to end: not near it just there, where they join)
    const shared = routes.map((_, j) => (j === i ? [] : ends(i).filter((e) => ends(j).some((f) => Math.hypot(e[0] - f[0], e[1] - f[1]) < 0.01))));
    const near2 = routes.map((_, j) => j !== i && meet(boxes[i], boxes[j]));
    const addBb = (x.adds ?? []).map((m) => m.boundingBox());
    const hol = (x.hollows ?? []).map(({ P, r }) => ({ P, r }));
    const marked: number[] = [], tied: number[] = [];
    for (let k = 0; k <= n; k++) {
      const sAt = (L * k) / n, q = routePose(rt, sAt).slice(0, 2) as [number, number];
      // (where a sleeper here, across this route, would reach onto another route's bed: the square where two tracks
      // cross (as LEGO's crossing: solid in the middle, sleepers on its arms), or all along tracks side by side)
      const hd = (routePose(rt, sAt)[2] * Math.PI) / 180, nx = Math.cos(hd), ny = Math.sin(hd), half = lenOf[i] / 2;
      const meets = (r2: Route, j: number) => near2[j] && (!x.groups || x.groups[i] === x.groups[j]) && !shared[j].some((e) => Math.hypot(q[0] - e[0], q[1] - e[1]) < lenOf[i])
          && [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1].some((f) => Math.abs(routeLat(r2, [q[0] + nx * half * f, q[1] + ny * half * f])) < lenOf[j] / 2 + 1);
      // (a track beside this one at a small angle: long ties there; one crossing it at an angle: solid)
      // (diamondBed 'ties': a diamond of 50 degrees or less on long ties too, as a real double crossover's)
      const steep = (r2: Route) => headingDiff(routePose(rt, sAt)[2], routePose(r2, Math.min(Math.max(routeSOf(r2, q), 0), routeLength(r2)))[2]) > (o.diamondBed === 'ties' ? 50 : 35);
      const nearAny = routes.some((r2, j) => meets(r2, j));
      const near = routes.some((r2, j) => meets(r2, j) && steep(r2))
        || addBb.some((bb) => q[0] > bb.min[0] - half && q[0] < bb.max[0] + half && q[1] > bb.min[1] - half && q[1] < bb.max[1] + half)
        || hol.some(({ P, r }) => {
          const [lx, ly] = worldToPose(P, q), m = half;
          return lx >= r[0] - m && lx <= r[1] + m && ly >= r[2] - m && ly <= r[3] + m;
        });
      // (and across each cut line, the joint's room either side: a cut in a gap had nothing but the rails to join)
      // (a line, or a stretch of one len long from p)
      const atCut = (x.bedAt ?? []).some((ln) => {
        const t2 = (q[0] - ln.p[0]) * ln.d[0] + (q[1] - ln.p[1]) * ln.d[1];
        return Math.abs((q[0] - ln.p[0]) * -ln.d[1] + (q[1] - ln.p[1]) * ln.d[0]) < (ln.reach ?? 10) && (ln.len === undefined || (t2 > -10 && t2 < ln.len + 10));
      });
      if (near || atCut) marked.push(sAt); else if (nearAny) tied.push(sAt);
    }
    const ranges = (vs: number[]) => {
      const grow = 2, out: [number, number][] = [];
      for (const v of vs) {
        const a = Math.max(0, v - grow), b = Math.min(L, v + grow), last = out[out.length - 1];
        if (last && a <= last[1] + step) last[1] = b; else out.push([a, b]);
      }
      return out;
    };
    return { core: ranges(marked), tie: ranges(tied) };
  }

  /** The piece on ballast: the layers under every route, studs on each step, and the underside (anti-stud or flat). */
  function ballastPiece(): Man {
    // (its own constants: it runs before the track-only underside's are set)
    const W = s.w, studR = t.o.studD / 2, RIM = 1.39;
    const layer2d = (i: number) => rect(-topWOf(i) / 2, topWOf(i) / 2, bz0, bz0 + thick).add(rect(-midHalf(i, -1), midHalf(i, 1), bz0, bz0 + thick / 2));
    // (a banked route's top layer above z = 0 is its bed, turned: only the layers below are swept here)
    const layers = routes.map((rt, i) => sweepOn(hasRoll(rt) ? rect(-midHalf(i, -1), midHalf(i, 1), bz0, bz0 + thick / 2) : layer2d(i), i));
    const buddies = buddy ? routes.map((_, i) => sweepOn(rect(-botHalf(i, -1), botHalf(i, 1), bottomZ, bz0), i)) : [];
    // (expert, Ballast at a buffer stop: Stepped round the end: each layer carried on past the end as far as it stands out at the sides)
    const roundEnds = o.ballastEnds === 'stepped' ? routes.flatMap((rt, i) => (['start', 'end'] as const).filter((end) => bufEnd(i, end)).map((end) => ({ i, e: end === 'start' ? reversePose(routePose(rt, 0)) : routePose(rt, routeLength(rt)), sg: end === 'start' ? -1 : 1 }))) : [];
    const endSteps = roundEnds.flatMap(({ i, e, sg }) => {
      const l = (sd: number) => (sg > 0 ? sd : -sd), box = (x0: number, x1: number, d: number, z0: number, z1: number) => atPose(T(s.cube([x1 - x0, d + 0.01, z1 - z0]), [x0, -0.01, z0]), e);
      return [box(-midHalf(i, l(-1)), midHalf(i, l(1)), STUD, bz0, bz0 + thick / 2), ...(buddy ? [box(-botHalf(i, l(-1)), botHalf(i, l(1)), 2 * STUD, bottomZ, bz0)] : [])];
    });
    // (the top layer cut back at each connector, which sits on the one below)
    const endCuts = routes.flatMap((rt, i) => [
      (!x.innerEnds?.has(`${i}:start`) || sharedEnd(i, 'start') >= 0) && !bufEnd(i, 'start') && atPose(T(s.cube([topWOf(i) + STUD, 12, PLATE_H + 1]), [-(topWOf(i) + STUD) / 2, -4, 0]), routePose(rt, 0)),
      (!x.innerEnds?.has(`${i}:end`) || sharedEnd(i, 'end') >= 0) && !bufEnd(i, 'end') && atPose(T(s.cube([topWOf(i) + STUD, 12, PLATE_H + 1]), [-(topWOf(i) + STUD) / 2, -8, 0]), routePose(rt, routeLength(rt))),
    ]);
    // studs along each step, about a stud apart, none under another route's higher layer
    // (up: each other route's higher layer's half-width)
    const clearOthers = (i: number, q: [number, number], up: (j: number, sd: number) => number) => routes.every((rt, j) => { if (j === i) return true; const lat = routeLat(rt, q); return Math.abs(lat) > up(j, lat < 0 ? -1 : 1) + studR + 0.5; });
    const pts: [number, number, number][] = [];
    const row = (i: number, off: number, z: number, hwUp: (j: number, sd: number) => number) => {
      const rt = routes[i], L = routeLength(rt);
      // (near enough: studs a little under or over a stud apart on a curve. A full pitch apart (studsFullPitch): even along
      // the row's own line, so none is closer than a pitch on a curve's inside, and none closer than that to another row's)
      const rowL = L, n = Math.max(1, Math.round((rowL - 8) / STUD)), near = o.studsFullPitch ? apart : 6;
      const at = o.studsFullPitch ? pitchRow(rt, off, 4, L - 4) : Array.from({ length: n + 1 }, (_, k) => 4 + (k * (L - 8)) / n);
      for (const sAt of at) {
        const q = railPoint(rt, sAt, off);
        if (clearOthers(i, q, hwUp) && !pts.some((p) => Math.abs(p[2] - z) < 0.1 && Math.hypot(p[0] - q[0], p[1] - q[1]) < near)) pts.push([q[0], q[1], z]);
      }
    };
    routes.forEach((_, i) => {
      for (const sd of [-1, 1]) {
        // (a side with no step, the ballast no wider than the sleepers there: no row)
        if (midHalf(i, sd) - topWOf(i) / 2 >= STUD - 1e-6) row(i, sd * (midHalf(i, sd) - 4), 0, (j) => topWOf(j) / 2);
        if (buddy) row(i, sd * (botHalf(i, sd) - 4), bz0, (j, sd2) => midHalf(j, sd2));
      }
    });
    // (and across each stepped end: a row on each step, a stud apart from the track's middle out)
    for (const { i, e, sg } of roundEnds) {
      const l = (sd: number) => (sg > 0 ? sd : -sd);
      const across = (lo: number, hi: number, y: number, z: number) => { for (let lx = STUD / 2; lx <= Math.max(-lo, hi); lx += STUD) for (const sd of [-1, 1]) { if (sd * lx < lo + 3.9 || sd * lx > hi - 3.9) continue; const q = poseToWorld(e, [sd * lx, y]); if (!pts.some((p) => Math.abs(p[2] - z) < 0.1 && Math.hypot(p[0] - q[0], p[1] - q[1]) < 6)) pts.push([q[0], q[1], z]); } };
      across(-midHalf(i, l(-1)), midHalf(i, l(1)), STUD / 2, 0);
      if (buddy) across(-botHalf(i, l(-1)), botHalf(i, l(1)), 1.5 * STUD, bz0);
    }
    const studs = s.union(pts.map(([px, py, z]) => T(t.stud(), [px, py, z - 0.01])));
    const ballastBody = s.difference(s.union([...layers, ...buddies, ...endSteps]), endCuts);
    // (the track and the ballast joined first, the steps' studs then: all three in one union, the kernel joined them in
    // an order that left the solid sound to look at but not to work on: tidied (as every later cut and every read-back of
    // a part's mesh does), the step beside a curve came out crumpled, its top pulled down to the hollow's roof (a switch
    // on ballast cut in two, 89 mm3 of its second part, 2026-11-30). Joined in two steps the same solid tidies to itself)
    let out = s.union([s.union([body, ballastBody]), studs]);
    // (the ballast alone: the seat, the outline of the track as printed on its own (its sleepers, if it has them, and its
    // connectors' peg and clip) a little bigger all round, from the bed up; of the track only what's under the bed (the
    // points' arms) kept)
    if (alone) {
      const seat = x0.seat ?? trackSeat(s, crossingPiece(s, routes, { ...o, ballast: 'none', ballastOnly: undefined, supports: false, axleHoles: false }, sol, undefined, x0), o.ballastOnly ?? 0);
      const bb = body.boundingBox(), below = s.intersection(body, T(s.cube([bb.max[0] - bb.min[0] + 2, bb.max[1] - bb.min[1] + 2, 200]), [bb.min[0] - 1, bb.min[1] - 1, -200]));
      // (a step's stud the seat would take part of isn't made: the points' bed, wider than the sleepers, reaches over the
      // mid step's row, and the seat round it left studs there cut down to slivers and halves. Against the seat's
      // outline, as plain points: the ones wholly inside it went with the seat, as they did)
      const sc = seat.project(), ring = sc.toPolygons() as Vec2[][], reach = studR + 0.05; sc.delete();
      const segD = (q: Vec2, a: Vec2, b: Vec2) => { const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy, u = l2 ? Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l2)) : 0; return Math.hypot(q[0] - a[0] - u * dx, q[1] - a[1] - u * dy); };
      const bitten = ([px, py, z]: [number, number, number]) => z + o.studH > 0.01 && ring.some((pg) => pg.some((a, k) => segD([px, py], a, pg[(k + 1) % pg.length]) < reach));
      const whole = pts.some(bitten) ? s.union(pts.filter((q) => !bitten(q)).map(([px, py, z]) => T(t.stud(), [px, py, z - 0.01]))) : studs;
      out = s.difference(s.union([x0.seat ? undefined : below, ballastBody, whole]), [seat]);
    }
    if (antistud) {
      // hollow inside a rim, LEGO tubes on the stud grid (of the grid pose)
      const outline = W.CrossSection.union([
        ...routes.map((rt, i) => {
          const L = routeLength(rt), n = Math.max(2, Math.ceil(L)), out = (sd: number) => (buddy ? botHalf(i, sd) : midHalf(i, sd));
          const side = (o2: number) => Array.from({ length: n + 1 }, (_, k) => railPoint(rt, (L * k) / n, o2) as Vec2);
          return s.polygon([...side(-out(-1)), ...side(out(1)).reverse()]);
        }),
        ...roundEnds.map(({ i, e, sg }) => { const l = (sd: number) => (sg > 0 ? sd : -sd), out = (sd: number) => (buddy ? botHalf(i, l(sd)) : midHalf(i, l(sd))), d = buddy ? 2 * STUD : STUD; return s.w.CrossSection.square([out(-1) + out(1), d + 0.01]).translate([-out(-1), -0.01]).rotate(e[2]).translate([e[0], e[1]]); }),
        ...(x.hollows ?? []).map(({ P, r }) => s.w.CrossSection.square([r[1] - r[0], r[3] - r[2]]).translate([r[0], r[2]]).rotate(P[2]).translate([P[0], P[1]])),
      ]);
      const cav = outline.offset(-RIM, 'Miter', 1000), cavH = o.studH + 0.2;
      const bb = outline.bounds(), gp = x.gridPose ?? routePose(routes[0], 0);
      const wd = (lx: number, ly: number) => poseToWorld(gp, [lx, ly]);
      // (only the grid spots over the outline's box)
      const toG = (q: [number, number]) => worldToPose(gp, q).map((v) => v / STUD);
      const cs = [toG([bb.min[0], bb.min[1]]), toG([bb.max[0], bb.min[1]]), toG([bb.min[0], bb.max[1]]), toG([bb.max[0], bb.max[1]])];
      const i0 = Math.floor(Math.min(...cs.map((q) => q[0]))) - 2, i1 = Math.ceil(Math.max(...cs.map((q) => q[0]))) + 1;
      const j0 = Math.floor(Math.min(...cs.map((q) => q[1]))) - 2, j1 = Math.ceil(Math.max(...cs.map((q) => q[1]))) + 1;
      const hg = hollowGrid(s, t, cav, wd, i0, i1, j0, j1, o.grip, { foot: outline });
      grips?.push(...hg.grips);
      // (the tubes left standing as the hollow's cut out round them, as on track alone. Cut out whole and the tubes put back
      // after, their tops lay flush on the hollow's roof, one face with a hole for every stud and thousands of long thin
      // triangles, each met by nearly every other: a third of a big ballast layout's build. Only where the ballast is solid
      // all through where they stand, as it always should be: else they're put in as they were)
      const stand = !!hg.tubes && [0.1, cavH / 2, cavH - 0.1].every((z) => hg.tubes!.subtract(out.slice(bottomZ + z)).area() < 0.01);
      const under = (cs: CS) => T(s.extrude(cs, cavH + 0.01), [0, 0, bottomZ - 0.01]);
      if (stand || !hg.tubes) return s.difference(out, [under(hg.tubes ? hg.cut.subtract(hg.tubes).simplify(1e-6) : hg.cut), ...(x.cuts ?? [])]);
      out = s.union([s.difference(out, [under(hg.cut)]), T(s.extrude(hg.tubes, cavH), [0, 0, bottomZ])]);
    }
    return s.difference(out, x.cuts ?? []);
  }

  /** (axleHoles, with ballast and buddy, the track on it) LEGO axle holes through every end, buffered ones too (as straight.scad's). */
  function withAxleHoles(m: Man): Man {
    if (!o.axleHoles || !buddy || alone) return m;
    const holesOf = new Map<Track, Man>();
    const holes = (i: number) => { let h = holesOf.get(tOf[i]); if (!h) holesOf.set(tOf[i], h = endAxleHoles(tOf[i])); return h; };
    return s.difference(m, routes.flatMap((rt, i) => [
      !x.innerEnds?.has(`${i}:start`) && atPose(holes(i), routePose(rt, 0)),
      !x.innerEnds?.has(`${i}:end`) && atPose(R(holes(i), [0, 0, 180]), routePose(rt, routeLength(rt))),
    ]));
  }
}

/**
 * The stud grid's spots (4 + 8i, 4 + 8j in the grid pose's frame) that can lie over a box, a spot more all round: i from, to, j from, to.
 * (Every spot as far off as the box's far corner, all the way round the grid's own middle, was tried: a piece at the far
 * end of a big layout tried many thousands)
 */
function gridOver(gp: Pose, bb: { min: ArrayLike<number>; max: ArrayLike<number> }): [number, number, number, number] {
  const cs = [[bb.min[0], bb.min[1]], [bb.max[0], bb.min[1]], [bb.min[0], bb.max[1]], [bb.max[0], bb.max[1]]].map((q) => worldToPose(gp, q as Vec2)), at = (k: 0 | 1) => cs.map((q) => (q[k] - 4) / STUD);
  return [Math.floor(Math.min(...at(0))) - 1, Math.ceil(Math.max(...at(0))) + 1, Math.floor(Math.min(...at(1))) - 1, Math.ceil(Math.max(...at(1))) + 1];
}

/** A pose turned round (the same place, heading the other way). */
const reversePose = (p: Pose): Pose => [p[0], p[1], p[2] + 180];
