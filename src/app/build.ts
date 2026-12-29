// Solving and building a design: what the canvas draws over the track
// (flangeway cuts, check rails, crossings, points, the tubes that grip), and
// the pieces: a switch wherever routes split (base and moving parts), the
// rest as fixed trackwork. Runs in the worker (and in tests).
import { clipNear, Scad, R, T, type CS, type Man } from '../geom/scad';
import { sweepRoute } from '../geom/sweep';
import { DEFAULTS as TRACK_DEFAULTS, PLATE_H, RAIL_PROFILE, STUD, Track } from '../geom/track';
import type { FreeItem } from './freeparts';
import { freeInPoints } from './freeinpoints';
import { CHECK_FLARE, CROSSING_DEFAULTS, crossingPiece, joinedEnds, ownSleeperSpots, ROW_CLEAR } from '../geom/crossing';
import { axleCoupon } from '../geom/axlecoupon';
import { fitCoupon } from '../geom/coupon';
import { trackSeat } from '../geom/extras';
import { DUAL_CROSS, dualBuilt, markClear } from '../geom/extrarails';
import { arena, bodyCount, flat, kernelBroke, made, supportsOf, type Wasm, withSupports } from '../geom/kernel';
import { finishSupports, heldBy, printedWith, type SupportNote } from '../geom/supports';
import { stlBytes } from '../geom/stl';
import { bedFit, type BedFit, END_REACH, longestFit, longestTrack, tightBox } from '../geom/bedfit';
import { splitSelfCrossing } from '../route/selfcross';
import { FORCE_ANGLE, FORCE_LAT, solve, SOLVER_DEFAULTS, type Solution, type SplitEdits } from '../route/solver';
import { GRADE_APART, handForward, handS, hasRoll, heightAt, hostedEnds, poseToWorld, railOffsetOf, railPoint, routeLat, routeLength, routePose, routeRoll, routeSOf, sleeperLenOf, type Pose, worldToPose } from '../route/route';
import { reversedRoute } from '../switch/reverse';
import { BASE_DEFAULTS, fdbFootprint, fdbFront, heelOf, switchGeometry, type SwitchPlan } from '../switch/base';
import { switchGlobals } from '../switch/context';
import { planPieces, subRoute, type SwitchPiece, toFrame } from '../switch/pieces';
import { networkBody, networkSplits, type SplitParts, throwMoves } from '../switch/network';
import { findDoubleSlips, slipTrackwork, underHand } from '../switch/dslip';
import { slipCutPaths } from './slipcuts';
import { jointCuts, trackGroups } from './jointcuts';
import { blocks as tileBlocks, cropRoutes, nearCell, planCuts, routesBox, type Rect } from './tiles';
import type { CheckRail, Split } from '../route/solver';
import { planSections } from './sections';
import type { Route } from '../route/route';
import { meetRoutes, type Move, movePose } from '../route/meet';
import { cutPiece, type CutLine, facePlanes, type JointAt, jointKit, type NoTongue, pegsKept, tidy } from '../geom/cutter';
import { type DesignCuts, designCuts, designPaths, handCutsFor } from './handcuts';
import { type NoCut, gridPath, pathProblem, pathTracks } from './cutpaths';
import { hasPartOwn, partGroups, withoutPartOwn } from './overrides';
import { expandStretches } from './stretches';
import { sleeperWarnings } from './sleeperedits';
import { railWarnings } from './railedits';
import { accepted } from './accept';
import { lowEdge, lowHollow, lowPrints, lowSupport, LOW_L, LOW_MIN, LOW_W } from '../geom/lowsupport';
import { ANTISTUD_FIT, BOTTOM_WALL, edgeGrip, type Grip, hollowGrid, rowUnderside, TUBE_ID, TUBE_OD } from '../geom/underside';
import { cutOnKerfs, cutOnPaths, type HandPath, type HandPathDone, type KerfCut, pathSplit, segDist, splitOnPath, type Keep, type Seen } from '../geom/pathsplit';
import { findStuds, wholeStuds, studsLeft, type Stud } from '../geom/studs';
import { dualEndMismatches } from './routeedits';
import { dualBranches } from './dualbranch';
import { AXLE_LADDER, bankRolls, couponText, type Design, OPTION_DEFAULTS, type PieceOptions, type Trackwork, bufferEnds, isMono, routeGaugeStuds, toRoutes, upgradeDesign } from './design';
import { labelCut, labelCutAt, labelLines, type LabelPlace } from '../geom/labels';
import type { LabelItem } from './labelitems';
import { pegEnds, squareWarnings } from './connectors';
import { studsOffMm } from './studsoff';
import { joints as designJoints } from './connections';
import { buildMonorail, clearMonoCache } from './monobuild';
import { tableAt, tableOf, tableOutline, type Table } from './tables';
import { buildScope, clearSolids, jobScope, SolidCache } from './solidcache';
import { carriedOn } from './carryon';
import { BRICKTRACKS_SWITCH, BRICKTRACKS_SWITCH_BASE_A, BT_BASE_A_STUDS, BT_LEAD, type BoughtSwitch, cutOut, findBoughtSwitches, footprint, LEGO_SWITCH } from './boughtswitch';

/** An item of trackwork the hand edits apply to: a check rail, a flangeway cut, a points set. */
export interface TrackworkItem {
  kind: 'check' | 'groove' | 'points' | 'throw'; key: string; at: [number, number]; pts: [number, number][];
  /** (points, stage 5) each blade's line, closed, toe to heel (mm, world); which is fixed (a single-point switch's); both on one plate (narrow gauge) */
  blades?: [number, number][][]; fixed?: number; joined?: boolean; off?: boolean; len?: number; toe?: number; dir?: [number, number];
  /** routes: the routes it's between, by their ids (a hand edit is matched to its item by them when a route's reshaped: twfollow.ts): points, the
   * two whose points they are; a flangeway cut, the rail's route and the one whose flanges cut it; a check rail, its route and the one crossing it.
   * Points made by hand (forced); a near miss where points could be forced (cand: whether they can, and how far off it is) */
  routes?: string[]; forced?: boolean; cand?: { ok: boolean; why: string };
  /** (points) a double slip's other set of points at the same end, by its key: the two are thrown together in the 3D view */
  mate?: string;
  /** a lever ('throw'): its points' frame (mm, degrees), side (+1 right), the track's edge beside it and the pivot's y (in the frame), the longest tines, and its settings now */
  lever?: { frame: Pose; side: number; stockX: number; edge: number; minD: number; pivotY: number; maxTine: number; leverOffset: number; springLength: number; edited: boolean;
    /** one of a three-way's two levers (threeWayLevers 2): which, its hand edits its own (Trackwork.throw's each) */
    blade?: 'left' | 'right' };
}

/** A built piece: its mesh in the design (for the view) and its STL (in its own frame, to print). */
export interface Piece {
  name: string; color: number; positions: Float32Array; stl: Uint8Array;
  /** its breakaway print supports (the small loose bits printed with it), apart, for the view to show or hide */
  supports?: Float32Array;
  /** (the plate-style blades) the pin it turns on, as assembled, and how far to turn it there to open it (degrees): it goes on open.
   * tilt (blades with a lip over the front): the ends of the plate's front's bottom edge, which goes in first, tilted under the lip */
  turn?: { at: [number, number]; by: number; swing?: number; tilt?: [[number, number], [number, number]] };
  /** (a slider, and its posts' piece) how it slides from as assembled to its other end: along dir (a unit vector) by by (mm) */
  slide?: { dir: [number, number]; by: number };
  /** (a lever) how it swings from as assembled to its other end: about its pivot at, the axis level along axis (a unit vector), by by (degrees, right-handed) */
  hinge?: { at: [number, number, number]; axis: [number, number]; by: number };
  /** (a points set's moving part: blade, slider, lever, spring) its points' key (the Trackwork item's: where their toe is), for the 3D view to throw them by */
  set?: string;
  /** LEGO parts this piece is (a plain straight as LEGO's own track, its ballast as plates): not printed, in the LEGO parts list */
  lego?: LegoPart[];
  /** (track on a grade) how it's lifted in the view: by h at its middle c, rising slope along dir (mm, a unit vector) */
  lift?: Lift;
  /** (a design with raised track) built of track on the baseplate alone: not lifted, whatever raised track runs near it or over it */
  ground?: true;
  /** how far its file's turned from how it lies in the design (degrees, anticlockwise seen from above): a part that fits the print bed only on the slant, its file lying as it prints */
  bedTurn?: number;
  /** (monorail points) where its set is (the toe's pose), which hand, and which moving part it is (the base and the deck: none): geom/monoswitch.ts's pointsMove says how each moves */
  monoPoints?: { P: Pose; hand: 1 | -1; part?: 'slide' | 'wheel' | 'link' | 'lever' | 'linkb' | 'tootha' | 'toothb'; /** the branch in the points' own frame (a right-hand set's), which the second link and the branch's tooth follow */ branch?: Route };
  /** (a monorail beam part) the stretch of its beam it is: the beam (monobuild.ts monoChains' index) and where along it, mm (a loop's: up to twice round) */
  monoBeam?: { chain: number; a: number; b: number };
  /** (a test-print kit's part) its coupon's name, which its own name starts with (buildKit) */
  kit?: string;
  /** (a bought track piece, track only) where a 2 x 2 of studs goes up into it from below: its sleepers' middles and its two ends (half of it in the next piece's end), each square to the track there */
  seats?: Pose[];
  /** (a printed low support under raised track) how high it is at its middle without its studs (mm), and how many whole plates of LEGO are under it: the README tells them apart by it */
  low?: { high: number; plates: number };
}

/** A piece's lift onto its grade: its height at its middle c, and how it rises along dir. */
export interface Lift { h: number; slope: number; dir: [number, number]; c: [number, number] }
/** A box's triangles (corner positions, for the view): w across and l along a pose (its middle), h high from z 0. */
function boxTris(q: Pose, w: number, l: number, h: number): number[] {
  const a = (q[2] * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a);
  const P = (x: number, y: number, z: number) => [q[0] + x * c - y * sn, q[1] + x * sn + y * c, z];
  const v = [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([x, y]) => [P((x * w) / 2, (y * l) / 2, 0), P((x * w) / 2, (y * l) / 2, h)]);
  // (corners: 2k at the bottom, 2k+1 at the top, k round it; the faces outward)
  const quad = (i: number, j: number, k: number, m: number) => [...v[i], ...v[j], ...v[k], ...v[i], ...v[k], ...v[m]];
  return [...quad(0, 6, 4, 2), ...quad(1, 3, 5, 7), ...[0, 1, 2, 3].flatMap((k) => { const n = (k + 1) % 4; return quad(2 * k, 2 * n, 2 * n + 1, 2 * k + 1); })];
}
/** Is a piece of these routes, in a design with raised track (all), on the baseplate? */
const onGround = (rts: Route[], all: Route[]) => all.some((rt) => rt.grade) && rts.length > 0 && !rts.some((rt) => rt.grade);
/** How a piece of these routes (those on a grade) is lifted: its middle's height on the route nearest it, and the rise along the route there. */
function liftOf(rts: Route[], positions: Float32Array): Lift | undefined {
  if (!rts.some((rt) => rt.grade) || !positions.length) return undefined;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < positions.length; i += 3) { x0 = Math.min(x0, positions[i]); x1 = Math.max(x1, positions[i]); y0 = Math.min(y0, positions[i + 1]); y1 = Math.max(y1, positions[i + 1]); }
  const c: [number, number] = [(x0 + x1) / 2, (y0 + y1) / 2];
  let best: Lift | undefined, bd = Infinity;
  for (const rt of rts) {
    const sv = routeSOf(rt, c), p = routePose(rt, sv), d = Math.hypot(p[0] - c[0], p[1] - c[1]), L = routeLength(rt), a = (p[2] * Math.PI) / 180;
    if (d < bd) { bd = d; best = { h: heightAt(rt, sv), slope: L > 0 ? (heightAt(rt, L) - heightAt(rt, 0)) / L : 0, dir: [-Math.sin(a), Math.cos(a)], c }; }
  }
  return best;
}

/** A LEGO part (BrickLink's number and name) and how many. */
export interface LegoPart { part: string; name: string; qty: number; /** where it's bought, if not a LEGO part (BrickLink's wanted list leaves it out) */ shop?: 'bricktracks' }

/** Curves made as track pieces of their own: radius (mm) to each piece's angle: LEGO's R40, BrickTracks' R56 (22.5 degrees, 16 to a circle: their set of 8 is a half circle) and R72 to R120 (11.25, 32 to a circle). */
export const STD_CURVES = new Map<number, number>([[40 * 8, 22.5], [56 * 8, 22.5], [72 * 8, 11.25], [88 * 8, 11.25], [104 * 8, 11.25], [120 * 8, 11.25]]);

/** A plain curve piece that is a bought track piece (or a few of them): LEGO's R40 (53400), or a BrickTracks curve. */
export function stdCurve(radius: number, angle: number): LegoPart[] | undefined {
  const r = [...STD_CURVES.keys()].find((k) => Math.abs(k - radius) < 0.01);
  if (r === undefined) return undefined;
  const step = STD_CURVES.get(r)!, n = Math.round(Math.abs(angle) / step);
  if (n < 1 || Math.abs(Math.abs(angle) - n * step) > 0.01) return undefined;
  return r === 320 ? [{ part: '53400', name: 'Train, Track Plastic Curve (R40)', qty: n }] : [{ part: `BrickTracks R${r / 8}`, name: `BrickTracks R${r / 8} curve (${step}°)`, qty: n, shop: 'bricktracks' }];
}

/** BrickTracks' short straights (their short straight track pack): 1/2, 1/4 and 1/10 of a 16-stud straight. */
export const BT_STRAIGHTS: [number, string, string][] = [[8 * 8, 'BrickTracks S08', 'BrickTracks 1/2 straight (8 studs)'], [4 * 8, 'BrickTracks S04', 'BrickTracks 1/4 straight (4 studs)'], [1.6 * 8, 'BrickTracks S01', 'BrickTracks 1/10 straight (1.6 studs)']];

/** A plain piece of track that is a bought track piece: LEGO's straight (53401), a BrickTracks short straight, LEGO's R40 curve or a BrickTracks curve (legoOnly: LEGO's only). */
export function stdPiece(rt: Route, legoOnly: boolean): LegoPart[] | undefined {
  const sg = rt.segments;
  if (sg.some((g) => g.roll) || rt.extra || rt.hand) return undefined;
  // (BrickTracks' R104B "siding" curve: its short straight, then an R104 curve of 11.25 degrees, either way round)
  if (sg.length === 2 && !legoOnly) {
    const [l, c] = sg[0].kind === 'straight' ? [sg[0], sg[1]] : [sg[1], sg[0]];
    if (l.kind === 'straight' && c.kind === 'arc' && Math.abs(l.length - BT_LEAD) < 0.01 && Math.abs(c.radius - 104 * 8) < 0.01 && Math.abs(Math.abs(c.angle) - 11.25) < 0.01)
      return [{ part: 'BrickTracks R104B', name: 'BrickTracks R104B siding curve (11.25°, in their R104 switch track kit)', qty: 1, shop: 'bricktracks' }];
  }
  if (sg.length !== 1) return undefined;
  if (sg[0].kind === 'straight') {
    const l = sg[0].length;
    if (Math.abs(l - 16 * 8) < 0.01) return [{ part: '53401', name: 'Train, Track Plastic Straight (16 studs)', qty: 1 }];
    const bt = legoOnly ? undefined : BT_STRAIGHTS.find(([len]) => Math.abs(l - len) < 0.01);
    return bt && [{ part: bt[1], name: bt[2], qty: 1, shop: 'bricktracks' }];
  }
  const cv = stdCurve(sg[0].radius, sg[0].angle);
  return cv && (!legoOnly || !cv[0].shop) ? cv : undefined;
}

/** Do any two of these pieces of track cross or run on top of each other (closer than a few studs, away from where they meet end to end)? */
function piecesCross(rts: Route[]): boolean {
  const pts = rts.map((rt) => { const L = routeLength(rt), n = Math.max(2, Math.ceil(L / 4)); return Array.from({ length: n + 1 }, (_, k) => routePose(rt, (L * k) / n)); });
  const ends = rts.map((rt) => [routePose(rt, 0), routePose(rt, routeLength(rt))]);
  // (pieces of one track don't cross each other; where two meet end to end, not near the joint)
  for (let i = 0; i < rts.length; i++) for (let j = i + 1; j < rts.length; j++) {
    if (rts[i].id === rts[j].id) continue;
    const joints = ends[i].filter((e) => ends[j].some((f) => Math.hypot(e[0] - f[0], e[1] - f[1]) < 1));
    for (const p of pts[i]) {
      if (joints.some((e) => Math.hypot(e[0] - p[0], e[1] - p[1]) < 36)) continue;
      if (pts[j].some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 24)) return true;
    }
  }
  return false;
}

/** BrickTracks' own ballast for one of their curves (R56 to R120), and the buddy layer under it: for a flat underside (theirs rests on the studs, not gripping them). */
export function brickTracksBallast(curve: LegoPart[], ballast: string | undefined): LegoPart[] {
  const r = curve[0].part.replace(/^BrickTracks /, ''), qty = curve[0].qty, step = STD_CURVES.get(+r.slice(1) * 8) ?? 11.25;
  return [{ part: `BrickTracks ${r} ballast`, name: `BrickTracks ${r} ballast (${step}°)`, qty, shop: 'bricktracks' },
    ...(ballast === 'buddy' ? [{ part: `BrickTracks ${r} buddy`, name: `BrickTracks ${r} ballast buddy (${step}°)`, qty, shop: 'bricktracks' as const }] : [])];
}

/** The LEGO parts for a plain 16-stud straight: LEGO's track, and under it the ballast's layers as plates (10 studs wide, and 12 more for the buddy layer). */
export function legoStraight(ballast: string | undefined): LegoPart[] {
  const out: LegoPart[] = [{ part: '53401', name: 'Train, Track Plastic Straight (16 studs)', qty: 1 }];
  if (ballast === 'ballast' || ballast === 'buddy') out.push({ part: '3027', name: 'Plate 6 x 16', qty: 1 }, { part: '4282', name: 'Plate 2 x 16', qty: 2 });
  if (ballast === 'buddy') out.push({ part: '3027', name: 'Plate 6 x 16', qty: 2 });
  return out;
}

/** The LEGO parts of all the pieces, added up. */
export function legoParts(pieces: { lego?: LegoPart[] }[]): LegoPart[] {
  const m = new Map<string, LegoPart>();
  for (const p of pieces) for (const l of p.lego ?? []) { const e = m.get(l.part); if (e) e.qty += l.qty; else m.set(l.part, { ...l }); }
  return [...m.values()].sort((a, b) => b.qty - a.qty);
}

/** The printed track's colour in the 3D view. */
const TRACK_COLOR = 0x6f7780;
/** Bought track's colours in the 3D view: LEGO's green, BrickTracks' purple (clear of the printed grey and the moving parts' blue, orange and gold). */
export const LEGO_COLOR = 0x4caf50, BRICKTRACKS_COLOR = 0xa070d8;
/** A bought piece's colour: BrickTracks' if any of it is theirs, else LEGO's. */
export const boughtColor = (parts: LegoPart[]) => (parts.some((p) => p.shop === 'bricktracks') ? BRICKTRACKS_COLOR : LEGO_COLOR);

// Pieces built before, by what they were built from: an edit rebuilds only
// the pieces it changes (the worker keeps this between builds).
// (Solids, each owned by its entry and deleted with it: solidcache.ts.)
const solids = new SolidCache(120);
/** The build's settings (every option, the gauge), under which every piece built before is kept: a piece's key need
 * not name each setting it's built with (Axle length, Tongues on were missed: a change to one kept the parts as they were). */
let settingsKey = '';
/** now: its solids are all used at once (solidcache.ts get) */
const cached = <T>(key0: string, f: () => T, now = false): T => solids.get(settingsKey + key0, f, now);
// Parts built before as plain data (baked: their meshes and STLs, not
// solids in the kernel): the tiles, sections and moving parts, kept up to
// DATA_BUDGET bytes of them (the solids' cache above keeps 120 at most, a
// yard's moving parts alone are more), all of them while a build that's
// been shared out (parallel.ts) waits on its jobs.
const data = new Map<string, { v: unknown; bytes: number }>();
const DATA_BUDGET = 1.5e9;
let dataBytes = 0, holdData = 0;
const bytesOf = (v: unknown): number => (ArrayBuffer.isView(v) ? v.byteLength : Array.isArray(v) ? v.reduce((t: number, x) => t + bytesOf(x), 0)
  : v && typeof v === 'object' ? Object.values(v).reduce((t: number, x) => t + bytesOf(x), 0) : 8);
function putData(key0: string, v: unknown) {
  const key = settingsKey + key0, old = data.get(key);
  if (old) { dataBytes -= old.bytes; data.delete(key); }
  const bytes = bytesOf(v);
  data.set(key, { v, bytes }); dataBytes += bytes;
  trimData();
}
function trimData() {
  if (!holdData) while (dataBytes > DATA_BUDGET && data.size > 1) { const [k, e] = data.entries().next().value!; data.delete(k); dataBytes -= e.bytes; }
}
function cachedData<T>(key: string, f: () => T): T {
  const e = data.get(settingsKey + key);
  if (e) { data.delete(settingsKey + key); data.set(settingsKey + key, e); return e.v as T; }
  const v = f();
  putData(key, v);
  return v;
}
const stlOf = new WeakMap<Man, { stl: Uint8Array; turn: number }>();
/** A mesh's triangles as a flat list of their corners' positions (for the view). */
function meshPositions(wm: { triVerts: Uint32Array; vertProperties: Float32Array; numProp: number }) {
  const tv = wm.triVerts, vp = wm.vertProperties, np = wm.numProp, out = new Float32Array(tv.length * 3);
  for (let i = 0, o = 0; i < tv.length; i++, o += 3) { const b = tv[i] * np; out[o] = vp[b]; out[o + 1] = vp[b + 1]; out[o + 2] = vp[b + 2]; }
  return out;
}
/** Forget the pieces built before (tests: each design's solids let go after it, arena() in kernel.ts, and nothing kept that points at them). */
export function clearBuildCache() { clearSolids(); data.clear(); dataBytes = 0; clearMonoCache(); }

/**
 * A big build's heavy jobs that don't depend on each other (the tiles of a
 * piece built in tiles, the sections of one in sections): each made from
 * plain data in the design, and giving plain data (baked parts), so other
 * workers, each with its own kernel, can build them at once (parallel.ts).
 * key: the build cache's key for it; cost: a guess at how long it takes, to
 * start the longest first; run: build it.
 */
export interface BuildJob { key: string; cost: number; run: () => unknown }
const PLANNED = { planned: true };
const TILE_OVER = 8000; // mm of track: more, and a piece that needs cutting is built in tiles
/**
 * The jobs a build of the design has that aren't in the cache already (none
 * where it has nothing to share out). Works it out as far as the jobs, no
 * further: the trackwork, the points' parts (as solids not yet worked out)
 * and the cuts; their run()s build them in this worker's kernel.
 */
/** Thrown from early by a build that only wanted the plan's trackwork (the 3D view hidden, or Auto off): the build stops there. */
export const PLAN_ONLY = { planOnly: true };
/**
 * Whether a build of the design may have jobs worth sharing out: one built in tiles (8 m of track or more), or in
 * sections (long track cut into track pieces, the setting or its default) with 2 m or more. Known at once, before
 * anything's worked out, so the helpers can be started while the plan is. (It went by the design's own setting only: a
 * design left at the default, track pieces, was never shared out under 8 m.)
 */
const SECTIONS_OVER = 2000;
export function mayHaveJobs(design: Design): boolean {
  // (a test-print kit: small coupons, each its own build, nothing to share out)
  if (design.kit?.length) return false;
  const d = expandStretches(upgradeDesign(design)).design;
  // (tracks with settings of their own: built in groups, one after another (buildGroups), not shared out)
  if (hasPartOwn(d)) return false;
  const len = toRoutes(d).reduce((t, rt) => t + routeLength(rt), 0);
  return len >= TILE_OVER || ({ ...OPTION_DEFAULTS, ...d.options }.splitTrack === 'lengths' && len >= SECTIONS_OVER);
}
export function buildJobs(w: Wasm, design: Design, early?: (overlay: unknown) => void): BuildJob[] {
  const jobs: BuildJob[] = [];
  // (only a design built in tiles or in sections has any)
  if (!mayHaveJobs(design)) return jobs;
  try { buildDesign(w, design, undefined, early, { plan: jobs }); } catch (e) { if (e === PLAN_ONLY) throw e; if (e !== PLANNED) return []; }
  return jobs;
}
/** A job's result, built elsewhere (buildJobs): kept for the build, which then finds it done. */
export function jobDone(key: string, part: unknown) { putData(key, part); }
/** While a build's jobs are built elsewhere (on), all their results kept, past the cache's budget; then (off) back to it. */
export function holdJobs(on: boolean) { holdData = Math.max(0, holdData + (on ? 1 : -1)); trimData(); }

/**
 * Routes drawn the wrong way round for points: the solver finds points where
 * a route starts on another heading the same way (a split) or ends on one
 * arriving the way it runs (a merge), and where two routes start (or end)
 * together heading the same way (a wye). Each place a route's end meets
 * another track along it, or another route's end with both leaving the same
 * way, says whether the two run the same way round or not; the routes are
 * turned round to agree everywhere (a crossover between two tracks drawn
 * opposite ways turns one of the tracks, not just the crossover), turning as
 * few as can be and the tracks others branch off least of all, and making
 * splits rather than merges where it's all the same. (Everything else goes
 * by where things are, not which way a route runs.)
 */
export function orient(routes: Route[]): Route[] {
  const n = routes.length, ends = routes.map((rt) => [rt.start, routePose(rt, routeLength(rt))] as [Pose, Pose]);
  const dAng = (a: number, b: number) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);
  // (each contact: routes i and j, whether one must be turned for them to agree, and the end of j it's at)
  const links: { i: number; j: number; flip: boolean }[] = [], host = new Array(n).fill(0), endsAt: { j: number; e: number; i: number; kind: 'along' | 'ends' }[] = [];
  for (let j = 0; j < n; j++) for (const e of [0, 1]) {
    const q = ends[j][e], leave = e === 0 ? q[2] : q[2] + 180; // (the way the route leaves the contact)
    for (let i = 0; i < n; i++) {
      if (i === j || Math.abs(routeLat(routes[i], [q[0], q[1]])) > 0.01) continue;
      const sa = routeSOf(routes[i], [q[0], q[1]]), pa = routePose(routes[i], sa), L = routeLength(routes[i]);
      if (Math.hypot(pa[0] - q[0], pa[1] - q[1]) > 0.01) continue;
      if (sa >= 1 && sa <= L - 1) {
        // (along i: points when j starts heading i's way, or ends arriving its way: either way, heading i's way)
        const d = dAng(pa[2], q[2]);
        if (d > 0.5 && d < 179.5) continue; // (a crossing)
        links.push({ i, j, flip: d > 0.5 }); host[i]++; endsAt.push({ j, e, i, kind: 'along' });
      } else if (i < j && (sa < 1e-3 || sa > L - 1e-3)) {
        // (end to end: a wye when both leave the same way (both starts, or both ends); else a join, which says nothing)
        const ei = sa < 1e-3 ? 0 : 1, li = ei === 0 ? pa[2] : pa[2] + 180;
        if (dAng(li, leave) > 0.5) continue;
        links.push({ i, j, flip: ei !== e }); endsAt.push({ j, e, i, kind: 'ends' });
      }
    }
  }
  // two-colour each group of linked routes (turned or not), the cheaper way round
  const turn = new Array<boolean | undefined>(n).fill(undefined);
  for (let r0 = 0; r0 < n; r0++) {
    if (turn[r0] !== undefined) continue;
    const comp: number[] = [r0], col = new Map<number, boolean>([[r0, false]]);
    for (let k = 0; k < comp.length; k++) {
      const r = comp[k];
      for (const l of links) {
        const o = l.i === r ? l.j : l.j === r ? l.i : -1;
        if (o < 0 || col.has(o)) continue;
        col.set(o, col.get(r)! !== l.flip); comp.push(o);
      }
    }
    // (cost: each route turned, the tracks others branch off dearly; merges a little, for splits where it's all the same)
    const cost = (inv: boolean) => {
      const t = (r: number) => col.get(r)! !== inv;
      let c = comp.reduce((a, r) => a + (t(r) ? 1 + 10 * host[r] : 0), 0);
      for (const x of endsAt) if (col.has(x.j) && (x.e === 1) !== t(x.j)) c += 0.5;
      return c;
    };
    const inv = cost(true) < cost(false);
    for (const r of comp) turn[r] = col.get(r)! !== inv;
  }
  return routes.map((rt, k) => (turn[k] ? reversedRoute(rt) : rt));
}

/**
 * The ends of the routes rts (as indices among them, "k:start" / "k:end")
 * left on other track by points taken out (dropped splits of routes): no
 * connector there, the rails run on to it, as at points. (By where they
 * are: rts may be the routes cropped, or cut in pieces.)
 */
export function droppedInner(routes: Route[], dropped: Split[], rts: Route[], more: Iterable<string> = []) {
  const ends = dropped.flatMap((sp) => {
    const [i, j] = sp.routes, toeS = sp.merge ? sp.spans[0][1] : sp.spans[0][0];
    if (toeS < 0.6 || toeS > routeLength(routes[i]) - 0.6) return []; // (at the main route's end too: both ends have connectors)
    const e = sp.merge ? routePose(routes[j], routeLength(routes[j])) : routes[j].start;
    return [[e[0], e[1]] as [number, number]];
  });
  const out = new Set<string>(more), at = (q: Pose) => ends.some((e) => Math.hypot(e[0] - q[0], e[1] - q[1]) < 0.01);
  rts.forEach((rt, k) => { if (at(rt.start)) out.add(`${k}:start`); if (at(routePose(rt, routeLength(rt)))) out.add(`${k}:end`); });
  return out;
}

/**
 * Banked curves can't have switches or crossings on them (their points and
 * frogs are built level): a banked route that another track comes within a
 * sleeper's length of (centre line to centre line), where it's banked, is
 * built level, with a warning.
 */
export function levelBankedNearOthers(routes: Route[], near: number): { routes: Route[]; warnings: string[] } {
  const warnings: string[] = [];
  const out = routes.map((rt, i) => {
    if (!hasRoll(rt)) return rt;
    const L = routeLength(rt), n = Math.max(1, Math.ceil(L / 4));
    for (let k = 0; k <= n; k++) {
      const sAt = (L * k) / n;
      if (Math.abs(routeRoll(rt, sAt)) < 1e-9) continue;
      const p = routePose(rt, sAt);
      if (!routes.some((r2, j) => j !== i && Math.abs(routeLat(r2, [p[0], p[1]])) < near)) continue;
      warnings.push(`the bank on ${rt.id.replace(/~\d+$/, '')} is left out: another track comes within a sleeper's length of it where it's banked, at ${(p[0] / 8).toFixed(1)}, ${(p[1] / 8).toFixed(1)} (studs); a banked curve can't have switches or crossings on it`);
      return { ...rt, segments: rt.segments.map(({ roll: _roll, ...sg }) => sg) };
    }
    return rt;
  });
  return { routes: out, warnings };
}

/**
 * Build a design: its train track (buildTrain), and its monorail routes
 * (monobuild.ts) beside it. A design with no monorail is built just as
 * buildTrain builds it.
 */
/** progress: what it's doing now (for the 3D view's status while it builds). */
/**
 * Every part's name its own: a part's name is its file's (exports.ts), and two of a name would be one file in the zip.
 * (The parts are numbered so that they are; whatever still isn't, a later one of a name is told apart by -2, -3.)
 */
export function uniqueNames<T extends { name: string }>(pieces: T[]): T[] {
  const taken = new Set<string>();
  return pieces.map((p) => {
    let name = p.name;
    for (let k = 2; taken.has(name); k++) name = `${p.name}-${k}`;
    taken.add(name);
    return name === p.name ? p : { ...p, name };
  });
}
/** opts.plan: only list the jobs it'd do (buildJobs), stopping there. */
/** opts.planOnly: only the plan's trackwork (the 3D view hidden, or Auto off): sent to early, then PLAN_ONLY thrown, nothing built. */
/** opts.mark: (a test-print kit's coupon) its number, marked on its track parts as ribs (marked); markBoth: on both its sides. */
export interface BuildOpts { plan?: BuildJob[]; planOnly?: boolean; mark?: number; /** the ribs on both its sides (KitPart.markBoth) */ markBoth?: boolean }
export function buildDesign(w: Wasm, design: Design, report: (what: string, frac: number) => void = () => {}, early?: (overlay: unknown) => void, opts: BuildOpts = {}) {
  // (the build owns the solids it makes, and deletes them as it ends: solidcache.ts; a plan's are kept for its jobs)
  const run = () => buildScope(() => buildAll(w, design, report, early, opts), !!opts.plan);
  try { return run(); } catch (err) {
    // (a solid used after it was deleted, which no build should do: built again from nothing rather than fail)
    if (!(err instanceof Error) || !/deleted object/i.test(err.message)) throw err;
    clearSolids();
    return run();
  }
}
/** The most track a design may have, studs (240 m: a hall's worth; a figure typed with too many noughts is turned away, not built for hours). */
export const MAX_TRACK_STUDS = 30000;
/**
 * What can't be built at all, said plainly before anything's worked out (undefined: nothing): more track than
 * MAX_TRACK_STUDS; a route that lies along itself (a flat curve of more than a full turn); a route that lies wholly on
 * another (the same route drawn twice); a table that's no shape. Each ran the kernel out of memory, never ended or failed outright. Track at another height
 * (a helix's turns, a bridge) is not on top of what's under it; monorail routes aren't looked at.
 */
export function unbuildable(design: Design): string | undefined {
  // (a table that's no shape at all: reading its outline failed the build outright)
  const noTable = (design.tables ?? []).findIndex((t) => !tableOf(t));
  if (noTable >= 0) return `table ${noTable + 1}${design.tables![noTable]?.name ? ` (${design.tables![noTable].name})` : ''} isn't a rectangle, a ring section or an outline: delete it and draw it again`;
  const rts = toRoutes(design), idx = design.routes.map((r, i) => i).filter((i) => !isMono(design.routes[i]) && rts[i]?.segments.length);
  const total = idx.reduce((t, i) => t + routeLength(rts[i]), 0) / 8;
  if (total > MAX_TRACK_STUDS) return `${Math.round(total)} studs of track is more than can be built (${MAX_TRACK_STUDS} at most): check the lengths typed in`;
  // (every route's centre line every 8 mm, by where it is, in 4 mm squares: two samples in one place heading the same
  // way (or back along it) at the same height are one track on another)
  const STEP = 8, CELL = 4, grid = new Map<string, { i: number; s: number; x: number; y: number; h: number; z: number }[]>();
  const samples = idx.map((i) => {
    const L = routeLength(rts[i]), out: { i: number; s: number; x: number; y: number; h: number; z: number }[] = [];
    for (let sv = 0; sv <= L; sv += STEP) { const q = routePose(rts[i], sv); out.push({ i, s: sv, x: q[0], y: q[1], h: q[2], z: gradeAt(design.routes[i], L, sv) }); }
    return out;
  });
  for (const list of samples) for (const q of list) { const k = `${Math.floor(q.x / CELL)},${Math.floor(q.y / CELL)}`, at = grid.get(k); if (at) at.push(q); else grid.set(k, [q]); }
  const turn = (a: number, b: number) => { const d = Math.abs(((a - b) % 180 + 180) % 180); return Math.min(d, 180 - d); };
  /** the samples of route j lying on q (not q's own neighbours along its route) */
  const on = (q: (typeof samples)[number][number], j: number) => {
    const ci = Math.floor(q.x / CELL), cj = Math.floor(q.y / CELL);
    for (let a = ci - 2; a <= ci + 2; a++) for (let b = cj - 2; b <= cj + 2; b++) for (const o of grid.get(`${a},${b}`) ?? [])
      if (o.i === j && (o.i !== q.i || Math.abs(o.s - q.s) > 64) && Math.hypot(o.x - q.x, o.y - q.y) < STEP / 2 + 0.5 && turn(o.h, q.h) < 1 && Math.abs(o.z - q.z) < GRADE_APART) return true;
    return false;
  };
  const name = (i: number) => design.routes[i].name || `route ${i + 1}`;
  for (let a = 0; a < idx.length; a++) {
    const mine = samples[a];
    // (along itself: 8 studs of it or more)
    if (mine.filter((q) => on(q, idx[a])).length * STEP >= 64) return `${name(idx[a])} runs along itself (a curve of more than a full turn, or drawn back over its own track): shorten it, or give it a height so it climbs over`;
    for (let b = 0; b < idx.length; b++) {
      if (b === a || mine.length < 2 || samples[b].length < mine.length || (samples[b].length === mine.length && b < a)) continue;
      // (a narrower track up a wider one's middle isn't the same track twice: the narrow gauge of a dual-gauge track, drawn as a route of its own)
      if (routeGaugeStuds(design, design.routes[idx[a]]) !== routeGaugeStuds(design, design.routes[idx[b]])) continue;
      if (mine.every((q) => on(q, idx[b]))) return `${name(idx[a])} lies on top of ${name(idx[b])} (the same track drawn twice): delete one of them`;
    }
  }
  return undefined;
}
/**
 * A test-print kit (Design.kit): each coupon's routes built as a design of their own, with the design's settings and
 * the coupon's own over them (a ladder of fits side by side, the same points three ways), so every coupon is exactly
 * what the app builds with those settings. Its parts are named after the coupon (their files' names say which is which);
 * routes in no coupon are built together with the design's settings, as ever. One build: the solids are the build's.
 */
function buildKit(w: Wasm, design: Design, report: (what: string, frac: number) => void, early: ((overlay: unknown) => void) | undefined, opts: BuildOpts): ReturnType<typeof buildTrain> {
  const { kit = [], ...plain } = design, t0 = performance.now();
  const taken = new Set(kit.flatMap((k) => k.routes)), has = (rs: Design['routes']) => rs.some((r) => r.segs.length > 0);
  const groups = [...kit.map((k) => ({ k, routes: design.routes.filter((r) => k.routes.includes(r.name)) })), { k: undefined, routes: design.routes.filter((r) => !taken.has(r.name)) }].filter((g) => has(g.routes));
  if (!groups.some((g) => g.k)) return buildAll(w, plain, report, early, opts);
  // (the plan's trackwork: each coupon's as it's worked out, all of them so far sent on)
  const earlies: Record<string, unknown[]>[] = [];
  const merged = () => { const out: Record<string, unknown[]> = {}; for (const e of earlies) for (const [key, v] of Object.entries(e ?? {})) if (Array.isArray(v)) (out[key] ??= []).push(...v); return out; };
  const built: ReturnType<typeof buildTrain>[] = [];
  groups.forEach((g, i) => {
    // (a coupon has no cut paths: they're drawn across the design's own track, not a test print's)
    const sub: Design = { ...plain, routes: g.routes, ...(g.k?.options && { options: { ...plain.options, ...g.k.options } }), ...(g.k && { expert: undefined }) };
    try {
      const r = g.k?.coupon || g.k?.axleBar ? buildCoupon(w, sub, !!g.k.axleBar, (ov) => { earlies[i] = ov as Record<string, unknown[]>; early?.(merged()); }, opts) : buildAll(w, sub, (what, f) => report(g.k ? `${g.k.name}: ${what}` : what, (i + f) / groups.length), (ov) => { earlies[i] = ov as Record<string, unknown[]>; early?.(merged()); }, { ...opts, mark: g.k?.mark, markBoth: g.k?.markBoth });
      built.push(g.k ? { ...r, pieces: r.pieces.map((p) => ({ ...p, name: `${g.k!.name}-${p.name}`, kit: g.k!.name })), info: { ...r.info, warnings: r.info.warnings.map((wn) => `${g.k!.name}: ${wn}`) } } : r);
    } catch (e) { if (e !== PLAN_ONLY) throw e; }
  });
  if (opts.planOnly) throw PLAN_ONLY;
  const pieces = uniqueNames(built.flatMap((r) => r.pieces)), sum = (f: (r: (typeof built)[number]) => number) => built.reduce((t, r) => t + f(r), 0);
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const p of pieces) for (let i = 0; i < p.positions.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p.positions[i + k]); mx[k] = Math.max(mx[k], p.positions[i + k]); }
  return { overlay: merged() as unknown as Overlay, pieces, info: { ms: performance.now() - t0, volume: sum((r) => r.info.volume), size: [0, 1, 2].map((k) => mx[k] - mn[k]),
    crossings: sum((r) => r.info.crossings), checkRails: sum((r) => r.info.checkRails), splits: sum((r) => r.info.splits), switches: sum((r) => r.info.switches), pieces: pieces.length, turned: sum((r) => r.info.turned ?? 0), warnings: built.flatMap((r) => r.info.warnings) } };
}
/**
 * A fit coupon (a kit's part that's no track: KitPart.coupon, geom/coupon.ts): a small plate at the start of each of
 * its routes, lying along it, with the design's stud fit and anti-stud fit (the coupon's own, by then) and its grip;
 * the two fits on its tab. Or (axleBar) the axle-fit bar, geom/axlecoupon.ts, along its route. One part, its file as it prints: studs up. No trackwork on the plan.
 */
function buildCoupon(w: Wasm, design: Design, axleBar: boolean, early: (overlay: unknown) => void, opts: BuildOpts): ReturnType<typeof buildTrain> {
  const overlay: Overlay = { grooves: [], checkRails: [], crossings: [], splits: [], grips: [], items: [], issues: [] };
  early(overlay);
  if (opts.plan) throw PLANNED;
  if (opts.planOnly) throw PLAN_ONLY;
  const t0 = performance.now(), o = { ...OPTION_DEFAULTS, ...design.options }, scad = new Scad(w);
  const baked = arena(w, () => {
    const track = new Track(scad, { ...TRACK_DEFAULTS, gaugeStuds: design.gaugeStuds, studFit: o.studFit, antistudFit: o.antistudFit });
    const local = axleBar ? R(axleCoupon(scad, AXLE_LADDER, AXLE_LADDER.map(couponText)), [0, 0, 90]) : fitCoupon(scad, track, o.grip, [`S${couponText(o.studFit)}`, `A${couponText(o.antistudFit)}`]);
    return toRoutes(design).filter((rt) => rt.segments.length).map((rt) => {
      const m = place(local, routePose(rt, 0));
      return { positions: meshPositions(m.getMesh()), stl: stlBytes(local.getMesh(), true), volume: m.volume(), box: m.boundingBox() };
    });
  }, () => []);
  const pieces: Piece[] = baked.map((b, i) => ({ name: `${axleBar ? 'bar' : 'coupon'}${baked.length > 1 ? i + 1 : ''}`, color: TRACK_COLOR, positions: b.positions, stl: b.stl }));
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const b of baked) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], b.box.min[k]); mx[k] = Math.max(mx[k], b.box.max[k]); }
  return { overlay, pieces,
    info: { ms: performance.now() - t0, volume: baked.reduce((v, b) => v + b.volume, 0), size: [0, 1, 2].map((k) => mx[k] - mn[k]), crossings: 0, checkRails: 0, splits: 0, switches: 0, pieces: pieces.length, turned: 0, warnings: [] } };
}
/** (Cut into print parts: No) A bed no part is too big for: nothing is cut to fit it. */
const UNCUT_BED = 1e6;
/**
 * Cut into print parts: No. The design as it's built then: nothing cut for the bed (a bed nothing is too big for),
 * into track pieces, at baseplate edges or tables' seams, where tracks join in trackwork, or by hand (the routes' hand
 * cuts and the cut paths left out of what's built: the design itself keeps them). All track printed: a bought piece
 * is a cut each end. Every track is one part with whatever its base touches; moving parts and supports are their own
 * as ever.
 */
export function uncutDesign(design: Design): Design {
  const { cutPaths: _paths, ...expert } = design.expert ?? {};
  return { ...design, tables: [],
    routes: design.routes.map((r) => { const { cuts: _cuts, cutsLocked: _locked, ...rest } = r; return rest; }),
    ...(design.expert && { expert }),
    options: { ...design.options, cutParts: 'yes', splitTrack: 'bed', printBedX: UNCUT_BED, printBedY: UNCUT_BED, baseplate: 0, legoTrack: 'print', jointCuts: false, slipCuts: 'none' } };
}
/** (Cut into print parts: No) The design built whole; each part too big for the design's print bed said by name and size, and ringed on the plan. */
function buildUncut(w: Wasm, design: Design, report: (what: string, frac: number) => void, early: ((overlay: unknown) => void) | undefined, opts: BuildOpts): ReturnType<typeof buildWhole> {
  const o = { ...OPTION_DEFAULTS, ...design.options }, X = o.printBedX, Y = o.printBedY;
  const r = buildAll(w, uncutDesign(design), report, early, opts);
  const warnings: string[] = [];
  for (const p of r.pieces) {
    if (p.lego || !p.positions?.length) continue;
    const f = bedFit(p.positions, X, Y, 3);
    if (f.fits) continue;
    const P = p.positions, [a, b] = tightBox(P, 3).size;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < P.length; i += 3) { x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); y0 = Math.min(y0, P[i + 1]); y1 = Math.max(y1, P[i + 1]); }
    const text = `${p.name} is ${a.toFixed(0)} x ${b.toFixed(0)} mm: too big for the ${X} x ${Y} print bed, and it isn't cut (Cut into print parts is No)`;
    warnings.push(text);
    (p as { fits?: boolean }).fits = false;
    r.overlay.issues.push({ at: [(x0 + x1) / 2, (y0 + y1) / 2], r: Math.hypot(x1 - x0, y1 - y0) / 2, text, area: true });
  }
  return warnings.length ? { ...r, info: { ...r.info, warnings: [...r.info.warnings, ...warnings] } } : r;
}
/** (mm3) A bit this small, of a rail or sleeper laid by hand that's mostly in the parts, isn't printed: less than a stud's length of rail (some 280). */
const SCRAP = 200;
/**
 * (expert, stage 4) What of the rails and sleepers laid by hand lies off every part (in plan, outside all their
 * outlines): a part of its own each piece of it, lying on the bed as it prints (Aaron's D4: one that touches nothing
 * prints alone). What lies over a part is that part's already (withFree).
 */
function freeLeftovers<R extends { pieces: Piece[]; info?: { volume?: number; warnings?: string[] }; overlay?: Overlay }>(w: Wasm, design: Design, r: R): R {
  const items = design.expert?.free;
  if (!items?.length || !r?.pieces) return r;
  const scad = new Scad(w), o = { ...OPTION_DEFAULTS, ...design.options };
  arena(w, () => {
    const fs = freeSolids(scad, items, o.sleeperWidthStuds ?? 2), boxOf = (P: Float32Array) => { const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity]; for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 2; k++) { lo[k] = Math.min(lo[k], P[i + k]); hi[k] = Math.max(hi[k], P[i + k]); } return { lo, hi }; };
    // (one laid through a switch's points is in the way of their blades: left as laid, and said. As it joins the parts: not
    // along a running rail's line, where it gives way to that, withFree)
    const lines = scad.extrude(railLines(scad, toRoutes(design), ((design.gaugeStuds + 1) * STUD) / 2), 200).translate([0, 0, -50]);
    for (const { at, text } of freeInPoints(w, r.pieces, items.map((f, k) => ({ kind: f.kind, solid: scad.difference(fs[k].merge, [lines]) })))) {
      if (r.info?.warnings?.includes(text)) continue;
      r.info?.warnings?.push(text);
      r.overlay?.issues.push({ at, r: 48, text });
    }
    const track = new Track(scad, { ...TRACK_DEFAULTS, gaugeStuds: design.gaugeStuds, studFit: o.studFit, antistudFit: o.antistudFit });
    // (the ballast printed apart has a seat for it, not it: a bit over the ballast alone prints on its own and lies in that)
    const apart = o.trackBallast === 'apart' && o.ballast !== 'none';
    const parts = r.pieces.filter((p) => !p.lego && p.positions.length && !(apart && /-ballast\d*$/.test(p.name))).map((p) => ({ p, box: boxOf(p.positions) }));
    for (const f of fs) {
      const fb = f.whole.boundingBox(), over = parts.filter((q) => q.box.hi[0] > fb.min[0] && q.box.lo[0] < fb.max[0] && q.box.hi[1] > fb.min[1] && q.box.lo[1] < fb.max[1]);
      const outlines = over.flatMap((q) => {
        const P = q.p.positions, mesh = new w.Mesh({ numProp: 3, vertProperties: new Float32Array(P), triVerts: new Uint32Array(P.length / 3).map((_, i) => i) });
        mesh.merge();
        const m = new w.Manifold(mesh);
        return m.status() === 'NoError' ? [m.project()] : [];
      });
      const rest = outlines.length ? scad.difference(f.whole, [scad.extrude(w.CrossSection.union(outlines), 200).translate([0, 0, -50])]) : f.whole;
      // (and what's left of one beside a joint, a strip by a rail's tongue or the width of a cut, is no part: left out)
      const all = f.whole.volume(), bits = rest.decompose().filter((m) => m.volume() > SCRAP || (m.volume() > 1 && m.volume() > 0.9 * all));
      bits.forEach((bit, k) => {
        // (track alone: on the baseplate, whose studs it goes down over. It was solid there, 32 mm3 of it in each stud's place)
        const m = o.ballast === 'none' ? onStuds(scad, track, bit, f.kind, r.overlay?.cutting?.grid ?? [0, 0, 0], o.grip) : bit;
        const lo = m.boundingBox().min[2], local = m.translate([0, 0, -lo]);
        r.pieces.push({ name: `free-${f.id}${bits.length > 1 ? `-${k + 1}` : ''}`, color: TRACK_COLOR, positions: meshPositions(m.getMesh()), stl: stlBytes(local.getMesh(), true) });
        if (r.info && typeof r.info.volume === 'number') r.info.volume += m.volume();
      });
    }
  }, () => []);
  return r;
}
function buildAll(w: Wasm, design: Design, report: (what: string, frac: number) => void, early: ((overlay: unknown) => void) | undefined, opts: BuildOpts): ReturnType<typeof buildWhole> {
  return freeLeftovers(w, design, buildAll0(w, design, report, early, opts));
}
function buildAll0(w: Wasm, design: Design, report: (what: string, frac: number) => void, early: ((overlay: unknown) => void) | undefined, opts: BuildOpts): ReturnType<typeof buildWhole> {
  design = upgradeDesign(design);
  if (design.options?.cutParts === 'no') return buildUncut(w, design, report, early, opts);
  // (expert: a stretch of a track with settings of its own is a track of its own for the build (stretches.ts); what the
  // build says by track, the plan's trackwork, said of the design's own tracks again)
  const st = expandStretches(design);
  if (st.design === design) return buildWhole(w, design, report, early, opts);
  const back = <T,>(ov: T): T => { const v = ov as unknown as Overlay; return (v?.items ? { ...v, items: v.items.map((it) => (it.routes?.some((id) => st.names.has(id)) ? { ...it, routes: it.routes.map((id) => st.names.get(id) ?? id) } : it)) } : v) as unknown as T; };
  const r = buildWhole(w, st.design, report, early && ((ov) => early(back(ov))), opts);
  return { ...r, overlay: back(r.overlay) };
}
function buildWhole(w: Wasm, design: Design, report: (what: string, frac: number) => void, early: ((overlay: unknown) => void) | undefined, opts: BuildOpts) {
  { const why = unbuildable(design); if (why) throw new Error(why); }
  if (design.kit?.length) return buildKit(w, design, report, early, opts);
  // (a kit coupon's number is on its parts: kept apart from the same parts without it)
  settingsKey = keyOfSettings(design, opts);
  if (!design.routes.some((r) => isMono(r) && r.segs.length > 0)) return trainBuild(w, design, report, early, opts);
  const t0 = performance.now();
  const trainD: Design = { ...design, routes: design.routes.filter((r) => !isMono(r)) };
  const hasTrain = trainD.routes.some((r) => r.segs.length > 0);
  const monoRoutes = toRoutes({ ...design, routes: design.routes.filter((r) => isMono(r) && r.segs.length > 0) });
  const o = { ...OPTION_DEFAULTS, ...design.options };
  // (the monorail's points, for the plan: sent with the train's trackwork, worked out first (no parts built), so the
  // plan has them as soon as the train's trackwork is ready)
  const mp = early || opts.planOnly ? buildMonorail(w, monoRoutes, o, design.name, undefined, undefined, true) : undefined;
  const withMono = (ov: unknown) => { const v = ov as Overlay; early?.({ ...v, splits: [...v.splits, ...(mp?.splits ?? [])], monoPoints: mp?.splits ?? [], issues: [...v.issues, ...(mp?.issues ?? [])] }); };
  if (opts.plan) { if (hasTrain) trainBuild(w, trainD, report, withMono, opts); throw PLANNED; }
  const share = hasTrain ? 0.7 : 0;
  const tr = hasTrain ? trainBuild(w, trainD, (what, f) => report(what, f * share), withMono, opts) : undefined;
  const overlay = tr?.overlay ?? { grooves: [], checkRails: [], crossings: [], splits: [], grips: [], items: [], issues: [] };
  if (!tr) { withMono(overlay); if (opts.planOnly) throw PLAN_ONLY; }
  let top = 0;
  for (const p of tr?.pieces ?? []) for (let i = 2; i < p.positions.length; i += 3) top = Math.max(top, p.positions[i]);
  // (the widest train track's, mixed gauges)
  const sleeperLen = (Math.max(...trainD.routes.map((r) => routeGaugeStuds(trainD, r)), design.gaugeStuds) + 1) * 8 + 24, half = (o.ballast === 'buddy' ? sleeperLen + 32 : o.ballast === 'ballast' ? sleeperLen + 16 : sleeperLen) / 2;
  const mr = buildMonorail(w, monoRoutes, o, design.name, hasTrain ? { routes: toRoutes(trainD).filter((r) => r.segments.length), half, top } : undefined, (what) => report(what, share + (1 - share) * 0.5));
  overlay.splits.push(...mr.splits);
  (overlay as { monoPoints?: [number, number][] }).monoPoints = mr.splits;
  overlay.issues.push(...mr.issues);
  const pieces = uniqueNames([...(tr?.pieces ?? []), ...mr.pieces]);
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const p of pieces) for (let i = 0; i < p.positions.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p.positions[i + k]); mx[k] = Math.max(mx[k], p.positions[i + k]); }
  const ti = tr?.info;
  const info = {
    ms: performance.now() - t0, volume: (ti?.volume ?? 0) + mr.volume, size: [0, 1, 2].map((k) => mx[k] - mn[k]),
    crossings: ti?.crossings ?? 0, checkRails: ti?.checkRails ?? 0, splits: (ti?.splits ?? 0) + mr.splits.length,
    switches: (ti?.switches ?? 0) + mr.splits.length, pieces: pieces.length, turned: ti?.turned ?? 0, warnings: [...(ti?.warnings ?? []), ...mr.warnings],
  };
  return { overlay, pieces, info };
}

/** The build's settings key (settingsKey): every option, the gauge, a kit coupon's number. */
const keyOfSettings = (design: Design, opts: BuildOpts) => `${JSON.stringify([{ ...OPTION_DEFAULTS, ...design.options }, design.gaugeStuds])}${opts.mark ? `#${opts.mark}${opts.markBoth ? 'b' : ''}` : ''}|`;
/** The train track's build: in one go, as ever, or (tracks with part settings of their own) in groups. */
function trainBuild(w: Wasm, design: Design, report: (what: string, frac: number) => void, early: ((overlay: unknown) => void) | undefined, opts: BuildOpts): ReturnType<typeof buildTrain> {
  return hasPartOwn(design) ? buildGroups(w, design, report, early, opts) : buildTrain(w, design, report, early, opts);
}
/**
 * (expert) Tracks with settings of their own (DRoute.own): the tracks that come out with the same settings built
 * together, each group as a design of its own with its settings (overrides.ts partGroups: tracks that are one part
 * are in one group), as a test-print kit's coupons are. Each group's settings are its cache's key, so a track's own
 * setting changed rebuilds its group's pieces only. A cut path goes with the groups whose tracks it's drawn by.
 * (Tracks in two groups aren't checked against each other for running over each other: they're never one part.)
 */
function buildGroups(w: Wasm, design: Design, report: (what: string, frac: number) => void, early: ((overlay: unknown) => void) | undefined, opts: BuildOpts): ReturnType<typeof buildTrain> {
  // (shared out to helpers, a job's results would be kept under the wrong group's settings: built here; mayHaveJobs says none)
  if (opts.plan) throw PLANNED;
  const t0 = performance.now(), pg = partGroups(design), rts = toRoutes(design);
  // (each track where the whole design's build has it, its joints met (route/meet.ts) with all the design's tracks: met
  // again within its group alone, a track joined to another group's came out a hair from where that group has it)
  const metD = pg.groups.length > 1 ? solveTrackwork(w, design, { ...OPTION_DEFAULTS, ...design.options }, () => {}).metDesign : design;
  const paths = design.expert?.cutPaths ?? [], near = paths.map((p) => pathTracks(p.pts, rts));
  const earlies: Record<string, unknown>[] = [];
  const merged = () => {
    const out: Record<string, unknown> = {};
    for (const e of earlies) for (const [key, v] of Object.entries(e ?? {})) {
      if (Array.isArray(v)) out[key] = [...((out[key] as unknown[] | undefined) ?? []), ...v];
      // (the stud grid and the keep-outs for cut paths: the grid is the design's, the keep-outs every group's)
      else if (key === 'cutting' && v) { const c = v as NonNullable<Overlay['cutting']>, was = out.cutting as Overlay['cutting']; out.cutting = was ? { ...was, no: { blades: [...was.no.blades, ...c.no.blades], frogs: [...was.no.frogs, ...c.no.frogs] } } : c; }
      else if (!(key in out)) out[key] = v;
    }
    return out;
  };
  const built: ReturnType<typeof buildTrain>[] = [];
  pg.groups.forEach((g, i) => {
    const mine = paths.filter((_, k) => near[k].some((r) => g.routes.includes(r)) || (i === 0 && !near[k].length));
    // (what else is between tracks goes by their names, with every group: the sleepers they share, the pairs that run close on purpose)
    const { cutPaths: _cp, apart: _ap, ...between } = design.expert ?? {}, exp = { ...between, ...(mine.length && { cutPaths: mine }) };
    const sub: Design = { ...design, routes: g.routes.map((r) => withoutPartOwn(metD.routes[r])), options: g.options, ...(design.expert && { expert: Object.keys(exp).length ? exp : undefined }) };
    settingsKey = keyOfSettings(sub, opts);
    meetOff = metD !== design;
    try {
      built.push(buildTrain(w, sub, (what, f) => report(what, (i + f) / pg.groups.length), (ov) => { earlies[i] = ov as Record<string, unknown>; early?.(merged()); }, opts));
    } catch (e) { if (e !== PLAN_ONLY) throw e; } finally { meetOff = false; }
  });
  settingsKey = keyOfSettings(design, opts);
  if (opts.planOnly) throw PLAN_ONLY;
  // (each group's parts are numbered from 1: a later group's numbered on from the earlier ones', track5 after track4)
  const top = new Map<string, number>();
  const renumbered = built.map((r) => {
    const out = r.pieces.map((p) => { const m = /^(.*?)(\d+)$/.exec(p.name); return m && top.has(m[1]) ? { ...p, name: `${m[1]}${Number(m[2]) + top.get(m[1])!}` } : p; });
    for (const p of out) { const m = /^(.*?)(\d+)$/.exec(p.name); if (m) top.set(m[1], Math.max(top.get(m[1]) ?? 0, Number(m[2]))); }
    return out;
  });
  const pieces = uniqueNames(renumbered.flat()), sum = (f: (r: (typeof built)[number]) => number) => built.reduce((t, r) => t + f(r), 0);
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const p of pieces) for (let i = 0; i < p.positions.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p.positions[i + k]); mx[k] = Math.max(mx[k], p.positions[i + k]); }
  earlies.length = 0; built.forEach((r, i) => { earlies[i] = r.overlay as unknown as Record<string, unknown>; });
  return { overlay: merged() as unknown as Overlay, pieces, info: { ms: performance.now() - t0, volume: sum((r) => r.info.volume), size: [0, 1, 2].map((k) => mx[k] - mn[k]),
    crossings: sum((r) => r.info.crossings), checkRails: sum((r) => r.info.checkRails), splits: sum((r) => r.info.splits), switches: sum((r) => r.info.switches), pieces: pieces.length, turned: sum((r) => r.info.turned ?? 0),
    warnings: [...new Set([...pg.warnings, ...built.flatMap((r) => r.info.warnings)])] } };
}
/** The train track's build: all of a design's routes (as buildDesign passes them, the train routes only). */
function buildTrain(w: Wasm, design: Design, report: (what: string, frac: number) => void = () => {}, early?: (overlay: unknown) => void, opts: BuildOpts = {}) {
  // (raised track's pillars under it where the build put it: the design as met (route/meet.ts), as the build read it)
  const { met, ...res } = buildLevel(w, design, report, early, opts);
  return graded(w, met, res);
}

/** A train route's height (mm) at arc length s: from its start height to its end height, an even grade (Height, End height on its card, plates). */
export function gradeAt(r: Design['routes'][number], L: number, s: number): number {
  const h0 = (r.monoHeight ?? 0) * 3.2, h1 = (r.monoHeightEnd ?? r.monoHeight ?? 0) * 3.2;
  return L > 0 ? h0 + ((h1 - h0) * Math.min(L, Math.max(0, s))) / L : h0;
}
/** (mm) A LEGO stack under raised track this far off the track's height there, or less, does: a piece on it lies as good as even. Further off, a low support printed at the height takes its place (geom/lowsupport.ts). */
const STACK_OFF = 0.5;
/** A train route's grade, % (its rise over its length). */
export function gradeOf(r: Design['routes'][number]): number {
  const rt = toRoutes({ version: 1, gaugeStuds: 4, routes: [r] })[0], L = rt ? routeLength(rt) : 0;
  return L > 0 ? (Math.abs(gradeAt(r, L, L) - gradeAt(r, L, 0)) / L) * 100 : 0;
}

/**
 * Train track up off the baseplate, level or on a grade (routes with a Height, End height on their cards): the pieces are
 * printed level, as ever, and stand on printed supports or LEGO risers (Raised track stands on). In the 3D view each one is lifted to its height and tilted along its track there; the risers, LEGO
 * 2 x 8 bricks and plates under the track every 16 studs from each route's start, are in the parts list (where whole
 * plates don't fit the track's height, a low support printed at it, on the baseplate or on the whole plates under it); a grade
 * steeper than the standard 2.5% (1 plate a 16-stud straight) is a warning.
 */
function graded(w: Wasm, design: Design, res: Omit<ReturnType<typeof buildLevel>, 'met'>): Omit<ReturnType<typeof buildLevel>, 'met'> {
  const raised = design.routes.filter((r) => !isMono(r) && r.segs.length && ((r.monoHeight ?? 0) > 0 || (r.monoHeightEnd ?? 0) > 0));
  if (!raised.length) return res;
  const rts = raised.map((r) => ({ r, rt: toRoutes({ ...design, routes: [r] })[0] })).filter((x) => x.rt);
  const warnings = [...res.info.warnings];
  for (const { r } of rts) {
    const g = gradeOf(r);
    if (g > 4) warnings.push(`${r.name} climbs ${g.toFixed(1)}%: too steep for most LEGO trains (the standard is 2.5%, a plate a 16-stud straight)`);
    else if (g > 2.5 + 1e-6) warnings.push(`${r.name} climbs ${g.toFixed(1)}%: steeper than the standard 2.5% (a plate a 16-stud straight)`);
  }
  if (res.info.crossings > 0) warnings.push('track on a grade is still built as if level where it crosses or meets other track: a crossing over other track at another height isn\'t built as a bridge yet')
  // (the track that lies on the baseplate)
  const ground = design.routes.filter((r) => !isMono(r) && r.segs.length && !raised.includes(r)).map((r) => toRoutes({ ...design, routes: [r] })[0]).filter(Boolean);
  // (each piece: lifted to its height at its middle, and tilted along its track there; printed level, as built. One that
  // track on the baseplate is nearest to stays there: within 40 mm of raised track it went up with it)
  const hAt = (q: [number, number]) => {
    let best: { h: number; slope: number; dir: [number, number] } | undefined, bd = 40;
    for (const { r, rt } of rts) {
      const L = routeLength(rt), sv = routeSOf(rt, q), p = routePose(rt, sv), d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (d < bd) { bd = d; const a = (p[2] * Math.PI) / 180; best = { h: gradeAt(r, L, sv), slope: L > 0 ? (gradeAt(r, L, L) - gradeAt(r, L, 0)) / L : 0, dir: [-Math.sin(a), Math.cos(a)] }; }
    }
    if (best && ground.some((rt) => { const p = routePose(rt, routeSOf(rt, q)); return Math.hypot(p[0] - q[0], p[1] - q[1]) < bd - 0.01; })) return undefined;
    return best;
  };
  const lift = (ps: Float32Array, c: [number, number], g: { h: number; slope: number; dir: [number, number] }) => {
    const out = ps.slice();
    for (let i = 0; i < out.length; i += 3) out[i + 2] += g.h + g.slope * ((out[i] - c[0]) * g.dir[0] + (out[i + 1] - c[1]) * g.dir[1]);
    return out;
  };
  const pieces = res.pieces.map((p) => {
    if (!p.positions.length || p.ground) return p;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < p.positions.length; i += 3) { x0 = Math.min(x0, p.positions[i]); x1 = Math.max(x1, p.positions[i]); y0 = Math.min(y0, p.positions[i + 1]); y1 = Math.max(y1, p.positions[i + 1]); }
    // (from the stretch of track it was built of, if known: where tracks pass one over the other, the nearest isn't)
    const c: [number, number] = p.lift?.c ?? [(x0 + x1) / 2, (y0 + y1) / 2], g = p.lift ?? hAt(c);
    if (!g || (g.h === 0 && g.slope === 0)) return p;
    return { ...p, positions: lift(p.positions, c, g), ...(p.supports && { supports: lift(p.supports, c, g) }) };
  });
  // (what it stands on, every 16 studs from each route's start, as the reference's train track on pillars: a beam
  // across under the track, a stud's room past each rail's side, on two square pillars beside the track, from the
  // baseplate up, each on a flared foot (printed, or LEGO 2 x 2 bricks under a 2 x 14 plate beam). Under bought track
  // (track only) each place is moved along, half a sleeper's pitch at most, to the piece's nearest sleeper or joint,
  // where the beam's studs go up into it. Where track runs
  // over other track (round a helix), the upper track's beam is on the same pillars as the lower one's, carried on up
  // past it: the pillars stand beside the lower track, clear of its trains, and hold both. Lower than a brick (no room
  // for a foot and a beam), under nothing else: LEGO 2 x 8 bricks and plates under the track's middle, as before)
  const o = { ...OPTION_DEFAULTS, ...design.options };
  const ballastH = o.ballast === 'buddy' ? 6.4 : o.ballast === 'ballast' ? 3.2 : 0;
  // (where the baseplate is, as heights go: under the ballast of the track that lies on it, or climbs from it, whose own
  // height is 0 at its sleepers. Taken as 0, the supports of a grade on ballast were a ballast's height short, and stood
  // that far over the baseplate. With no track on it, a Height is from the baseplate itself)
  const lies = (r: Design['routes'][number]) => !isMono(r) && r.segs.length > 0 && Math.min(r.monoHeight ?? 0, r.monoHeightEnd ?? r.monoHeight ?? 0) <= 0;
  const plateZ = design.routes.some(lies) ? -ballastH : 0;
  // (from the baseplate up, what stands under track at a height is that less this)
  const underH = ballastH + plateZ;
  const risers: LegoPart[] = []; const stacks: number[] = [];
  const addPart = (part: string, name: string, qty: number) => { if (qty <= 0) return; const e = risers.find((x) => x.part === part); if (e) e.qty += qty; else risers.push({ part, name, qty }); };
  // (the places, the lowest first: each one over another's, near enough along the same way, put on its pillars)
  // (slope: the track's climb there, mm a mm the way it runs: its beam's top is tilted to it)
  // (slope: before its middle and after it, the way its pillars head: where a grade meets level track the two differ,
  // and the beam under the joint is half under each piece)
  // (near: the place d along, moved as the places themselves are, onto a bought piece's seat)
  type Spot = { q: Pose; h: number; slope: [number, number]; at: (d: number) => Spot; near: (d: number) => Spot };
  // (mid: on a stack under the track's middle, its pillars having no room beside track on the baseplate)
  const towers: { q: Pose; levels: number[]; slopes: [number, number][]; plain: boolean[]; x: number; mid?: boolean }[] = [];
  // (lows: the ones under a plate up)
  const spots: Spot[] = [], lows: Spot[] = [];
  // (bought track, track only, is held where studs go up into it: under a sleeper's middle or a joint of two pieces,
  // square to the track there (Piece.seats), each at its piece's height. A beam's studs anywhere else stood in its
  // sleepers, which lie at their own angles round a curve)
  const seats = pieces.flatMap((p) => (p.seats ?? []).map((q) => ({ q, h: p.lift ? p.lift.h + p.lift.slope * ((q[0] - p.lift.c[0]) * p.lift.dir[0] + (q[1] - p.lift.c[1]) * p.lift.dir[1]) : 0 })));
  /** The bought track's seat nearest q (within reach mm) at height h (the track's bottom there). */
  const seatNear = (q: [number, number], h: number, reach: number) => {
    let best: (typeof seats)[number] | undefined, bd = reach;
    for (const st of seats) { const d = Math.hypot(st.q[0] - q[0], st.q[1] - q[1]); if (d < bd && Math.abs(st.h - h) < GRADE_APART) { bd = d; best = st; } }
    return best;
  };
  /** Is a seat of the bought track at height h square over a beam at q? plain: bought track is, but none of its seats (the beam's top has no studs there). */
  const seatOver = (q: Pose, h: number) => {
    const st = seatNear([q[0], q[1]], h, 0.6), dh = st ? turnDiff(st.q[2], q[2]) : 0;
    return { square: !!st && (dh < 1 || dh > 179), plain: !(st && (dh < 1 || dh > 179)) && !!seatNear([q[0], q[1]], h, 40) };
  };
  for (const { r, rt } of rts) {
    const L = routeLength(rt), k = L > 0 ? (gradeAt(r, L, L) - gradeAt(r, L, 0)) / L : 0;
    // (at the route's end: the climb of the raised track that runs on from there, if any does, the way this one heads)
    const onFrom = (q: Pose, h: number, side: number) => {
      const a = (q[2] * Math.PI) / 180, u = [-Math.sin(a) * side, Math.cos(a) * side];
      for (const o2 of rts) {
        if (o2.rt === rt) continue;
        const L2 = routeLength(o2.rt);
        for (const [sv, into] of [[0, 1], [L2, -1]]) {
          const p = routePose(o2.rt, sv), b = (p[2] * Math.PI) / 180, along = (-Math.sin(b) * u[0] + Math.cos(b) * u[1]) * side;
          if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 1 && Math.abs(gradeAt(o2.r, L2, sv) - h) < 0.5 && along * into * side > 0.9) return L2 > 0 ? ((gradeAt(o2.r, L2, L2) - gradeAt(o2.r, L2, 0)) / L2) * Math.sign(along) : 0;
        }
      }
      return k;
    };
    const slopeAt = (sv: number): [number, number] => { const q = routePose(rt, sv), h = gradeAt(r, L, sv); return [sv > 1e-6 ? k : onFrom(q, h, -1), sv < L - 1e-6 ? k : onFrom(q, h, 1)]; };
    // (a place moved along onto the bought track's nearest seat there, if it's bought)
    const snap = (sv: number) => {
      const p = routePose(rt, sv), st = seatNear([p[0], p[1]], gradeAt(r, L, sv), 24);
      if (!st) return sv;
      let v = sv;
      for (let n2 = 0; n2 < 4; n2++) { const c = routePose(rt, v), a = (c[2] * Math.PI) / 180; v = Math.min(L, Math.max(0, v - (st.q[0] - c[0]) * Math.sin(a) + (st.q[1] - c[1]) * Math.cos(a))); }
      return v;
    };
    const spotAt = (sv: number): Spot => ({ q: routePose(rt, sv), h: gradeAt(r, L, sv) - underH, slope: slopeAt(sv), at: (d) => spotAt(Math.min(L, Math.max(0, sv + d))), near: (d) => spotAt(snap(Math.min(L, Math.max(0, sv + d)))) });
    for (let sv = 0; sv <= L + 1e-6; sv += 128) { const sp = spotAt(snap(Math.min(L, sv))); if (sp.h >= 3.2 - 1e-6) spots.push(sp); else if (sp.h > STACK_OFF) lows.push(sp); }
  }
  spots.sort((a, b) => a.h - b.h);
  const turnDiff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
  // (raised track's places closer than this along, one over the other: on the same pillars)
  const SNAP = 64;
  /** Other track lower than h near q (its centre line within reach mm of q), at heights (track bottom) and lateral distances. */
  const lowerNear = (q: [number, number], h: number, reach: number) => {
    const out: { lat: number; h: number }[] = [];
    for (const { r, rt } of rts) {
      const L = routeLength(rt);
      for (let sv = 0; sv <= L; sv += 4) {
        const p = routePose(rt, sv), d = Math.hypot(p[0] - q[0], p[1] - q[1]), hh = gradeAt(r, L, sv);
        if (d < reach && hh < h - GRADE_APART) out.push({ lat: d, h: hh });
      }
    }
    return out;
  };
  const PILLAR_X = 44, PILLAR = 16 - 0.2, BEAM_T = 6.4, TRAIN_HW = 28;
  // (a track's bed: how far it reaches to its left (-1) and its right (1), ballast and all, wider by hand too; and is any
  // of what stands x0 to x1 across a place and y either side of it in one, on the baseplate)
  const bedHalf = (rt: Route, sd: number) => sleeperLenOf(rt, (design.gaugeStuds + 1) * STUD + 24) / 2 + (ballastH ? (rt.hand?.ballast ? rt.hand.ballast[sd < 0 ? 'left' : 'right'] : STUD) + (o.ballast === 'buddy' ? STUD : 0) : 0);
  const spread = (q: Pose, x0: number, x1: number, y: number) => {
    const out: [number, number][] = [], n = Math.ceil((x1 - x0) / 8);
    for (let k = 0; k <= n; k++) for (const e of [-y, -y / 2, 0, y / 2, y]) out.push(poseToWorld(q, [x0 + ((x1 - x0) * k) / n, e]) as [number, number]);
    return out;
  };
  const inGround = (q: Pose, x0: number, x1: number, y: number) => ground.some((rt) => {
    const L = routeLength(rt);
    return spread(q, x0, x1, y).some((c) => {
      const sv = routeSOf(rt, c), [lx, ly] = worldToPose(routePose(rt, sv), c);
      return Math.abs(lx) < bedHalf(rt, lx) - 0.5 && (Math.abs(ly) < 0.5 || (sv > 1 && sv < L - 1));
    });
  });
  // (the same in the bed of raised track lower than below there. Looked for all along it, not where it's nearest: round a
  // helix its turns are at the same place)
  const BED_STEP = 4;
  const beds = rts.flatMap(({ r, rt }) => { const L = routeLength(rt), n = Math.ceil(L / BED_STEP), left = bedHalf(rt, -1) - 0.5, right = bedHalf(rt, 1) - 0.5; return Array.from({ length: n + 1 }, (_, k) => ({ p: routePose(rt, (L * k) / n), h: gradeAt(r, L, (L * k) / n), left, right })); });
  const inRaised = (q: Pose, x0: number, x1: number, y: number, below: number) => {
    // (on ballast only: without, what holds it up stands where it always has)
    if (!ballastH) return false;
    const cs = spread(q, x0, x1, y), far = Math.hypot(Math.max(Math.abs(x0), Math.abs(x1)), y);
    return beds.some(({ p, h, left, right }) => h < below && Math.hypot(p[0] - q[0], p[1] - q[1]) < far + Math.max(left, right)
      && cs.some((c) => { const [lx, ly] = worldToPose(p, c); return Math.abs(ly) <= BED_STEP / 2 + 0.01 && lx > -left && lx < right; }));
  };
  // (how far to each side the pillars stand: as they always have, beside sleepers 8 studs long; where they go up past a
  // wider bed, on ballast say, as far as clears it, or a little further where the track over it isn't right along it. On
  // LEGO by its studs, and no wider than a beam of 2 x 16 plates; printed half a mm more, for a curve's bulge between a
  // foot's corners)
  const past = Math.ceil((Math.max(...[...rts.map((x) => x.rt), ...ground].flatMap((rt) => [bedHalf(rt, -1), bedHalf(rt, 1)])) - 1e-6) / STUD) * STUD + STUD;
  const pillarXs = [PILLAR_X, ...(!ballastH || past <= PILLAR_X ? [] : o.raisedOn === 'lego' ? [past, past + STUD].filter((v) => v <= 56) : [past + 0.4, past + 4.4])];
  /** Is there room for a stack under the track's middle at q, a 2 x 8 across? and for pillars beside it, their feet? */
  const midRoom = (q: Pose) => !ground.length || !inGround(q, -32, 32, 8), pillarRoom = (q: Pose, x: number) => !ground.length || (!inGround(q, x - PILLAR / 2, x + 16, 16) && !inGround(q, -x - 16, -x + PILLAR / 2, 16));
  // (pillars x to each side of a place, up to h: clear of the trains on lower raised track, each off its bed, and the feet
  // off the bed of track that near the baseplate, nor past its end, where the next track joins on)
  const clear = (q: Pose, h: number, x: number) => [-1, 1].every((sd) => !lowerNear(poseToWorld(q, [sd * x, 0]) as [number, number], h + underH, TRAIN_HW + PILLAR / 2).length
    && [-1, 0, 1].every((e) => !lowerNear(poseToWorld(q, [sd * (PILLAR_X - PILLAR / 2), e * 16]) as [number, number], h + underH, 33).some((l) => l.h < 12))
    && !inRaised(q, sd * x - PILLAR / 2, sd * x + PILLAR / 2, PILLAR / 2, h + underH - GRADE_APART)
    && !inRaised(q, Math.min(sd * (x - PILLAR / 2), sd * (x + 16)), Math.max(sd * (x - PILLAR / 2), sd * (x + 16)), 16, Math.min(12 + underH, h + underH - GRADE_APART)));
  /** Is a stack under the middle, up to h, clear of lower raised track's bed? */
  const stackClear = (q: Pose, h: number) => !inRaised(q, -32, 32, 8, h + underH - GRADE_APART);
  let skipped = 0, wide = 0;
  const issues: Overlay['issues'] = [];
  /** A place put on pillars already there (near enough along, the same way or back along it): true if it is; 'no room' if they can't go up to it past what's under it. */
  const onTower = (sp: Spot): boolean | 'no room' => {
    const t = towers.find((tw) => Math.hypot(tw.q[0] - sp.q[0], tw.q[1] - sp.q[1]) < SNAP && (turnDiff(tw.q[2], sp.q[2]) < 10 || turnDiff(tw.q[2], sp.q[2]) > 170));
    if (!t) return false;
    // (on another's pillars: its beam at the track's height there, where the pillars stand, not where its own place
    // would have been, up to SNAP along: on a grade that's a different height, and the beam stood in the track or under it)
    // (its climb along the pillars' own heading: a track running back the other way over them climbs the other way)
    let h = sp.h, bd = Infinity;
    for (let d = -SNAP; d <= SNAP; d += 2) { const c = sp.at(d), dd = Math.hypot(c.q[0] - t.q[0], c.q[1] - t.q[1]); if (dd < bd) { bd = dd; h = c.h; } }
    // (else as good as the same place, the same height: one beam holds it)
    if (h - t.levels[t.levels.length - 1] >= GRADE_APART) {
      // (further apart, where at the tower's own they'd stand in the bed they go up past)
      const x = pillarXs.find((v) => v >= t.x && clear(t.q, h, v) && pillarRoom(t.q, v));
      if (x === undefined) return 'no room';
      t.x = x;
      t.levels.push(h); t.slopes.push(turnDiff(t.q[2], sp.q[2]) > 90 ? [-sp.slope[1], -sp.slope[0]] : sp.slope); t.plain.push(seatOver(t.q, h + underH).plain);
    }
    return true;
  };
  for (const sp of spots) {
    const on = onTower(sp);
    if (on === true) continue;
    // (a place over other track not on pillars of its own: its pillars beside it clear of that track and its trains; else a
    // little along, up to half the way to the next place)
    // (and all of what stands there off the track on the baseplate: under a brick up, or on LEGO with nothing below, a stack
    // under the middle; else its pillars. Where they've no room within half the way to the next place, beside track 8 studs
    // over say, further apart; else a stack under the middle if that has)
    const mids = (c: Spot) => (o.raisedOn === 'lego' ? !lowerNear([c.q[0], c.q[1]], c.h + underH, 40).length && midRoom(c.q) : c.h < 9.6 - 1e-6);
    // (by pillars that couldn't be carried up to it: its feet clear of theirs)
    const near = [0, 16, -16, 32, -32, 48, -48, 64, -64].map((d) => sp.near(d)).filter((c) => on !== 'no room' || towers.every((t) => Math.hypot(t.q[0] - c.q[0], t.q[1] - c.q[1]) > 32));
    const fits = (c: Spot, v: number) => (mids(c) ? midRoom(c.q) && (ballastH ? stackClear(c.q, c.h) : clear(c.q, c.h, v)) : clear(c.q, c.h, v) && pillarRoom(c.q, v));
    // (one moved to where this track's held already is no place more: last)
    const held = (c: Spot) => !!ballastH && c !== sp && towers.some((t) => Math.abs(t.levels[t.levels.length - 1] - c.h) < GRADE_APART && Math.hypot(t.q[0] - c.q[0], t.q[1] - c.q[1]) < SNAP), adds = near.filter((c) => !held(c)), rest = near.filter(held);
    let at = adds.find((c) => fits(c, PILLAR_X)), x = PILLAR_X, mid = false;
    if (!at) for (const c of [...adds, ...rest]) { const v = pillarXs.find((v2) => fits(c, v2)); if (v !== undefined) { at = c; x = v; break; } }
    if (!at && (ground.length || ballastH)) { at = near.find((c) => midRoom(c.q) && stackClear(c.q, c.h) && !lowerNear([c.q[0], c.q[1]], c.h + underH, 64).length); mid = !!at; }
    if (!at) { skipped++; continue; }
    // (moved along to where pillars stand already, the lower turn's moved there the same way: on those)
    if (at !== sp && on !== 'no room') {
      const there = onTower(at);
      if (there === true) continue;
      if (there && towers.some((t) => Math.hypot(t.q[0] - at.q[0], t.q[1] - at.q[1]) <= 32)) { skipped++; continue; }
    }
    towers.push({ q: at.q, levels: [at.h], slopes: [at.slope], plain: [seatOver(at.q, at.h + underH).plain], x, ...(mid && { mid }) });
  }
  const scad = new Scad(w);
  let n = 0, unseated = 0;
  // (LEGO goes up in whole plates: how far each stack's top is off the track's height there, more than STACK_OFF counted)
  let stacksUp = 0, stacksOff = 0, worstOff = 0;
  const stackAt = (h: number, plates: number) => { const off = Math.abs(plates * 3.2 - h); stacksUp++; if (off > STACK_OFF) { stacksOff++; worstOff = Math.max(worstOff, off); } };
  // (where whole plates are further off than that: a low support printed at the height, the stack's 2 x 8 across the track.
  // Under two plates and itself it's on the baseplate, on its grid; higher, on LEGO, which is square to the track.
  // Its studs where the track's underside has room for them: on the baseplate's grid, as every printed underside is; a
  // 2 x 2 square to the track under a sleeper of bought track, or track with its own underside lined up with it; none
  // under a flat one, or bought track with no sleeper there)
  const track = new Track(scad, { ...TRACK_DEFAULTS, gaugeStuds: design.gaugeStuds, studFit: o.studFit, antistudFit: o.antistudFit });
  const grid: Pose = res.overlay.cutting?.grid ?? routePose(rts[0].rt, 0), mod = (v: number) => +(((v % STUD) + STUD) % STUD).toFixed(3);
  let lowN = 0, lowWide = 0;
  /** The printed low support for track at h over q: the whole plates of LEGO it stands on, and add, to put it there. Undefined: whole plates will do, or it's too low to print. */
  const exact = (q: Pose, h: number, slope: [number, number], plain: boolean): { plates: number; add: () => void } | undefined => {
    if (Math.abs(Math.round(h / 3.2) * 3.2 - h) <= STACK_OFF) return undefined;
    const under = o.raisedOn === 'lego' ? Math.floor((lowEdge(h, slope) - lowHollow(track)) / 3.2 + 1e-6) : 0, plates = under >= 2 ? under : 0, up = h - plates * 3.2;
    if (!lowPrints(up, slope)) return undefined;
    // (the studs it stands on, in its own frame: LEGO's 2 x 8, or the baseplate's)
    const g = worldToPose(grid, [q[0], q[1]]), turn = grid[2] - q[2], base = [...poseToWorld([0, 0, turn], [-mod(g[0]), -mod(g[1])]), turn] as Pose, on: Pose = plates ? [0, 0, 0] : base;
    const bought = seatOver(q, h + underH).square, along = o.ballast === 'none' && o.undersideGrid === 'track';
    const studs = plain || (o.ballast !== 'none' && o.bottomStyle === 'float') ? undefined : bought || along ? 'middle' as const : base;
    return { plates, add: () => {
      const key = `tlow:${JSON.stringify([+up.toFixed(3), slope.map((v) => +v.toFixed(5)), on.map((v) => +v.toFixed(3)), Array.isArray(studs) ? studs.map((v) => +v.toFixed(3)) : studs, o.grip, o.studFit, o.antistudFit, bed])}`;
      const sp = cachedData(key, () => arena(w, () => baked(lowSupport(scad, track, up, slope, on, studs, o.grip)!), () => []));
      pieces.push({ name: `track-low-support${++lowN}`, color: 0x5a6470, positions: standing(sp.positions, q, plates * 3.2), stl: sp.stl.slice(), ...(sp.turn && { bedTurn: sp.turn }), low: { high: up, plates } });
      if (!fitsOrSaid(sp.positions, q)) lowWide++;
    } };
  };
  /** A part's corners, made in its place's own frame, where it stands: z up from the baseplate. */
  const standing = (ps: Float32Array, q: Pose, z = 0) => {
    const pos = ps.slice(), a = (q[2] * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a);
    for (let i = 0; i < pos.length; i += 3) { const x = pos[i], y = pos[i + 1]; pos[i] = q[0] + x * c - y * sn; pos[i + 1] = q[1] + x * sn + y * c; pos[i + 2] += plateZ + z; }
    return pos;
  };
  /** Its file as it prints (turned to lie within the bed where it fits only on the slant, as every part's: cutContext turnOf), and its corners as made. */
  const baked = (m: Man) => {
    const mesh = m.getMesh(), positions = meshPositions(mesh), f = bedFit(positions, o.printBedX, o.printBedY, 3), turn = f.fits && !f.square ? f.angle : 0;
    return { stl: stlBytes(mesh, true, turn), positions, turn };
  };
  const bed = [o.printBedX, o.printBedY];
  /** Does it fit the bed? Too big for it, however it's turned: ringed where it stands, as any other part is. */
  const fitsOrSaid = (ps: Float32Array, q: Pose) => {
    if (bedFit(ps, o.printBedX, o.printBedY, 3).fits) return true;
    const [l, d] = tightBox(ps, 3).size;
    issues.push({ at: [q[0], q[1]], r: Math.hypot(l, d) / 2, text: tooBig(l, d, o), area: true });
    return false;
  };
  /** One place's stack under the track's middle: LEGO, a printed low support, or the one on the other. */
  const stack = (q: Pose, h: number, slope: [number, number], plain: boolean) => {
    const e = exact(q, h, slope, plain), pl = e?.plates ?? Math.round(h / 3.2);
    if (!e) stackAt(h, pl);
    addPart('3007', 'Brick 2 x 8', Math.floor(pl / 3)); addPart('3034', 'Plate 2 x 8', pl % 3);
    if (pl) stacks.push(...boxTris(q, 64, 16, pl * 3.2));
    e?.add();
  };
  // (track under a plate up, near a grade's foot: a plate where that's near enough, a low support printed at its height;
  // under LOW_MIN too thin to print, said. None where other track's bed is, on the baseplate or as low: a switch or a
  // crossing there is held by the rest of it)
  let thin = 0;
  const lowAt: Spot[] = [];
  const inBed = (q: Pose) => ground.some((rt) => {
    const sv = routeSOf(rt, [q[0], q[1]]), p = routePose(rt, sv), [lx, ly] = worldToPose(q, [p[0], p[1]]), end = sv < 1e-3 || sv > routeLength(rt) - 1e-3, on = Math.abs(((turnDiff(p[2], q[2]) + 90) % 180) - 90) < 45;
    return Math.abs(lx) < LOW_W && Math.abs(ly) < (end && on ? LOW_L / 2 : LOW_W / 2 + LOW_L / 2);
  });
  for (const sp of lows.sort((a, b) => a.h - b.h)) {
    if (lowAt.some((l) => Math.hypot(l.q[0] - sp.q[0], l.q[1] - sp.q[1]) < SNAP) || towers.some((tw) => tw.levels[0] < sp.h + GRADE_APART && Math.hypot(tw.q[0] - sp.q[0], tw.q[1] - sp.q[1]) < SNAP) || inBed(sp.q)) continue;
    lowAt.push(sp);
    if (sp.h < LOW_MIN - 1e-6 || (3.2 - sp.h > STACK_OFF && !lowPrints(sp.h, sp.slope))) thin++;
    else stack(sp.q, sp.h, sp.slope, seatOver(sp.q, sp.h + underH).plain);
  }
  for (const tw of towers) {
    // (a level under other track's too low for a beam under it: on the middle's stack too, the pillars for the ones over it.
    // Its beam was up to a plate below the baseplate)
    const beams = tw.levels.length > 1 ? tw.levels.findIndex((h) => h >= BEAM_T - 1e-6) : 0, from = beams < 0 ? tw.levels.length : beams;
    for (let k = 0; k < from; k++) stack(tw.q, tw.levels[k], tw.slopes[k], tw.plain[k]);
    if (from === tw.levels.length) continue;
    const q = tw.q, levels = tw.levels.slice(from), slopes = tw.slopes.slice(from), plain = tw.plain.slice(from), top = levels[levels.length - 1];
    // (one level, lower than a brick and a beam: under the track's middle, printed or not)
    if (levels.length === 1 && (tw.mid || (o.raisedOn === 'lego' ? !lowerNear([q[0], q[1]], top + underH, 40).length && midRoom(q) : top < 9.6 - 1e-6))) { stack(q, top, slopes[0], plain[0]); continue; }
    if (o.raisedOn === 'lego') {
      // (2 x 2 brick pillars up to the top beam, a beam of two 2 x 14 plates under each level; heights to the plate, and
      // where that's off, a printed low support on the beam)
      const at = levels.map((h, k) => { const e = exact(q, h, slopes[k], plain[k]); return { h, e, pl: e?.plates ?? Math.round(h / 3.2) }; }), topPl = at[at.length - 1].pl;
      if (topPl) for (const sd of [-1, 1]) {
        const pl = Math.max(0, topPl - 2), pq = poseToWorld(q, [sd * tw.x, 0]);
        addPart('3003', 'Brick 2 x 2', Math.floor(pl / 3)); addPart('3022', 'Plate 2 x 2', pl % 3);
        stacks.push(...boxTris([pq[0], pq[1], q[2]], 16, 16, pl * 3.2));
      }
      unseated += plain.filter(Boolean).length;
      for (const { h, e, pl } of at) {
        if (!e) stackAt(h, pl);
        if (pl) { const long = tw.x > 48; addPart(long ? '4282' : '91988', long ? 'Plate 2 x 16' : 'Plate 2 x 14', 2); const b = boxTris(q, long ? 128 : 112, 16, 6.4); for (let i = 2; i < b.length; i += 3) b[i] += pl * 3.2 - 6.4; stacks.push(...b); }
        e?.add();
      }
      continue;
    }
    const sp = cachedData(`tpillar:${JSON.stringify([levels.map((h) => +h.toFixed(2)), slopes.map((k) => k.map((v) => +v.toFixed(5))), plain, bed, tw.x])}`, () => arena(w, () => baked(trainPillars(scad, levels, tw.x, PILLAR, BEAM_T, slopes, plain)), () => []));
    pieces.push({ name: `track-support${++n}`, color: 0x5a6470, positions: standing(sp.positions, q), stl: sp.stl.slice(), ...(sp.turn && { bedTurn: sp.turn }) });
    if (!fitsOrSaid(sp.positions, q)) wide++;
  }
  if (thin) warnings.push(`${thin} of the places under raised track ${thin === 1 ? 'has' : 'have'} nothing put there: the track is only about ${LOW_MIN} mm up, too low for a support that prints`);
  if (skipped) warnings.push(`${skipped} of the places a raised track crosses over other track, or runs close beside it: nothing's put there to hold it up (its pillars would stand in the lower track's way): cross where the track below runs alongside, move it further off, or carry it on a bridge`);
  if (stacksOff) warnings.push(`${stacksOff} of the ${stacksUp} LEGO stacks under raised track ${stacksOff === 1 ? 'is' : 'are'} up to ${worstOff.toFixed(1)} mm higher or lower than the track is drawn there (LEGO goes up in whole plates, 3.2 mm): the track climbs in steps over them, not evenly, and no support printed at its height fits under it there. It's even where it climbs whole plates every 16 studs${o.raisedOn === 'lego' ? ', or on printed pillars a brick or more up' : ''}`);
  if (unseated) warnings.push(`${unseated} of the beams under raised bought track ${unseated === 1 ? 'isn\'t' : 'aren\'t'} under one of its sleepers (the track shares the pillars of the track below it): put tiles on the beam there, so the track rests on it`);
  if (risers.length) pieces.push({ name: 'risers-bought', color: LEGO_COLOR, positions: Float32Array.from(stacks, (v, k) => (k % 3 === 2 ? v + plateZ : v)), stl: new Uint8Array(0), lego: risers });
  if (wide) warnings.push(`${wide === n ? 'the' : `${wide} of the ${n}`} printed pillars under raised track don't fit the ${o.printBedX} x ${o.printBedY} print bed: they aren't cut (Raised track stands on: LEGO bricks needs none printed)`);
  if (lowWide) warnings.push(`${lowWide === lowN ? 'the' : `${lowWide} of the ${lowN}`} printed low supports under raised track don't fit the ${o.printBedX} x ${o.printBedY} print bed: they aren't cut`);
  // (the size as it stands, lifted, with what it stands on; the printed pillars' volume with the track's)
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  let supVol = 0;
  for (const p of pieces) {
    const v = p.positions;
    for (let i = 0; i < v.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], v[i + k]); mx[k] = Math.max(mx[k], v[i + k]); }
    // (a closed mesh's volume, from its triangles)
    if (/^track-(low-)?support/.test(p.name)) for (let i = 0; i < v.length; i += 9)
      supVol += (v[i] * (v[i + 4] * v[i + 8] - v[i + 5] * v[i + 7]) - v[i + 1] * (v[i + 3] * v[i + 8] - v[i + 5] * v[i + 6]) + v[i + 2] * (v[i + 3] * v[i + 7] - v[i + 4] * v[i + 6])) / 6;
  }
  const size = mn[0] < Infinity ? [0, 1, 2].map((k) => mx[k] - mn[k]) : res.info.size;
  return { ...res, overlay: { ...res.overlay, issues: [...res.overlay.issues, ...issues] }, pieces, info: { ...res.info, warnings, size, volume: res.info.volume + Math.abs(supVol), pieces: pieces.length, turned: pieces.filter((p) => p.bedTurn && !p.lego).length } };
}

/**
 * Train track's pillars (in mm, the track's frame: x across, y along, z up from the baseplate), as the reference's:
 * two square pillars x either side of the track's centre line, each on a flared foot hollow underneath (it sits over
 * the baseplate's studs), and at each level (the track's bottom there, the lowest first) a beam across between them,
 * a 2 x 2 of studs on top under the track's middle. The pillars go up to the top beam, past the lower ones. Printed
 * as it stands: the beams bridge from pillar to pillar, the feet slope at 45 degrees. slopes: each level's track's
 * climb along y (mm a mm): its beam's top and studs tilted to it, so the track sits flat on the beam (level, a beam
 * 2 studs wide was 0.4 mm off the track's underside at one edge on a 2.5% grade); the beam's underside stays level.
 * A level's slope as two, [before its middle, after it]: where a grade meets level track over the beam, each half of
 * its top to the piece on it. plain: the levels with no studs on top (bought track over them with no sleeper square
 * to the beam there: it rests on it).
 */
export function trainPillars(s: Scad, levels: number[], x: number, side: number, beamT: number, slopes: (number | [number, number])[] = [], plain: boolean[] = []): Man {
  // (the flare less on a low one, the foot's slope kept under the beam)
  const top = levels[levels.length - 1], foot = 32 - 0.2, footT = 3.2, flare = Math.max(0.01, Math.min((foot - side) / 2, levels[0] - beamT - footT));
  const parts: Man[] = [];
  for (const sd of [-1, 1]) {
    const cx = sd * x, inner = cx - (sd * side) / 2, outer = cx + (sd * foot) / 2, fw = foot / 2 + side / 2;
    // (the foot: a plate, then up at 45 degrees to the pillar; flush with the pillar on the track's side, so it keeps
    // clear of the sleepers of track below, as round a helix's start)
    const slope = s.w.Manifold.hull([T(s.cube([fw, foot, footT]), [Math.min(inner, outer), -foot / 2, 0]), T(s.cube([side, side, 0.01]), [cx - side / 2, -side / 2, footT + flare])]);
    parts.push(slope, T(s.cube([side, side, top - beamT - footT + 0.01]), [cx - side / 2, -side / 2, footT]));
  }
  levels.forEach((h, n) => {
    const hw = x + side / 2, sl = slopes[n] ?? 0, [k0, k1] = typeof sl === 'number' ? [sl, sl] : sl;
    const studs = plain[n] ? [] : [[-4, -4], [4, -4], [-4, 4], [4, 4]];
    if (Math.abs(k0) < 1e-6 && Math.abs(k1) < 1e-6) {
      parts.push(T(s.cube([2 * hw, side, beamT]), [-hw, -side / 2, h - beamT]));
      for (const [sx, sy] of studs) parts.push(T(s.cylinder(1.8, 4.8 / 2, 4.8 / 2, 24), [sx, sy, h - 0.01]));
      return;
    }
    // (the top tilted about the beam's middle, where the track's height is h: a wedge on a level underside; the studs
    // upright, each standing from the tilted top where it is)
    // (two climbs, where a grade meets level track over it: each half to its own, the two meeting at the middle)
    const y0 = -side / 2, y1 = side / 2;
    const wedge = s.extrude(s.polygon([[y0, h - beamT], [y1, h - beamT], [y1, h + k1 * y1], ...(k0 === k1 ? [] : [[0, h] as [number, number]]), [y0, h + k0 * y0]]), 2 * hw);
    // (drawn in (y, z), pushed out along x: turned to stand across the track)
    parts.push(T(R(R(wedge, [90, 0, 0]), [0, 0, 90]), [-hw, 0, 0]));
    for (const [sx, sy] of studs) parts.push(T(s.cylinder(1.8 + 0.2, 4.8 / 2, 4.8 / 2, 24), [sx, sy, h + (sy < 0 ? k0 : k1) * sy - 0.2]));
  });
  // (each foot hollow underneath, a rim round it)
  const holes = [-1, 1].map((sd) => { const inner = sd * x - (sd * side) / 2, w0 = foot / 2 + side / 2 - 2.4; return T(s.cube([w0, foot - 2.4, 1.8]), [sd > 0 ? inner + 1.2 : inner - 1.2 - w0, -(foot - 2.4) / 2, -0.01]); });
  return s.difference(s.union(parts), holes);
}

/** Triangles' corners (x, y, z each, three a triangle) as a mesh: each place once, the triangles by them. */
function joinedCorners(v: Float32Array): { vertProperties: Float32Array; triVerts: Uint32Array } {
  const n = v.length / 3, size = 2 ** Math.ceil(Math.log2(Math.max(2, 2 * n))), slots = new Int32Array(size).fill(-1), at = new Float32Array(v.length), bits = new Int32Array(at.buffer), triVerts = new Uint32Array(n);
  let count = 0;
  for (let i = 0; i < n; i++) {
    // (+ 0: a minus nought is the same place as nought)
    const c = 3 * count, x = (at[c] = v[3 * i] + 0, bits[c]), y = (at[c + 1] = v[3 * i + 1] + 0, bits[c + 1]), z = (at[c + 2] = v[3 * i + 2] + 0, bits[c + 2]);
    let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);
    h = (h ^ (h >>> 15)) & (size - 1);
    while (slots[h] >= 0 && (bits[3 * slots[h]] !== x || bits[3 * slots[h] + 1] !== y || bits[3 * slots[h] + 2] !== z)) h = (h + 1) & (size - 1);
    if (slots[h] < 0) slots[h] = count++;
    triVerts[i] = slots[h];
  }
  return { vertProperties: at.slice(0, 3 * count), triVerts };
}
/** A part's solid read back from its triangles; undefined: they make none. */
function solidFrom(w: Wasm, v: Float32Array): Man | undefined {
  const read = (mesh: InstanceType<Wasm['Mesh']>) => {
    try { const m = new w.Manifold(mesh); if (m.status() === 'NoError' && m.volume() > 0) return m; m.delete(); } catch (err) { if (kernelBroke(err)) throw err; }
    return undefined;
  };
  // (its corners joined where they're the same to the bit, as a part's own are; else as the kernel joins near ones, several times slower)
  const near = () => { const mesh = new w.Mesh({ numProp: 3, vertProperties: new Float32Array(v), triVerts: Uint32Array.from({ length: v.length / 3 }, (_, i) => i) }); mesh.merge(); return mesh; };
  return read(new w.Mesh({ numProp: 3, ...joinedCorners(v) })) ?? read(near());
}
/** (mm) A strip of ballast thinner than this, left beside a track part's own room in the seat, goes with it: too thin to print. */
const SEAT_FIN = 0.8;
/** (mm) No ballast filled in this near a track's end or a joint of two of its pieces: the next piece's rail ends, peg and clip go in there. */
const SEAT_END_ROOM = 9;
/** (mm3) Less of a track part in the ballast than this is none (as the assembly checks have it): the same solids read back from their triangles touch along their faces. */
const SEAT_IN = 0.5;
/**
 * (the track and the ballast printed apart) The ballast's parts with their seat cut from the track's own parts, as they
 * were made. The seat is planned as the ballast's own track would lie, and that isn't always how the track was built:
 * where the ballast of two switches meets, say, it's one piece under them, its long ties run as a crossing's, while the
 * track's two switches, with room between them, are each built on its own with a switch's ties. So each part of the
 * ballast that a track part stands in has its planned seat filled in along its tracks (routes), and the outline of the
 * parts over it (track, with what moves in it) cut out instead, the seat's fit round it, from the bed's underside up. The
 * rest stay as they are. joints: where the track's pieces join. out: what's taken away, mm3.
 */
function seatsOwn(w: Wasm, o: PieceOptions, gaugeStuds: number, routes: Route[], joints: () => BedKept[], track: Piece[], ballast: Piece[]): { pieces: Piece[]; out: number } {
  const boxOf = (p: Piece) => { const b = [Infinity, Infinity, -Infinity, -Infinity], v = p.positions; for (let i = 0; i < v.length; i += 3) { b[0] = Math.min(b[0], v[i]); b[1] = Math.min(b[1], v[i + 1]); b[2] = Math.max(b[2], v[i]); b[3] = Math.max(b[3], v[i + 1]); } return b; };
  // (a part's outline from above; a bought piece's stand-in that's no solid, from its triangles)
  const outline = (p: Piece, m: Man | undefined): CS => {
    if (m) return m.project();
    const v = p.positions, tris: [number, number][][] = [];
    for (let i = 0; i < v.length; i += 9) { const t: [number, number][] = [[v[i], v[i + 1]], [v[i + 3], v[i + 4]], [v[i + 6], v[i + 7]]], a = (t[1][0] - t[0][0]) * (t[2][1] - t[0][1]) - (t[2][0] - t[0][0]) * (t[1][1] - t[0][1]); if (Math.abs(a) > 1e-6) tris.push(a > 0 ? t : t.reverse()); }
    return w.CrossSection.ofPolygons(tris, 'Positive');
  };
  const scad = new Scad(w), t = new Track(scad, { ...TRACK_DEFAULTS, gaugeStuds }), tol = o.trackFitTol ?? 0.2, r = (TRACK_DEFAULTS.studD + (o.studFit ?? 0.18)) / 2;
  const over = track.filter((p) => p.positions.length).map((p) => ({ p, box: boxOf(p), moves: !isTrackPart(p) }));
  // (each part's solid kept while the ballast beside it is looked at, let go once it's past: in order along x)
  const got = new Map<Piece, Man | undefined>(), order = ballast.map((p, k) => ({ p, k, box: boxOf(p) })).sort((p, q) => p.box[0] - q.box[0]);
  const pieces = [...ballast];
  let out = 0, ends: [number, number][][] | undefined;
  /** Where the track's ends and joints are, in plan: nothing's filled in there. */
  const endRooms = () => {
    ends ??= [...joints(), ...routes.flatMap((rt) => [0, routeLength(rt)].map((v) => bedAcross(rt, routePose(rt, v), t.c.sleeperLen)))].map(({ p, d, len }) => {
      const at = (u: number, v: number): [number, number] => [p[0] + d[0] * u - d[1] * v, p[1] + d[1] * u + d[0] * v], h = SEAT_END_ROOM;
      return [at(-1, -h), at(len + 1, -h), at(len + 1, h), at(-1, h)];
    });
    return w.CrossSection.union(ends.map((q) => scad.polygon(q)));
  };
  for (const { p, k, box } of order) {
    if (!p.positions.length) continue;
    for (const q of over) if (q.box[2] < box[0] - 1 && got.has(q.p)) { got.get(q.p)?.delete(); got.delete(q.p); }
    const near = over.filter((q) => q.box[0] < box[2] && q.box[2] > box[0] && q.box[1] < box[3] && q.box[3] > box[1]);
    if (!near.length) continue;
    const load = (q: typeof near[number]) => { if (!got.has(q.p)) got.set(q.p, solidFrom(w, q.p.positions)); };
    for (const q of near) if (!q.moves) load(q);
    const m = solidFrom(w, p.positions);
    if (!m) continue;
    // (does a track part stand in it? Looked at in two slices first, a few times quicker than the solids: half way up the
    // step's studs, and over the track's hollow underside)
    const trackIn = (b: Man) => {
      const at = [TRACK_DEFAULTS.studH / 2, PLATE_H - 0.6].map((z) => ({ z, cs: b.slice(z) }));
      return near.some((q) => { const x = got.get(q.p); return !q.moves && !!x && at.some(({ z, cs }) => x.slice(z).intersect(cs).area() > 0.02) && x.intersect(b).volume() > SEAT_IN; });
    };
    if (!arena(w, () => trackIn(m), () => [])) { m.delete(); continue; }
    for (const q of near) load(q);
    arena(w, () => {
      const open = (cs: CS) => cs.offset(-SEAT_FIN / 2, 'Miter', 2).offset(SEAT_FIN / 2 + 0.01, 'Miter', 2);
      const own = w.CrossSection.union(near.filter((q) => !q.moves).map((q) => outline(q.p, got.get(q.p)))).offset(tol, 'Miter', 2);
      const moving = near.filter((q) => q.moves).map((q) => outline(q.p, got.get(q.p)));
      // (its planned seat: along its tracks, as wide as their sleepers, where it has a floor and no ballast on it; none of it
      // where something moves (its travel round it), nor by a track's end or a joint)
      const floor = m.slice(-0.3), lay = m.slice(PLATE_H / 2);
      const bands = trackBands(scad, routes.filter((rt) => { const b = routesBox([rt], t.c.sleeperLen); return b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1]; }), t.c.sleeperLen).offset(tol, 'Miter', 2);
      const kept = moving.length ? w.CrossSection.union([own, w.CrossSection.union(moving).offset(4, 'Round', 2, 24)]) : own;
      const fill = open(bands.intersect(floor).subtract(lay).subtract(kept).subtract(endRooms()));
      const all = lay.add(fill), fins = all.subtract(own).subtract(open(all.subtract(own))).intersect(open(all)), room = own.add(fins.offset(0.01, 'Miter', 2));
      // (a stud on the ballast's step that it takes part of goes whole)
      const studs = m.slice(TRACK_DEFAULTS.studH / 2).decompose().filter((cs) => {
        const bb = cs.bounds(), x = bb.max[0] - bb.min[0], y = bb.max[1] - bb.min[1];
        return Math.abs(x - y) < 0.1 && Math.abs(x - 2 * r) < 0.2 && cs.area() > 0.9 * Math.PI * r * r && !cs.intersect(room).isEmpty();
      }).map((cs) => { const bb = cs.bounds(); return w.CrossSection.circle(r + 0.05, 32).translate([(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2]); });
      const full = fill.isEmpty() ? m : scad.union([m, T(scad.extrude(fill.offset(0.02, 'Miter', 2).intersect(floor), PLATE_H + 0.3), [0, 0, -0.3])]);
      const off = scad.extrude(studs.length ? w.CrossSection.union([room, ...studs]) : room, 200), once = scad.difference(full, [off]);
      // (the kernel's cut can leave ballast where there was none, in the track: 35 mm3 on one part of all the templates'.
      // The same cut made again takes it away)
      const cut = trackIn(once) ? scad.difference(once, [off]) : once;
      const { positions, clean, volume } = viewOf(w, cut), loose = p.supports && solidFrom(w, p.supports), f = bedFit(positions, o.printBedX!, o.printBedY!, 3), turn = f.fits && !f.square ? f.angle : 0;
      const { bedTurn: _t, ...rest } = p;
      pieces[k] = { ...rest, positions, stl: stlBytes((loose ? w.Manifold.compose([clean, loose]) : clean).getMesh(), true, turn), ...(turn && { bedTurn: turn }) };
      out += m.volume() - volume;
    }, () => []);
    m.delete();
  }
  for (const m of got.values()) m?.delete();
  return { pieces, out };
}
/** A piece of track itself, printed or bought, not one that moves in it. */
const isTrackPart = (p: Piece) => p.color === TRACK_COLOR || !!p.lego;

/** The train track's build, all of it level. */
function buildLevel(w: Wasm, design: Design, report: (what: string, frac: number) => void = () => {}, early?: (overlay: unknown) => void, opts: BuildOpts = {}) {
  const o = { ...OPTION_DEFAULTS, ...design.options };
  if (o.trackBallast !== 'apart' || o.ballast === 'none') return buildOne(w, design, report, early, opts);
  // The track and the ballast printed apart (the OpenSCAD files' generate_track / generate_ballast): the track on its
  // own (as without ballast), and the ballast with a seat it drops into; the moving parts with the track's.
  // (the layered points need the two together: built in one piece here)
  const one = { ...design.options, pointsModule: 'built-in' as const };
  // (the ballast's own cuts are straight, or pinned with axles: it has no rails to end in tongues, and a peg
  // at the bed's height stood in the seat, in the track's way)
  const ballastJoint = o.joint === 'axle' || o.joint === 'flataxle' ? 'flataxle' as const : 'butt' as const;
  const runs: (ReturnType<typeof buildOne> | undefined)[] = [];
  let planned = false;
  // (where the track's cut, on sleepers, its bed is kept across the cut, over the gaps between them, and where its pieces
  // join their end connectors are bed: worked out as the track's own build does, with no part made, for the ballast's
  // seat. The joints are known from the plan, at once; the cuts only once a section's built to see where it's cut)
  const trackD = { ...design, options: { ...one, ballast: 'none' as const } };
  const keptBy = (joints: boolean) => {
    let beds: BedKept[] | undefined;
    return () => {
      if (!beds) { beds = []; try { buildOne(w, trackD, () => {}, undefined, { part: 'track', beds: { put: beds, joints } }); } catch (e) { if (e !== BEDS_ONLY) throw e; } }
      return beds;
    };
  };
  const trackKept = { joints: keptBy(true), cuts: keptBy(false), joint: o.joint };
  for (const [k, d, part] of [[0, trackD, 'track'], [1, { ...design, options: { ...one, joint: ballastJoint } }, 'ballast']] as const) {
    try { runs.push(buildOne(w, d, (t, f) => report(t, (k + f) / 2), k === 0 ? early : undefined, { ...opts, part, ...(k === 1 && o.sleepers === 'sleepers' && { trackKept }) })); } catch (e) { if (e !== PLANNED) throw e; planned = true; runs.push(undefined); }
  }
  if (planned) throw PLANNED;
  const [a, b] = runs as ReturnType<typeof buildOne>[];
  const isBase = (p: Piece) => p.color === TRACK_COLOR;
  // (with rails or sleepers laid by hand, whose room is cut in the seat too, none of it's filled in)
  const seats = seatsOwn(w, o, design.gaugeStuds, design.expert?.free?.length ? [] : toRoutes(a.met).filter((rt, i) => rt.segments.length > 0 && !isMono(a.met.routes[i])), trackKept.joints, a.pieces, b.pieces.filter(isBase));
  const pieces = [...a.pieces.map((p) => (isBase(p) ? { ...p, name: `${p.name}-track` } : p)), ...seats.pieces.map((p) => ({ ...p, name: `${p.name}-ballast` }))];
  const warnings = [...new Set([...a.info.warnings.filter((wn) => !/^layered points need ballast/.test(wn)), ...b.info.warnings,
    ...(o.pointsModule === 'layers' ? ['the track and ballast printed apart: the points built into the track, going in from below (not layered)'] : [])])];
  // (the design as the track's build met it, with the design's own settings: the track's build has no ballast, and raised
  // track's pillars, stood after this (graded), were a ballast's height too tall)
  return { met: { ...a.met, options: design.options }, overlay: { ...a.overlay, issues: [...a.overlay.issues, ...b.overlay.issues.filter((q) => !a.overlay.issues.some((r) => r.text === q.text && Math.hypot(r.at[0] - q.at[0], r.at[1] - q.at[1]) < 1))] },
    pieces, info: { ...a.info, ms: a.info.ms + b.info.ms, volume: a.info.volume + b.info.volume - seats.out, size: a.info.size.map((v, k) => Math.max(v, b.info.size[k])), pieces: pieces.length, warnings } };
}

/** A build's progress: steps done of the steps there are, worked out as the plan firms up. */
interface Progress { steps: number; done: number; step: (what: string) => void }
function progressOf(report: (what: string, frac: number) => void): Progress {
  const p: Progress = { steps: 3, done: 0, step: (what) => { report(what, Math.min(0.97, p.done / p.steps)); p.done++; } };
  return p;
}

/** What the canvas draws over the track, in mm: flangeway cuts, check rails, rail crossings, points, the tubes that grip, and what's wrong. */
export interface Overlay {
  grooves: [number, number][][]; checkRails: [number, number][][]; crossings: [number, number][]; splits: [number, number][]; grips: [number, number][]; items: TrackworkItem[];
  /** what's wrong, and where (mm, and how far round it): ringed in red on the plan and in the 3D view */
  issues: { at: [number, number]; r: number; text: string; area?: boolean }[];
  /** where the track's cut across into track pieces (mm), with Long track cut into: Track pieces: the plan's "Keep these cuts" */
  joints?: [number, number][];
  /** for drawing cut paths (expert, cutpaths.ts): the stud grid in force (mm; degrees), the rails' offset from a centre line, and where no cut goes (blades, frogs) */
  cutting?: { grid: Pose; railG: number; no: NoCut };
  /** the cut paths that weren't made (by id), and why */
  pathsNot?: { id: string; why: string }[];
  /** the cuts worked out where tracks join inside trackwork (jointcuts.ts): each one's joint and corners (mm), and whether it was made */
  jointCuts?: { at: [number, number]; pts: [number, number][]; made: boolean }[];
  /** (expert) where tracks run over each other (mm), which two (by name), and whether that pair is accepted (accept.ts: no warning then, a mark on the plan) */
  over?: { at: [number, number]; routes: [string, string]; ok: boolean }[];
  /** (expert, stage 6) the labels engraved under the parts, where each went (labelled) */
  labels?: PlacedLabel[];
}

/** A hand edit's key: where the item is (its middle, mm, "x,y"). */
const keyOf = (q: [number, number]) => `${Math.round(q[0])},${Math.round(q[1])}`;

/**
 * The trackwork: the routes (oriented, levelled where banks can't be, turned
 * where points are forced back along a route), solved, with the hand edits
 * (design.trackwork) on the flangeway cuts and points: their items for the
 * Trackwork panel, the overlay, and the cuts that lengthen flangeways.
 */
/** (buildGroups) Building a group of a design's tracks, already met with the whole design's: not met again. */
let meetOff = false;
function solveTrackwork(w: Wasm, design: Design, o: PieceOptions, step: (what: string) => void) {
  // (a route that crosses itself, cut where it does into routes joined end to end: see route/selfcross.ts)
  // (a narrow-gauge track leaving dual-gauge track part way along it: that stretch as the narrow gauge's points, dualbranch.ts)
  let routes = orient(dualBranches(splitSelfCrossing(toRoutes(design).filter((r) => r.segments.length > 0), (design.gaugeStuds + 1) * 8), (design.gaugeStuds + 1) * 8));
  if (routes.length === 0) throw new Error('Draw some track: click a grid point to start, then click where it should go.');
  // (banked curves: level where other track comes near; ramps cut short)
  const bankWarnings = design.routes.flatMap((r) => bankRolls(design, r).warnings);
  if (routes.some(hasRoll)) { const lv = levelBankedNearOthers(routes, Math.max(...routes.map((rt) => sleeperLenOf(rt, (design.gaugeStuds + 1) * 8 + 24)))); routes = lv.routes; bankWarnings.push(...lv.warnings); }
  const gauge = (design.gaugeStuds + 1) * 8;
  // (a track drawn short of where another joins its line: carried on to the join, and said; carryon.ts)
  { const co = carriedOn(routes, gauge); routes = co.routes; bankWarnings.push(...co.warnings); }
  const solverOpts = { gauge, step: 0.5, flangeway: o.flangeway, checkRailLen: o.checkRailLen, checkRailW: o.checkRailW };
  step('Working out the trackwork');
  // Hand edits (design.trackwork), by where each item is.
  // (without where each is on its route and what its item is (twfollow.ts's, to follow the track): the build goes by
  // the keys alone, and what's built is kept by what it's built from)
  const tw = Object.fromEntries(Object.entries(design.trackwork ?? {}).map(([k, g]) => [k, Object.fromEntries(Object.entries(g as Record<string, object>).map(([key, e]) => [key, Object.fromEntries(Object.entries(e).filter(([f]) => f !== 'on' && f !== 'is'))]))])) as Trackwork;
  // (points taken out: all of them at a toe, or the ones a route takes part in; points forced where a route meets another a hair off)
  const splitEdits: SplitEdits = {
    drop: (toe, [i, j]) => { const e = tw.points?.[keyOf(toe)]; return !!e && (!!e.off || !!e.drop?.some((id) => id === routes[i].id || id === routes[j].id)); },
    force: (toe) => !!tw.points?.[keyOf(toe)]?.force,
  };
  let sol = solve(routes, solverOpts, splitEdits);
  // (forced where a route meets another heading back along it: that route turned round, as orient() does when it's exact, and solved again)
  const flip = new Set((sol.near ?? []).filter((c) => c.opposite && c.ok && splitEdits.force!(c.at)).map((c) => c.routes[1]));
  if (flip.size) { routes = routes.map((rt, k) => (flip.has(k) ? reversedRoute(rt) : rt)); sol = solve(routes, solverOpts, splitEdits); }
  // (switches that are bought pieces (Bought track: Bought), LEGO's or BrickTracks': cut out of the routes, the rest
  // worked out without them, joining them at ordinary track ends; the stud grid where it was)
  // (a short piece on its own, with one row of studs in its middle (crossingPiece): the grid under that row, so its
  // underside is a 1 x N plate's, in its middle too; with other track, where that puts it)
  const L0 = routeLength(routes[0]), mid0 = routePose(routes[0], L0 / 2);
  const gridPose: Pose = routes.length === 1 && L0 - STUD < STUD - ROW_CLEAR ? [...poseToWorld(mid0, [0, -STUD / 2]), mid0[2]] as Pose : routePose(routes[0], 0);
  // (only track at LEGO's gauge, 4 studs: the design's, or a route's own)
  const isStd = (rt: Route) => (rt.gauge ?? gauge) === 40;
  const kinds = o.splitTrack === 'lengths' && routes.some(isStd) ? ({ lego: [LEGO_SWITCH, BRICKTRACKS_SWITCH, BRICKTRACKS_SWITCH_BASE_A], 'lego-only': [LEGO_SWITCH], print: [] }[o.legoTrack ?? 'lego'] ?? []) : [];
  let bought: BoughtSwitch[] = [], boughtIds = new Set<string>();
  if (kinds.length && sol.splits.length) {
    const sl = 40 + 24, half = (o.ballast === 'buddy' ? sl + 32 : o.ballast === 'ballast' ? sl + 16 : sl) / 2;
    bought = findBoughtSwitches(routes, sol.splits.filter((sp) => sp.routes.every((ri) => isStd(routes[ri]))), kinds, half);
    // (BrickTracks' base "A" alone, drawn as pieces of their own (its legs whole routes, cut where they join the rest: Cut
    // where tracks join in trackwork): its switch stays in the routes, worked out and built as printed points, the parts
    // of it where the base stands left out (dropInBaseA), the bought base "A" in their place)
    const whole = bought.filter((bs) => bs.kind !== BRICKTRACKS_SWITCH_BASE_A);
    if (whole.length) { boughtIds = new Set(whole.flatMap((bs) => bs.covers.map((c) => routes[c[0]].id))); routes = cutOut(routes, whole); sol = solve(routes, solverOpts, splitEdits); }
  }
  // (the joints met exactly, now the trackwork's worked out (route/meet.ts): each points set's routes moved as one, so
  // its toe and spans go with them, and a frog with the route it's on. A bought switch's track stays, as it's placed)
  // (a group of a design's tracks built on its own (buildGroups): met with the whole design, as it comes)
  const met = meetOff ? { routes, moves: [] } : meetRoutes(routes, [...sol.splits, ...(sol.dropped ?? [])].map((sp) => sp.routes), (i) => [...boughtIds].some((id) => routes[i].id === id || routes[i].id.startsWith(`${id}~`)));
  if (met.moves.some((mv) => mv)) {
    routes = met.routes;
    const on = (r: number, q: [number, number]): [number, number] => { const mv = met.moves[r]; return mv ? movePose(mv, [q[0], q[1], 0]).slice(0, 2) as [number, number] : q; };
    sol = { ...sol, crossings: sol.crossings.map((c) => ({ ...c, point: on(c.a.route, c.point) })), ...(sol.near && { near: sol.near.map((c) => ({ ...c, at: on(c.routes[0], c.at) })) }) };
  }
  // (and the design the rest of the build reads (sections, joint cuts, buffer stops, ...), its tracks as moved: one for all)
  const metDesign = movedDesign(design, routes, met.moves);
  // (track only with sleepers: each route's own, so a stretch of it (cut into tiles, sections, a switch's cover) has its sleepers where the whole route has them)
  // (and the ballast printed apart: its seat is cut to the track's sleepers, so they're worked out as the track's are)
  if (o.sleepers === 'sleepers' && (o.ballast === 'none' || o.trackBallast === 'apart')) {
    // (where a bought base "A" ends, the track on from it is a piece of its own, its sleepers laid from that end as any
    // piece's are, not on at the pitch of the printed points the base stands in for: as MackBricks' middle segments,
    // a sleeper in the double crossover's dead centre)
    const j = joinedEnds(routes), baseAEnds = bought.filter((bs) => bs.kind === BRICKTRACKS_SWITCH_BASE_A).flatMap((bs) => bs.legs.map((lg) => routePose(lg, routeLength(lg))));
    const atBaseA = (P: Pose) => baseAEnds.some((q) => Math.hypot(q[0] - P[0], q[1] - P[1]) < 0.5);
    // (a curve on its own, spread evenly end to end, as the plan draws it: laid as a straight's are, an R40 curve of 22.5
    // degrees had two sleepers and 5 studs of bare rail at one end)
    const inWork = new Set([...sol.splits.flatMap((sp) => sp.routes), ...sol.crossings.flatMap((c) => [c.a.route, c.b.route])]);
    routes = routes.map((rt, i) => {
      const in0 = j.has(`${i}:start`) && !atBaseA(routePose(rt, 0)), in1 = j.has(`${i}:end`) && !atBaseA(routePose(rt, routeLength(rt)));
      return { ...rt, sleeperFrame: { s0: 0, L: routeLength(rt), in0, in1, ...(!in0 && !in1 && !inWork.has(i) && rt.segments.every((sg) => sg.kind === 'arc') && { even: true }) } };
    });
  }
  // (guard rails and third rails: where each may run, clear of the other routes, worked out on the whole design so its parts agree)
  if (routes.some((rt) => rt.extra)) routes = markClear(routes, gauge + 24);
  // (guard rails and dual gauge on one route: the build lays both, the guard rails inside each running rail and the third rail beside one; the card allows one or the other)
  for (const id of new Set(routes.filter((rt) => rt.extra?.guard && dualBuilt(rt.extra, (rt.gauge ?? gauge) / 8 - 1)).map((rt) => rt.id.replace(/[~:]\d+$/, '')))) {
    bankWarnings.push(`${id} has guard rails and dual gauge: both are built, the guard rails inside each running rail and the third rail beside one, so they can clash (turn one off)`);
  }
  // (a third rail runs on through track that crosses it (extrarails.ts DUAL_CROSS); through points, beside track alongside
  // and across a shallow crossing it's left out, and it's said: where, and that narrow-gauge trains can't run there)
  for (const rt of routes) {
    const xr = rt.extra;
    if (!dualBuilt(xr, (rt.gauge ?? gauge) / 8 - 1) || !xr?.clearDual) continue;
    const lo = Math.min(xr.from, xr.to), hi = Math.max(xr.from, xr.to), gaps: [number, number][] = [];
    let at = lo;
    for (const [a, b] of xr.clearDual) { if (a - at > 8 && a <= hi) gaps.push([at, a]); at = Math.max(at, b); }
    if (hi - at > 8) gaps.push([at, hi]);
    const dr = xr.to >= xr.from ? 1 : -1;
    for (const [a, b] of gaps) {
      const q = routePose(rt, Math.max(0, Math.min(routeLength(rt), (((a + b) / 2) - xr.from) * dr)));
      // (centred: its two rails are left out through every set of points)
      if (xr.dualShared === 'centre') bankWarnings.push(`dual gauge with the narrow gauge centred isn't built through points, beside track running alongside, or across track crossing at under ${DUAL_CROSS}°: the narrow gauge's rails of ${rt.id.split(':')[0]} are left out for ${((b - a) / 8).toFixed(0)} studs at ${(q[0] / 8).toFixed(0)}, ${(q[1] / 8).toFixed(0)} (studs), and narrow-gauge trains can't run through there`);
      else bankWarnings.push(`dual gauge isn't built through points (but where the branch leaves on the third rail's side, crossing it at ${DUAL_CROSS}° or more), beside track running alongside, or across track crossing at under ${DUAL_CROSS}°: the third rail of ${rt.id.split(':')[0]} is left out for ${((b - a) / 8).toFixed(0)} studs at ${(q[0] / 8).toFixed(0)}, ${(q[1] / 8).toFixed(0)} (studs), and narrow-gauge trains can't run through there`);
    }
  }
  // (expert, stage 5b: check rails added by hand, as the solver's are)
  sol = handChecks(routes, sol, gauge / 2, solverOpts);
  // (double and single slips, found in the routes: their points, levers and check rails as the reference's are, worked
  // out from the crossing and the slip roads (switch/dslip.ts), the hand edits over them)
  // (slipLevers 'reference': each lever where the reference's is, measured past the sleepers' ends, half their length)
  // (a double slip's two sets of points at each end: thrown together in the 3D view, as the real one's are, both
  // leading to the same track beyond: each one's mate, by their keys. Which end: the side of the crossing its toe is
  // on, along the line between the two tracks)
  const mates = new Map<string, string>();
  { const slips = findDoubleSlips(routes, sol);
    for (const sl of slips) {
      const h = (sl.bisector * Math.PI) / 180, side = (st: typeof sl.sets[number]) => { const [x, y] = st.key.split(',').map(Number); return Math.sign(-(x - sl.centre[0]) * Math.sin(h) + (y - sl.centre[1]) * Math.cos(h)); };
      for (const a of sl.sets) for (const b2 of sl.sets) if (a.key !== b2.key && side(a) === side(b2) && sl.sets.filter((st) => side(st) === side(a)).length === 2) mates.set(a.key, b2.key);
    }
    if (slips.length) Object.assign(tw, underHand(tw, slipTrackwork(routes, sol, slips, o.slipLevers === 'reference' ? { reference: { edge: gauge / 2 + 12 } } : o.slipLevers === 'straight' ? { straight: true } : {}))); }
  // What the canvas draws over the track, in mm: flangeway cuts, check rails,
  // rail crossings and points.
  const g = gauge / 2, gOf = (i: number) => railOffsetOf(routes[i], g);
  const along = (i: number, off: number, s0: number, s1: number) => {
    const n = Math.max(2, Math.ceil(s1 - s0));
    return Array.from({ length: n + 1 }, (_, k) => railPoint(routes[i], s0 + ((s1 - s0) * k) / n, off));
  };
  const items: TrackworkItem[] = [];
  // Flangeway cuts lengthened by hand: the rail head cut down to the
  // flangeway's depth on along each end.
  const grooveCuts: Man[] = [], grooveKeeps: Man[] = [], forceWarnings: string[] = [];
  const scad0 = new Scad(w);
  for (const gr of sol.grooves) {
    const g = gOf(gr.route), mid = railPoint(routes[gr.route], (gr.s0 + gr.s1) / 2, gr.side * g), key = keyOf(mid), e = tw.groove?.[key] ?? {};
    const d0 = Math.max(0, e.d0 ?? 0), d1 = Math.max(0, e.d1 ?? 0);
    const a0 = Math.max(0, gr.s0 - d0), a1 = Math.min(routeLength(routes[gr.route]), gr.s1 + d1);
    items.push({ kind: 'groove', key, at: mid, len: a1 - a0, pts: along(gr.route, gr.side * g, a0, a1), routes: [routes[gr.route].id, routes[gr.by].id] });
    const head = scad0.square([3.6, o.flangewayDepth + 1]).translate([gr.side * g - 1.8, PLATE_H + 6.4 - o.flangewayDepth]);
    // (expert, stage 5b: the rail runs through, uncut: kept out of the other route's flangeway; or an open frog, the
    // cut down to the bed's top all along it)
    if (e.through) { forceWarnings.push(`at ${(mid[0] / 8).toFixed(0)}, ${(mid[1] / 8).toFixed(0)} (studs) ${routes[gr.route].id.replace(/[~:]\d+$/, '')}'s rail runs through the frog by hand: wheels on ${routes[gr.by].id.replace(/[~:]\d+$/, '')} can't pass there`); grooveKeeps.push(sweepRoute(scad0, scad0.square([3.6, 8]).translate([gr.side * g - 1.8, PLATE_H - 0.5]), routes[gr.route], Math.max(0, gr.s0 - 0.5), Math.min(routeLength(routes[gr.route]), gr.s1 + 0.5))); continue; }
    if (e.open) { grooveCuts.push(sweepRoute(scad0, scad0.square([3.4, 8]).translate([gr.side * g - 1.7, PLATE_H]), routes[gr.route], a0, a1)); continue; }
    if (d0 > 0) grooveCuts.push(sweepRoute(scad0, head, routes[gr.route], a0, gr.s0));
    if (d1 > 0) grooveCuts.push(sweepRoute(scad0, head, routes[gr.route], gr.s1, a1));
  }
  // (expert, stage 5b: gaps cut through a rail by hand, down to the bed's top: each one an item on the plan)
  routes.forEach((rt, ri) => {
    const h = rt.hand;
    if (!h?.gaps?.length && !h?.outs?.length) return;
    const L = routeLength(rt), fwd = handForward(h), g = gOf(ri);
    // (stage 3: a stretch of one running rail taken out, as a gap is cut: the rail's whole width above the bed, all along it)
    for (const o of h.outs ?? []) {
      const a = Math.max(0, Math.min(handS(h, o.a), handS(h, o.b))), b = Math.min(L, Math.max(handS(h, o.a), handS(h, o.b))), sd = fwd ? o.side : -o.side;
      if (b - a < 0.01) continue;
      const cs = scad0.square([6.4, 8]).translate([sd * g - 3.2, PLATE_H]);
      grooveCuts.push(sweepRoute(scad0, cs, rt, a, b));
      // (taken out to the track's end: the rail's stub that runs on into its end connector goes too, else it's left loose)
      for (const [at, out] of [[0, a < 0.01], [L, b > L - 0.01]] as const) {
        if (!out) continue;
        const p0 = routePose(rt, at), p1 = routePose(rt, at === 0 ? Math.min(1, L) : Math.max(0, L - 1)), len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || 1;
        const dx = ((p0[0] - p1[0]) / len) * (at === 0 ? 1 : -1), dy = ((p0[1] - p1[1]) / len) * (at === 0 ? 1 : -1), STUB = 6;
        // (a straight 6 mm on from the end, the way the track runs out of it)
        const from: Pose = at === 0 ? [p0[0] + dx * STUB, p0[1] + dy * STUB, p0[2]] : [p0[0], p0[1], p0[2]];
        grooveCuts.push(sweepRoute(scad0, cs, { id: `${rt.id}~stub`, start: from, segments: [{ kind: 'straight', length: STUB }] }, 0, STUB));
      }
    }
    for (const gp of h.gaps ?? []) {
      const at = handS(h, gp.at);
      if (at < 0 || at > L) continue;
      for (const sd of gp.side ? [fwd ? gp.side : -gp.side] : [-1, 1]) {
        // (the rail's whole width above the bed: 3 mm either side of its line at its foot)
        const cs = scad0.square([6.4, 8]).translate([sd * g - 3.2, PLATE_H]);
        grooveCuts.push(sweepRoute(scad0, cs, rt, Math.max(0, at - gp.w / 2), Math.min(L, at + gp.w / 2)));
      }
    }
  });
  // Points moved along by hand, taken out, or forced.
  const splitAt = (sp: typeof sol.splits[number]) => railPoint(routes[sp.routes[0]], sp.merge ? sp.spans[0][1] : sp.spans[0][0], 0);
  const idsOf = (rs: number[]) => rs.map((r) => routes[r].id);
  for (const sp of sol.splits) {
    const at = splitAt(sp), key = keyOf(at), h = (routePose(routes[sp.routes[0]], sp.merge ? sp.spans[0][1] : sp.spans[0][0])[2] * Math.PI) / 180, k = sp.merge ? -1 : 1;
    // (dir: the way "moved along" goes, on the plan)
    items.push({ kind: 'points', key, at, pts: [at], toe: tw.points?.[key]?.toe ?? 0, dir: [-Math.sin(h) * k, Math.cos(h) * k], routes: idsOf(sp.routes), ...(sp.forced && { forced: true }), ...(mates.has(key) && { mate: mates.get(key) }) });
  }
  // (mixed gauges: points between routes of different gauges aren't built; said, with where and which routes)
  for (const sp of sol.refused ?? []) {
    const at = splitAt(sp), [ra, rb] = sp.routes.map((ri) => routes[ri]), name = (rt: Route) => `${rt.id.replace(/[:~]\d+$/, '')} (${(rt.gauge ?? gauge) / 8 - 1} studs)`;
    // (a narrow gauge's points on dual-gauge track: built only where the branch leaves on the shared rail's side)
    if (sp.dual) forceWarnings.push(`narrow-gauge points on dual-gauge track are built only where the branch leaves on the side of the rail both gauges share${sp.dual === 'centre' ? ' (here none is shared: the narrow gauge is up the middle)' : ''}: the points of ${name(ra)} and ${name(rb)} at ${(at[0] / 8).toFixed(0)}, ${(at[1] / 8).toFixed(0)} (studs) aren't built; the rails run through as plain track, and trains can't choose their way`);
    else forceWarnings.push(`points between tracks of different gauges aren't built: ${name(rb)} ${sp.merge ? 'ends' : 'starts'} on ${name(ra)} at ${(at[0] / 8).toFixed(0)}, ${(at[1] / 8).toFixed(0)} (studs); its rails run on to it as plain track, and trains can't take the turn`);
  }
  for (const sp of sol.dropped ?? []) { if (sol.refused?.includes(sp)) continue; const at = splitAt(sp); items.push({ kind: 'points', key: keyOf(at), at, pts: [at], off: true, routes: idsOf(sp.routes) }); }
  // (near misses: where points could be forced, unless they are; and a warning where they're forced but too far off to build)
  for (const c of sol.near ?? []) {
    const key = keyOf(c.at), forced = splitEdits.force!(c.at);
    if (sol.splits.some((sp) => sp.forced && keyOf(splitAt(sp)) === key)) continue;
    const why = `${routes[c.routes[1]].id}'s ${c.end} is ${c.lat.toFixed(2)} mm off ${routes[c.routes[0]].id} and ${c.angle.toFixed(2)}° off its heading${c.opposite ? ' (back along it)' : ''}`;
    items.push({ kind: 'points', key, at: c.at, pts: [c.at], routes: idsOf(c.routes), cand: { ok: c.ok, why }, ...(forced && { forced: true }) });
    if (forced && !c.ok) forceWarnings.push(`points forced at ${key}: ${why}; they need it within ${FORCE_LAT} mm and ${FORCE_ANGLE}° (redraw it to start on the track): not built`);
  }
  const overlay: Overlay = { grooves: [], checkRails: [], crossings: sol.crossings.map((c) => c.point), splits: sol.splits.map(splitAt), grips: [], items, issues: [] };
  // (for cut paths: the grid they're drawn on, and what they keep clear of: each points' blades, from the toe to past
  // the heel along both its routes and out to the rails; and every rail crossing)
  const bladeLine = (r: number, a: number, b2: number) => { const L = routeLength(routes[r]), s0 = Math.max(0, a), s1 = Math.min(L, b2), n = Math.max(1, Math.ceil((s1 - s0) / 8)); return Array.from({ length: n + 1 }, (_, k) => railPoint(routes[r], s0 + ((s1 - s0) * k) / n, 0)); };
  overlay.cutting = { grid: gridPose, railG: g, no: { blades: sol.splits.flatMap((sp) => sp.routes.map((r, n) => ({ line: bladeLine(r, sp.spans[n][0], sp.spans[n][1]), half: gOf(r) + 4 }))), frogs: sol.crossings.map((c) => c.point) } };
  return { routes, sol, solverOpts, tw, items, overlay, grooveCuts, grooveKeeps, forceWarnings, bankWarnings, bought, gridPose, metDesign };
}

/**
 * The design with its train tracks where the build has them, moved to meet (meetRoutes' moves, by the routes' ids: a
 * track's pieces, "id:k", "id~k", all move as one). Unmoved, the same design.
 */
function movedDesign(design: Design, routes: Route[], moves: (Move | undefined)[]): Design {
  const byId = new Map<string, Move>();
  routes.forEach((rt, i) => { const mv = moves[i]; if (mv) byId.set(rt.id.replace(/([:~]\d+)+$/, ''), mv); });
  if (!byId.size) return design;
  return { ...design, routes: design.routes.map((r, i) => {
    const mv = isMono(r) ? undefined : byId.get(r.name || String(i));
    if (!mv) return r;
    const p = movePose(mv, [r.x * STUD, r.y * STUD, r.heading]);
    return { ...r, x: p[0] / STUD, y: p[1] / STUD, heading: p[2] };
  }) };
}

/** Apply the check rail edits to a solution's check rails (in place), noting each for the Trackwork panel. */
/**
 * (expert, stage 5b) The check rails added by hand (Route.hand.checks) put with the solver's: inside the rail on their
 * side, the design's flangeway from its head, checkRailW wide. No route with any: the solution as it was.
 */
function handChecks(routes: Route[], sol: Solution, g: number, so: { flangeway: number; checkRailW: number }): Solution {
  if (!routes.some((rt) => rt.hand?.checks?.length)) return sol;
  const more: CheckRail[] = [];
  routes.forEach((rt, i) => {
    const h = rt.hand;
    if (!h?.checks?.length) return;
    const L = routeLength(rt), fwd = handForward(h), gi = railOffsetOf(rt, g);
    for (const c of h.checks) {
      const a = handS(h, c.a), b = handS(h, c.b), s0 = Math.max(0, Math.min(a, b)), s1 = Math.min(L, Math.max(a, b));
      if (s1 - s0 < 12) continue;
      const side = (fwd ? c.side : -c.side) as -1 | 1, fw = c.fw ?? so.flangeway;
      more.push({ route: i, side, s0, s1, offset: side > 0 ? gi - SOLVER_DEFAULTS.headHw - fw - so.checkRailW : -gi + SOLVER_DEFAULTS.headHw + fw, width: so.checkRailW });
    }
  });
  return more.length ? { ...sol, checkRails: [...sol.checkRails, ...more] } : sol;
}
function editChecks(items: TrackworkItem[], tw: Trackwork, rs: Route[], checks: CheckRail[], idOf = (rt: Route) => rt.id) {
  const out = checks.flatMap((cr) => {
    const mid = railPoint(rs[cr.route], (cr.s0 + cr.s1) / 2, cr.offset + cr.width / 2), key = keyOf(mid), e = tw.check?.[key] ?? {};
    const between = [idOf(rs[cr.route]), ...(cr.by !== undefined ? [idOf(rs[cr.by])] : [])];
    if (e.off) { items.push({ kind: 'check', key, at: mid, pts: [], off: true, len: cr.s1 - cr.s0, routes: between }); return []; }
    const m = { ...cr, s0: cr.s0 - (e.d0 ?? 0), s1: cr.s1 + (e.d1 ?? 0), offset: cr.offset - cr.side * (e.shift ?? 0) };
    const n = Math.max(2, Math.ceil(m.s1 - m.s0));
    items.push({ kind: 'check', key, at: mid, len: m.s1 - m.s0, routes: between, pts: Array.from({ length: n + 1 }, (_, k) => railPoint(rs[m.route], m.s0 + ((m.s1 - m.s0) * k) / n, m.offset + m.width / 2)) });
    return [m];
  });
  checks.splice(0, checks.length, ...out);
}

/** A points set's lever, as planned (switch/base.ts): what its item and keep-outs are made from. */
interface LeverPlan {
  throwDir: number; leverX: number; throwY: number; leverY?: number; corner?: boolean; forkX?: number; throwStockX: number; throwEdgeX: number; leverMinD: number; tineLen: number; pivotPt: [number, number];
  ra: Route; rb: Route; sHeel: number; sToe?: number; heels?: [number, number]; joined?: boolean; leverTravel: number; fixed?: number; three?: { S: Route; own?: boolean }; fdb?: { pivot: [number, number]; post: [number, number]; /** how far its plate is kept off the middle of another track's rail */ hw: number }[];
}
/**
 * A plate-style points set's keep-outs, where no cut goes: the slider's tunnel, from past the far blade to the stock
 * rail (the rod and its walls, 6 mm either side of its line), the arm out to its end (3 studs wide, with the lever's
 * opening), and the pins the blades turn on (and a little bed round them); under the loose blades is fine.
 * swing: and each moving blade as it swings (a double slip's own sections, slipcuts.ts: cut clear of everything that
 * moves): its plate's half-width and 2 mm round its line from pin to tip, as it lies and turned its throw either way.
 */
function leverKeeps(G: number, P: Pose, v: LeverPlan, swing = false): Keep[] {
  const out: Keep[] = [];
  if ((v as { nail?: boolean }).nail && !swing) return out;
  const wd = (x: number, y: number) => poseToWorld(P, [x, y]);
  const xOut = v.throwDir * Math.ceil((v.throwDir * (v.leverX + v.throwDir * 10)) / 8 - 1e-6) * 8, hw = 12;
  if (!(v as { nail?: boolean }).nail) {
    const keep = (q: [number, number], r: number): Keep => [q[0], q[1], r, r];
    // (the tunnel's far end: past the far post by the slider's travel, and its wall (base.ts fdbSlot2d); as far as
    // past the far rail where the plan doesn't say: a cut can go close by it, between a double slip's points)
    const posts = (v.fdb ?? []).filter((_, b) => b !== v.fixed).map((f) => f.post[0]);
    const far = posts.length ? (v.throwDir > 0 ? Math.min(...posts) : Math.max(...posts)) - v.throwDir * (v.leverTravel + 6) : v.throwStockX - v.throwDir * (2 * G + 16);
    for (let x = far; v.throwDir * (x - v.throwStockX) < 0; x += v.throwDir * 4) out.push(keep(wd(x, v.throwY), 6.5));
    for (let x = v.throwStockX; v.throwDir * x <= v.throwDir * xOut + 1e-9; x += v.throwDir * 4) out.push(keep(wd(x, v.throwY), hw + 1));
    // (where the plan put them: moved, clear of other track running past)
    for (const b of [0, 1]) if (b !== v.fixed) { const q = v.fdb?.[b].pivot ?? railPoint(v.three ? v.three.S : b === 0 ? v.ra : v.rb, v.sHeel - 4, (b === 0 ? 1 : -1) * (7 - G)); out.push(keep(wd(q[0], q[1]), 6)); }
    // (the lever in a housing at a corner: nor the run along to it with the tie-rod, nor the arm round the lever there)
    if (v.corner && v.leverY !== undefined && v.forkX !== undefined) {
      const ly = v.leverY, dy = Math.sign(ly - v.throwY);
      for (let y = v.throwY; dy * (y - ly) <= 0; y += dy * 4) out.push(keep(wd(v.forkX, y), 13));
      for (let x = v.throwStockX; v.throwDir * x <= v.throwDir * xOut + 1e-9; x += v.throwDir * 4) out.push(keep(wd(x, ly), hw + 1));
    }
  }
  if (swing) for (const [b, f] of ((v.fdb ?? []) as { pivot: [number, number]; tip?: [number, number]; ang?: number; hw?: number }[]).entries()) {
    if (b === v.fixed || !f?.tip) continue;
    const r = (f.hw ?? 3) + 2, len = Math.hypot(f.tip[0] - f.pivot[0], f.tip[1] - f.pivot[1]), n = Math.max(1, Math.ceil(len / 3));
    for (const a of [0, f.ang ?? 0, -(f.ang ?? 0)]) { const c = Math.cos((a * Math.PI) / 180), sn = Math.sin((a * Math.PI) / 180);
      for (let k = 0; k <= n; k++) { const dx = ((f.tip[0] - f.pivot[0]) * k) / n, dy = ((f.tip[1] - f.pivot[1]) * k) / n, q = wd(f.pivot[0] + dx * c - dy * sn, f.pivot[1] + dx * sn + dy * c); out.push([q[0], q[1], r, r]); } }
  }
  return out;
}
/** A points set's lever on the plan (it can be dragged there). avoid: (the plate-style) where no cut goes, its parts' keep-outs added; G: the rails' offset. */
function leverItem(items: TrackworkItem[], tw: Trackwork, avoid: Keep[] | undefined, G: number, key: string, P: Pose, v: LeverPlan) {
  if ((v as { nail?: boolean }).nail) return; // (a nail switch: no lever to place)
  const wd = (x: number, y: number) => poseToWorld(P, [x, y]);
  // (one of a three-way's two levers: the left blade's is on the left, the right one's on the right)
  const blade = v.three?.own ? (v.throwDir < 0 ? 'left' as const : 'right' as const) : undefined;
  const ed = blade ? tw.throw?.[key]?.each?.[blade] ?? (tw.throw?.[key]?.leverOffset !== undefined ? tw.throw[key] : undefined) : tw.throw?.[key];
  // (pts: the arm's outline, as built: from the stock rail out to the stud line past the lever, 3 studs wide)
  const xOut = v.throwDir * Math.ceil((v.throwDir * (v.leverX + v.throwDir * 10)) / 8 - 1e-6) * 8, hw = 12;
  // (the plate-style: no cut through the slider's tunnel, from past the far blade to the stock rail (the rod and
  // its walls, 6 mm either side of its line), nor the arm out to its end (3 studs wide, with the lever's
  // opening), nor the pins the blades turn on (and a little bed round them); under the loose blades is fine)
  if (avoid) avoid.push(...leverKeeps(G, P, v));
  // (the lever in a housing at a corner: the arm's outline an L, along the run to the lever)
  const ly = v.corner && v.leverY !== undefined ? v.leverY : v.throwY, xr = v.forkX !== undefined ? v.forkX - v.throwDir * 12 : v.throwStockX;
  const pts: [number, number][] = ly === v.throwY ? [wd(v.throwStockX, v.throwY - hw), wd(xOut, v.throwY - hw), wd(xOut, v.throwY + hw), wd(v.throwStockX, v.throwY + hw)]
    : (() => { const s = Math.sign(ly - v.throwY); return [wd(v.throwStockX, v.throwY - s * hw), wd(xOut, v.throwY - s * hw), wd(xOut, ly + s * hw), wd(v.throwStockX, ly + s * hw), wd(v.throwStockX, ly - s * hw), wd(xr, ly - s * hw), wd(xr, v.throwY + s * hw), wd(v.throwStockX, v.throwY + s * hw)]; })();
  items.push({ kind: 'throw', key, at: wd(v.leverX, ly), pts,
    lever: { frame: P, side: v.throwDir, stockX: Math.abs(v.throwStockX), edge: Math.abs(v.throwEdgeX), minD: Math.abs(v.leverMinD), pivotY: v.pivotPt[1], maxTine: v.pivotPt[1] - 12.5,
      leverOffset: Math.round((Math.abs(v.leverX) - Math.abs(v.throwEdgeX)) * 100) / 100, springLength: Math.round(v.tineLen * 100) / 100, edited: !!ed, ...(blade && { blade }) } });
}

/** The switches' parameters (switch/base.ts BaseParams) from the piece options. alone: the ballast printed apart, alone. */
function switchParams(o: PieceOptions, gaugeStuds: number, alone: boolean) {
  return { ...BASE_DEFAULTS, ...o, gaugeStuds, studGrip: o.grip ?? 'edges', pointsPieces: o.pointsPieces ?? 1,
    generateBallast: o.ballast !== 'none', ballastBuddy: o.ballast === 'buddy', bottomStyle: o.bottomStyle,
    // (a floor under the moving parts only with the lid over them: otherwise they go in from below, through their pockets)
    ...(o.pointsModule === 'layers' && o.ballast !== 'none' && { mechFloor: 1.2 }), endSupports: o.endSupports !== false,
    throwModule: o.throwStyle === 'bracket', mechStyle: (o.mechStyle === 'tines' ? 'tines' : 'plates') as 'tines' | 'plates', // (anything else, an older name included: the default)
    throwStand: o.throwStyle === 'stand', throwNail: o.throwStyle === 'nail', throwBt: o.throwStyle === 'bricktracks', ...(o.btEyeHole !== undefined && { btEyeHole: o.btEyeHole }), boxedThrow: o.boxedThrow ?? 'slider', throwAction: o.throwAction ?? 'detent', bladeStyle: o.bladeStyle ?? 'simple',
    bladeLip: o.bladeLip === 'front' ? 'front' as const : 'pin' as const, // (unset, an older design: the snap lip on the pin)
    ...(alone && { ballastOnly: o.trackFitTol ?? 0.2 }) };
}
type SwitchParams = ReturnType<typeof switchParams>;

/**
 * Two stretches of track side by side closer than their sleepers' length, nearly parallel: drawn over each other,
 * not a crossing (those cross at an angle) nor a switch (those part at its toe): trains on them would hit. Where
 * they are (mm), one spot for each place.
 */
function tracksOverEachOther(routes: Route[], sol: { splits: Split[]; dropped?: Split[] }, gap: number) {
  const step = 8, cos15 = Math.cos((15 * Math.PI) / 180), mixed = routes.some((rt) => rt.gauge !== undefined);
  const ends = routes.flatMap((rt) => [routePose(rt, 0), routePose(rt, routeLength(rt))]);
  // (where two routes join end to end, or a route's end lies on another: the same track carrying on, or a switch)
  const joints = ends.filter((e, i) => ends.some((f, j) => j !== i && Math.hypot(e[0] - f[0], e[1] - f[1]) < 1));
  // (where a switch's routes part, or would have (taken out): they're side by side by nature until they're a
  // sleeper's length apart, however gently they part; that far from the toe, and a little more, they're left alone)
  const parts = [...sol.splits, ...(sol.dropped ?? [])].map((sp) => {
    const [i, j] = sp.routes, toe = routePose(routes[i], sp.merge ? sp.spans[0][1] : sp.spans[0][0]), rj = routes[j], Lj = routeLength(rj);
    let d = 0;
    for (let t = 0; t <= Lj; t += step) { const sj = sp.merge ? Lj - t : t, q = routePose(rj, sj); d = Math.hypot(q[0] - toe[0], q[1] - toe[1]); if (Math.abs(routeLat(routes[i], [q[0], q[1]])) >= gap) break; }
    return { i, j, toe, r: d + 2 * gap };
  });
  // (mixed gauges: a narrower track that leaves a wider one's end from within it (route.ts hostedEnds: the narrow gauge
  // out of a dual-gauge track) parts from it side by side as a switch's routes do, on fixed rails)
  if (mixed) for (const h of hostedEnds(routes, routes.map((rt) => railOffsetOf(rt, (gap - 24) / 2)))) {
    const rj = routes[h.route], Lj = routeLength(rj), toe = routePose(rj, h.end === 'start' ? 0 : Lj);
    let d = 0;
    for (let t = 0; t <= Lj; t += step) { const q = routePose(rj, h.end === 'start' ? t : Lj - t); d = Math.hypot(q[0] - toe[0], q[1] - toe[1]); if (Math.abs(routeLat(routes[h.host], [q[0], q[1]])) >= gap) break; }
    parts.push({ i: h.host, j: h.route, toe, r: d + 2 * gap });
  }
  // (and with them every route of the switches near it: a tandem's or a curve's switches' branches part side by side too)
  const groups = parts.map((pt) => ({ ...pt, rs: new Set(parts.filter((o2) => Math.hypot(o2.toe[0] - pt.toe[0], o2.toe[1] - pt.toe[1]) < pt.r + o2.r).flatMap((o2) => [o2.i, o2.j])) }));
  const parting = (p: number[], q: number[]) => groups.some((pt) => pt.rs.has(p[4]) && pt.rs.has(q[4])
    && Math.hypot(p[0] - pt.toe[0], p[1] - pt.toe[1]) < pt.r && Math.hypot(q[0] - pt.toe[0], q[1] - pt.toe[1]) < pt.r);
  const near = (q: number[], ps: number[][], r: number) => ps.some((e) => Math.hypot(e[0] - q[0], e[1] - q[1]) < r);
  const pts = routes.flatMap((rt, i) => { const L = routeLength(rt), out: number[][] = []; for (let s0 = 0; s0 <= L; s0 += step) { const q = routePose(rt, s0); out.push([q[0], q[1], q[2], s0, i]); } return out; })
    .filter((q) => !near(q, joints, 3 * gap));
  const spots: number[][] = [];
  for (let a2 = 0; a2 < pts.length; a2++) for (let b2 = a2 + 1; b2 < pts.length; b2++) {
    const p = pts[a2], q = pts[b2];
    // (closer than their sleepers: half of each one's, mixed gauges)
    const gap2 = mixed ? (sleeperLenOf(routes[p[4]], gap) + sleeperLenOf(routes[q[4]], gap)) / 2 : gap;
    // (a hundredth of a mm short of it counts as not closer: two tracks exactly a sleeper's length apart, sleeper ends touching, came out a hair under on a curve)
    if (Math.abs(p[0] - q[0]) > gap2 || Math.abs(p[1] - q[1]) > gap2 || Math.hypot(p[0] - q[0], p[1] - q[1]) >= gap2 - 0.01) continue;
    if (p[4] === q[4] && Math.abs(p[3] - q[3]) < 4 * gap) continue; // (the same stretch of one route)
    if (Math.abs(heightAt(routes[p[4]], p[3]) - heightAt(routes[q[4]], q[3])) >= GRADE_APART) continue; // (one over the other, on a grade)
    if (parting(p, q)) continue;
    if (Math.abs(Math.cos(((p[2] - q[2]) * Math.PI) / 180)) < cos15) continue; // (crossing at an angle: a crossing)
    if (!near(p, spots, 4 * gap)) spots.push([...p, q[4]]);
  }
  return spots;
}

/** Is q (mm) on the bed of rt between b0 and b1 (half: how far its bed reaches each side)? Not on its very edge or ends. */
const inBed = (q: [number, number], rt: Route, b0: number, b1: number, half: number, h?: number) => {
  const t = routeSOf(rt, q);
  return t > b0 + 1 && t < b1 - 1 && Math.abs(routeLat(rt, q)) < half - 1 && (h === undefined || Math.abs(h - heightAt(rt, t)) < GRADE_APART);
};
/**
 * Do the beds of two stretches of track (route A from a0 to a1, B from b0 to b1, mm) lie over each other? half: how far a
 * bed reaches each side. Not where one only runs on from the other's end, nor passing over it on a grade.
 */
export function bedsMeet(A: Route, a0: number, a1: number, B: Route, b0: number, b1: number, half: number): boolean {
  const over = (P: Route, p0: number, p1: number, Q: Route, q0: number, q1: number) => {
    for (let s = p0; s <= p1 + 1e-6; s += 4) for (let o = -half; o <= half + 1e-6; o += 8) if (inBed(railPoint(P, Math.min(s, p1), o), Q, q0, q1, half, heightAt(P, s))) return true;
    return false;
  };
  return over(A, a0, a1, B, b0, b1) || over(B, b0, b1, A, a0, a1);
}
/** Points over a switch's levers' arms (mm, the design's), each out to the stud line its arm ends on: none for a nail switch. */
function armPoints(sw: SwitchPiece): [number, number][] {
  const w = sw.plan.g.armW, out: [number, number][] = [];
  for (const v of sw.plan.sets) {
    if ((v as { nail?: boolean }).nail) continue;
    const end = v.leverX + v.throwDir * 10, xo = v.throwDir * Math.ceil((v.throwDir * end) / STUD - 1e-6) * STUD, ys = [v.throwY, v.leverY ?? v.throwY];
    const rects = [[v.throwStockX, xo, Math.min(...ys) - w / 2, Math.max(...ys) + w / 2], ...(v.farRect ? [v.farRect] : [])];
    for (const [xa, xb, ya, yb] of rects) for (let x = Math.min(xa, xb); x <= Math.max(xa, xb) + 1e-6; x += 4) for (let y = ya; y <= yb + 1e-6; y += 4) out.push(poseToWorld(sw.pose, [x, y]) as [number, number]);
  }
  return out;
}

/** A solid's size as a cache key's part: its volume, and its supports' (carried with it, not in its own). */
const sizeKey = (m: Man) => `${m.volume().toFixed(3)}+${(supportsOf(m)?.volume() ?? 0).toFixed(3)}`;
/** A part's corners with its supports' (x, y, z each): what lies on the print bed. */
function cornersOf(m: Man): Float32Array {
  const sp = supportsOf(m), ms = [m, ...(sp ? [sp] : [])].map((x) => x.getMesh());
  const out = new Float32Array(ms.reduce((t, g) => t + (g.vertProperties.length / g.numProp) * 3, 0));
  let k = 0;
  for (const g of ms) for (let i = 0; i < g.vertProperties.length; i += g.numProp) { out[k++] = g.vertProperties[i]; out[k++] = g.vertProperties[i + 1]; out[k++] = g.vertProperties[i + 2]; }
  return out;
}
/** The cut context for a build: its points kept clear, its joints, and the cutters (fitter, bedCut, whole). fdbPoints: the plate-style blades. */
/** (mm3) A body of a cut part smaller than this, not one with the rest, is a bit a cut left loose (cutContext rehome); bigger, a part of its own (bodies: 600). */
const LOOSE_BIT = 600;
/** (mm3) A part with no body as big as this is none: ends of rails' tongues or strips along a cut (35 to 68). Small parts at a track's end are bigger, and stay. */
const NO_PART = 80;
/** (mm) As far round a bit as a stepped path's gap (0.1: pathsplit.ts splitOnPath) and a hair into the part across it. */
const PATH_GAP = 0.12;
/** (mm3) A loose body of a part smaller than this is a chip, dropped from the part (viewOf): nothing to print. */
const CHIP_DROP = 2;
/** (mm) How far from its rail's middle a rail-end tongue joint reaches at a blade's plate's height: to the outside of its track, and to the inside (the other way round where it leans, track.ts tongueLeans). */
const TONGUE_FOOT = [3, 2];
function cutContext(w: Wasm, scad: Scad, o: PieceOptions, track: Track, routes: Route[], splits: Split[], crossings: [number, number][], fdbPoints: boolean) {
  // (a part fits the bed if it does turned any way, corner to corner too (geom/bedfit.ts): its file is its own, and
  // it's laid on the bed however it goes. Its box as it lies in the design first: most parts fit so, and need no more)
  const fits = new WeakMap<Man, BedFit>();
  const fitOf = (m: Man): BedFit => {
    let f = fits.get(m);
    if (f) return f;
    const b = m.boundingBox(), bw = b.max[0] - b.min[0], bh = b.max[1] - b.min[1];
    if (bw <= o.printBedX && bh <= o.printBedY) f = { fits: true, angle: 0, square: true, size: [bw, bh], over: Math.max(bw / o.printBedX, bh / o.printBedY) };
    else if (bw <= o.printBedY && bh <= o.printBedX) f = { fits: true, angle: 90, square: true, size: [bh, bw], over: Math.max(bh / o.printBedX, bw / o.printBedY) };
    else f = bedFit(cornersOf(m), o.printBedX, o.printBedY, 3);
    fits.set(m, f);
    return f;
  };
  const fitsBed = (m: Man) => fitOf(m).fits;
  /** How far a part's file is turned to lie within the bed (degrees): 0 for one that fits as it is or a quarter turn round, or not at all. */
  const turnOf = (m: Man) => { const f = fitOf(m); return f.fits && !f.square ? f.angle : 0; };
  /** A part's tightest box, turned any way (mm, the longer side first): what's said of one too big. */
  const tightOf = (m: Man) => tightBox(cornersOf(m), 3).size;
  const bp = (o.baseplate ?? 0) * 8;
  // (how far each side of a centre line the track's base reaches: its sleepers, or its widest ballast layer)
  // (the widest track's, mixed gauges)
  const slMax = Math.max(...routes.map((rt) => sleeperLenOf(rt, track.c.sleeperLen)), track.c.sleeperLen);
  const bandOf = (sl: number) => (o.ballast === 'buddy' ? sl + 32 : o.ballast === 'ballast' ? sl + 16 : sl) / 2;
  // (bandHalf0: the design's own, which each route's is worked out from where it matters: sections.ts)
  const bandHalf = bandOf(slMax), bandHalf0 = bandOf(track.c.sleeperLen);
  // (what the joints stick out past a cut, both ends of a part: rail tongues, and the peg)
  const jointRoom = o.joint === 'butt' || o.joint === 'axle' ? 4 : o.joint === 'flataxle' ? 0 : 8;
  // (where no cut goes: the crossings, and every points set from before its toe to past its heels,
  // so a cut never runs through the blades' slots and leaves strips of track between them)
  // (a split along a path may go through a crossing, across its rails, as a cut down the middle of a crossover has to: only the points are kept clear)
  // (the plate-style blades lie on the bed, loose: a cut may go under them, clear of the pins at their heels and the
  // slider's tunnel and arm (kept clear as each lever's placed: leverItem))
  const pointsAvoid: Keep[] = [];
  // (the plate-style keep-outs are their parts' own (leverItem): the tines' points keep the whole set clear)
  const keepSet = (sp: Split) => {
    const rt = routes[sp.routes[0]], [a0, a1] = sp.spans[0];
    const [s0, s1] = [a0 - 8, a1 + 8];
    for (let s2 = s0; s2 <= s1 + 1e-9; s2 += 12) { const q = railPoint(rt, Math.max(0, Math.min(routeLength(rt), s2)), 0); pointsAvoid.push([q[0], q[1]]); }
  };
  if (!fdbPoints) splits.forEach(keepSet);
  /** (a set on tines of its own among blades on top, a double slip's or set by hand: the whole set kept clear, as the tines' are) at: its toe */
  const keepTines = (at: [number, number]) => { for (const sp of splits) { const rt = routes[sp.routes[0]], q = routePose(rt, sp.merge ? sp.spans[0][1] : sp.spans[0][0]); if (Math.hypot(q[0] - at[0], q[1] - at[1]) < 1) keepSet(sp); } };
  // (and no rail-end tongue beside the blades, from before the toe to past the heels, where a cut may go under them:
  // a tongue's head beside a stock rail is where a closed blade lies)
  const G0 = track.c.railOffset, zones = splits.flatMap((sp) => sp.routes.map((r, n) => {
    const rt = routes[r], [a0, a1] = sp.spans[n], s0 = sp.merge ? a0 - 12 : a0 - 8, s1 = sp.merge ? a1 + 8 : a1 + 12, L = routeLength(rt);
    const pts = Array.from({ length: 9 }, (_, k) => routePose(rt, Math.max(0, Math.min(L, s0 + ((s1 - s0) * k) / 8))));
    const pad = railOffsetOf(rt, G0) + 8, box = [Math.min(...pts.map((q) => q[0])) - pad, Math.min(...pts.map((q) => q[1])) - pad, Math.max(...pts.map((q) => q[0])) + pad, Math.max(...pts.map((q) => q[1])) + pad];
    return { rt, s0, s1, box };
  }));
  // (nor on a banked stretch, the rails there tilted: cut plain)
  const bankedRts = routes.filter(hasRoll), squareRts = routes.filter((rt) => rt.hand?.square);
  // (nor beside a loose blade's plate, wherever it swings, on any rail (blades: its outlines, as each lever's placed): the
  // foot of one on another track's rail past a double slip's heel stood 1 mm in the plate there, and the blade didn't go down.
  // Only what of the joint reaches past where that plate's kept off a rail, hw: with ballast none does, the rail's foot is wider)
  const blades: { box: number[]; plates: [number, number][][]; hw: number }[] = [];
  const byBlade: NoTongue = (q, lean) => {
    const near = blades.filter((v) => q[0] > v.box[0] - 8 && q[0] < v.box[2] + 8 && q[1] > v.box[1] - 8 && q[1] < v.box[3] + 8);
    return near.length > 0 && routes.some((rt) => {
      if (Math.abs(Math.abs(routeLat(rt, q)) - railOffsetOf(rt, G0)) > 0.05) return false;
      const P = routePose(rt, routeSOf(rt, q)), h = (P[2] * Math.PI) / 180, right = (q[0] - P[0]) * Math.cos(h) + (q[1] - P[1]) * Math.sin(h) > 0, [r, l] = right !== !!lean ? TONGUE_FOOT : [TONGUE_FOOT[1], TONGUE_FOOT[0]], at = (x: number, y: number): [number, number] => [q[0] + x * Math.cos(h) - y * Math.sin(h), q[1] + x * Math.sin(h) + y * Math.cos(h)];
      return arena(w, () => near.some((v) => [[v.hw, r], [-l, -v.hw]].some(([x0, x1]) => {
        if (x1 - x0 < 0.01) return false;
        const foot = new w.CrossSection([at(x0, -4), at(x1, -4), at(x1, 4), at(x0, 4)]);
        return v.plates.some((pl) => foot.intersect(new w.CrossSection(pl, 'NonZero')).area() > 0.01);
      })), () => []);
    });
  };
  const noTongue: NoTongue = (q, lean) => byBlade(q, lean) || zones.some((z) => q[0] >= z.box[0] && q[0] <= z.box[2] && q[1] >= z.box[1] && q[1] <= z.box[3]
    && Math.abs(routeLat(z.rt, q)) < G0 + 6 && ((sa) => sa >= z.s0 && sa <= z.s1)(routeSOf(z.rt, q)))
    || bankedRts.some((rt) => Math.abs(routeLat(rt, q)) < G0 + 6 && Math.abs(routeRoll(rt, routeSOf(rt, q))) > 1e-9)
    // (expert, stage 5b: nor on a track whose rail ends are square by hand)
    || squareRts.some((rt) => Math.abs(routeLat(rt, q)) < railOffsetOf(rt, G0) + 6 && ((sa) => sa > -1 && sa < routeLength(rt) + 1)(routeSOf(rt, q)));
  /** How every cut joins (Parts join with): Straight cuts + LEGO axles is axle joints with the rails cut flat. */
  const joinAll = { t: track, joint: o.joint === 'flataxle' ? 'axle' as const : o.joint ?? 'lego', flatRails: o.joint === 'flataxle', noTongue };
  // (a part's pieces that don't touch: for the fitter below, and a section's parts (sectioned))
  // (alone: those with no loose bit either; the others are one part, but rehome still looks for their bits)
  const one = new WeakSet<Man>(), alone = new WeakSet<Man>();
  // (big: what counts as a piece, not a loose bit (mm3); a section's parts' loose pieces from 600. A part's supports
  // aren't bodies of it: each goes with the body nearest it (kernel.ts Supports))
  const bodies = (m: Man, big = 1000): Man[] => {
    if (one.has(m) && big === 1000) return [m];
    // (all one body, as nearly every part is: seen from its mesh, with no flat copy made of it and taken apart)
    if (bodyCount(m) < 2) { one.add(m); alone.add(m); return [m]; }
    const all2 = flat(w, m).decompose(), big2 = all2.filter((b2) => b2.volume() > big), small = all2.filter((b2) => b2.volume() <= big);
    if (big2.length <= 1) { one.add(m); return [m]; }
    // (each small bit with the piece nearest it: the one it supports)
    const boxes = big2.map((b2) => b2.boundingBox()), groups: Man[][] = big2.map((b2) => [b2]);
    const gap = (a: { min: number[]; max: number[] }, b: { min: number[]; max: number[] }) =>
      Math.hypot(Math.max(0, a.min[0] - b.max[0], b.min[0] - a.max[0]), Math.max(0, a.min[1] - b.max[1], b.min[1] - a.max[1]));
    for (const sm of small) { const sb = sm.boundingBox(); let best = 0; boxes.forEach((bx, k) => { if (gap(sb, bx) < gap(sb, boxes[best])) best = k; }); groups[best].push(sm); }
    return groups.map((g2) => { const u = g2.length > 1 ? scad.union(g2) : g2[0]; one.add(u); return u; });
  };
  /** Fits a part to the bed: its pieces that don't touch apart, and one too big split along stepped paths (pathsplit.ts), as often as it takes. */
  /** holes: the axle holes the cuts so far put in (cutter.ts), kept clear of: more are added as it goes. */
  /** taken: the rail-end tongue joints the cuts so far made (cutter.ts jointsNear): none put near one; each split's are added. */
  const fitter = (pieceRoutes: Route[], holes: Keep[] = [], taken: JointAt[] = [], join = joinAll) => {
    // a part still too big: split along a stepped path on the stud grid that
    // goes only where a cut can be made (pathsplit.ts), as often as it takes
    // (pieces of track that don't touch are parts of their own; the small bits, the breakaway supports, stay with the biggest)
    // (each found in a flat copy of it, kernel.ts flat: a cut part's record of what it was made from made decompose()
    // take most of a gigabyte)
    // (the parts found to be one body already, and their copies: not taken apart again)
    // (where the stepped cuts so far ran across each axis: the next part's cut lines up with them where it can)
    const cutAt: [number[], number[]] = [[], []];
    // (through: a way of cutting this part, taken or not, went through a rail-end tongue joint an earlier cut made; round: they go round
    // those, where there's a way; stop: the first try has a part too big for the bed, and there's that second one to come)
    let through = false, round = false, stop = false;
    const tooBig = (m: Man) => { stop = through && !round; return [m]; };
    // (what the first try saw of the whole part, and what came of each way of cutting it, for the second)
    interface Way { through: boolean; bit: boolean; got?: ReturnType<typeof pathSplit> }
    let seen0: Seen = {}, ways0: Way[] = [];
    const fitAll = (m: Man, depth = 0): Man[] => {
      { const bs = bodies(m); if (bs.length > 1) return bs.flatMap((b2) => (stop ? [] : fitAll(b2, depth + 1))); }
      if (fitsBed(m)) return [m];
      if (depth > 5) return tooBig(m);
      const bb = m.boundingBox(), w2 = bb.max[0] - bb.min[0], h2 = bb.max[1] - bb.min[1];
      // (across whichever side is too long: the longer one if it's longer than the bed, else the shorter)
      const big = Math.max(o.printBedX, o.printBedY), longX = w2 >= h2;
      const axis: 0 | 1 = Math.max(w2, h2) > big ? (longX ? 0 : 1) : (longX ? 1 : 0);
      // (into as few parts as fit, the first a whole part's width (the rest
      // split again): not halves and then halves again; the path kept where
      // the first part fits the bed and the rest fit the others, a little
      // room left for the joints; at a neighbour's cut if one's near)
      const ext = axis === 0 ? w2 : h2, lo = axis === 0 ? bb.min[0] : bb.min[1];
      const room = ((axis === 0 ? h2 : w2) <= Math.min(o.printBedX, o.printBedY) ? big : Math.min(o.printBedX, o.printBedY)) - 4;
      // (or fewer, where its parts go on the bed turned: by its tightest box, each part as long as fits beside its width)
      const nSq = Math.max(2, Math.ceil(ext / room)), [tl, tw] = tightOf(m), n = Math.min(nSq, Math.max(2, Math.ceil(tl / Math.max(48, longestFit(tw, o.printBedX, o.printBedY) - 4))));
      const win: [number, number] = n < nSq ? [lo + 48, lo + ext - 48] : [Math.max(lo + 48, lo + ext - (n - 1) * room), Math.min(lo + room, lo + ext - 48)];
      let at = lo + ext / n;
      const near = cutAt[axis].filter((v) => v >= win[0] && v <= win[1] && Math.abs(v - at) <= 16).sort((p2, q) => Math.abs(p2 - at) - Math.abs(q - at))[0];
      if (near !== undefined) at = near;
      // (no split that leaves a small piece: every part at least 6 studs each way)
      const small = (p2: Man) => { const b3 = p2.boundingBox(); return Math.min(b3.max[0] - b3.min[0], b3.max[1] - b3.min[1]) < 48; };
      // (bodies called with the part alone: handed to flatMap as it is, the part's place in the list was taken for its size limit)
      const good = (g2: Man[] | undefined) => !!g2 && g2.length > 1 && !g2.flatMap((p2) => bodies(p2)).some(small);
      // (a split that leaves a bit loose in a part that nothing takes after: too big for rehome's, too small for a part of its own here)
      const leaves = (g2: Man[]) => g2.some((p2) => bodies(p2, LOOSE_BIT).length > bodies(p2).length);
      // (each try in an arena of its own, only the parts of a good one kept, as solids of their own (kernel.ts flat):
      // a big part on a small bed tries many paths, and everything they made, kept to the end, ran the kernel out of
      // memory (it aborts))
      const seen: Seen = depth ? {} : seen0, ways = depth ? undefined : ways0;
      let left = false, nth = 0;
      const attempt = (f: () => ReturnType<typeof pathSplit>, clean = false) => {
        // (cut again round the joints: a way that went through none is the same)
        const k = nth++, was = round ? ways?.[k] : undefined;
        if (was && !was.through) { left ||= was.bit; return was.got; }
        const way: Way = { through: false, bit: false, got: undefined };
        way.got = arena(w, () => {
          const g2 = f(), fine = !!g2 && good(g2.parts), bit = way.bit = fine && clean && leaves(g2.parts);
          left ||= bit;
          way.through = !!g2?.through;
          through ||= way.through;
          return g2 && fine && !bit ? { ...g2, parts: g2.parts.map((p2) => { const c = flat(w, p2); if (one.has(p2)) one.add(c); if (alone.has(p2)) alone.add(c); return c; }) } : undefined;
        }, (g2) => g2?.parts ?? []);
        if (!round && ways) ways[k] = way;
        return way.got;
      };
      const split = (under: boolean, clean = false) => {
        let got = win[0] <= win[1] ? attempt(() => pathSplit(scad, m, pieceRoutes, track.c.railOffset, [...pointsAvoid, ...holes], axis, at, { join, window: win, taken, under, round, seen }), clean) : undefined;
        // (no way within it: anywhere near the middle, as before)
        if (!got) got = attempt(() => pathSplit(scad, m, pieceRoutes, track.c.railOffset, [...pointsAvoid, ...holes], axis, lo + ext / 2, { join, taken, under, round, seen }), clean);
        // (nor at all that way: split the other way first, across its middle, and each half again (a crowded middle, its
        // levers side by side, cut into four))
        if (!got) { const ax2 = (1 - axis) as 0 | 1, lo2 = bb.min[ax2], ext2 = bb.max[ax2] - lo2; got = attempt(() => pathSplit(scad, m, pieceRoutes, track.c.railOffset, [...pointsAvoid, ...holes], ax2, lo2 + ext2 / 2, { join, taken, under, round, seen }), clean); }
        return got;
      };
      // (clear of all that's hollow underneath first, whole tubes to grip by; then across it, where there's no such way)
      // (across it, a way that leaves no such bit if there's one: 790 mm3 of a compact corner's points was, no part taking it. Looked for again only if one was passed over for that)
      const got = split(false) ?? (o.ballast === 'none' ? split(true, true) ?? (left ? split(true) : undefined) : undefined);
      if (!got) return tooBig(m);
      for (const r of got.runs) for (const ax of [0, 1] as const) if (r.d[ax] === 0) cutAt[ax].push(r.p[ax]);
      holes.push(...got.holes); taken.push(...got.tongueAt);
      return got.parts.flatMap((p) => (stop ? [] : arena(w, () => fitAll(p, depth + 1), (r) => r)));
    };
    // (a part still too big for the bed, with a cut through an earlier cut's joint: the lot cut again, round those where
    // there's a way. A double turnout's on ballast, on a 150 mm bed, had two parts over it, and one so)
    return (m: Man): Man[] => arena(w, () => {
      const lists = [holes, taken, ...cutAt] as unknown[][], n = lists.map((l) => l.length);
      through = round = stop = false; seen0 = {}; ways0 = [];
      const first = fitAll(m);
      if (!stop && !(through && first.some((p) => !fitsBed(p)))) return first;
      lists.forEach((l, k) => l.splice(n[k]));
      stop = false; round = true;
      return fitAll(m);
    }, (ps) => ps);
  };
  /**
   * The parts cut from a piece with nothing a cut left loose in them: each bit of a part smaller than LOOSE_BIT that isn't
   * one with its body (a corner of bed cut off where two cuts meet, a sliver of a slip's points bed cut off by the stepped
   * middle cut) put back on the part across the cut that it was one with, joined to it there; one no part takes left
   * where it was (the checks find it), or with dropLoose left out. Parts with nothing loose are as they were.
   */
  /** dropLoose: a bit no part takes (a cut left a gap between them) left out, not left loose. */
  /** from0: what the parts were cut from, for a bit with a cut's gap round it (0.1 mm, a stepped path's): put back with what it was one with there. */
  const rehome = (ps: Man[], dropLoose = false, from0?: Man): Man[] => {
    if (ps.length < 2) return ps;
    const bodiesOf = (x: Man) => flat(w, x).decompose().filter((y) => y.volume() > 0.01).sort((p2, q2) => q2.volume() - p2.volume());
    // (how many bodies a part is, counted once till it takes a bit, from its mesh: taken apart to be counted, a tenth of
    // the narrow-gauge star's build went on it. Each try is let go of as it's done: kept till the end, a hundred bits
    // tried on five big parts were all the memory the kernel has)
    const counts = new Map<number, number>();
    const out = [...ps], loose: { from: number; chip: Man }[] = [];
    out.forEach((p2, i) => {
      // (looked at from its mesh first: decomposing every part, most of them one body, moved every file's triangles)
      // (one part, as bodies has it, may have a bit loose in it still: passed over here, till it's looked for with from0)
      // (or nothing but bits: a cut along a track's end took the end of its rail's tongue and a corner of its clip off, a part of
      // their own, 35 mm3, the part they were cut from without them)
      const scrap = p2.volume() < LOOSE_BIT && p2.numTri() > 0 && bodiesOf(p2).every((y) => y.volume() < NO_PART);
      if (!scrap && ((from0 ? alone : one).has(p2) || bodyCount(p2) < 2)) return;
      const bs = bodiesOf(p2), chips = (scrap ? bs : bs.slice(1)).filter((y) => y.volume() < LOOSE_BIT);
      if (!chips.length) return;
      for (const c of chips) loose.push({ from: i, chip: c });
      out[i] = scad.union(bs.filter((y) => !chips.includes(y)));
    });
    if (!loose.length) return ps;
    const near = (a: Man, bb: { min: number[]; max: number[] }) => { const x = a.boundingBox(); return [0, 1, 2].every((k) => x.max[k] >= bb.min[k] - 0.5 && x.min[k] <= bb.max[k] + 0.5); };
    for (const { from, chip } of loose) {
      const cb = chip.boundingBox();
      let to = -1;
      for (let i = 0; i < out.length && to < 0; i++) {
        if (i === from || !near(out[i], cb)) continue;
        if (!counts.has(i)) counts.set(i, bodyCount(out[i]));
        const u = arena(w, () => { const u2 = scad.union([out[i], chip]); return bodyCount(u2) === counts.get(i) ? u2 : undefined; }, (r) => (r ? [r] : []));
        if (u) { out[i] = u; to = i; }
      }
      // (half an end connector cut off down the middle of its track, 371 mm3 of a three-way's, was left loose: no part
      // touches it, a cut's gap between them. With what filled the gap taken from the piece the parts were cut from, it's
      // one with the part across the cut, if that still fits the bed)
      // (nor what filled the gap to a third part beside them, or to another bit)
      if (to < 0 && from0) for (let i = 0; i < out.length && to < 0; i++) {
        if (i === from || !near(out[i], cb)) continue;
        if (!counts.has(i)) counts.set(i, bodyCount(out[i]));
        const u = arena(w, () => {
          const others = [...out.filter((x, k) => k !== i && k !== from && near(x, cb)), ...loose.filter((q) => q.chip !== chip && near(q.chip, cb)).map((q) => q.chip)];
          const gap = scad.difference(scad.intersection(from0, T(scad.extrude(chip.project().offset(PATH_GAP, 'Miter', 4), 1000), [0, 0, -500])), [out[from], ...others]), u2 = tidy(scad, scad.union([out[i], chip, gap]));
          // (what's put together with skins back to back may count as more bodies than it is: its flat copy's are the ones. A
          // T-junction's half tongue, one with its part but counted as four, went to the part across from it, over that one's rail)
          if (bodyCount(u2) === counts.get(i)) return fitsBed(u2) ? flat(w, u2) : undefined;
          const u3 = flat(w, u2);
          return bodyCount(u3) === counts.get(i) && fitsBed(u3) ? u3 : undefined;
        }, (r) => (r ? [r] : []));
        if (u) { out[i] = u; to = i; }
      }
      // (one no part takes, a cut's gap between them (a stepped path's 0.1 mm), is left out: the bed's a hair short
      // there. Bridged across the gap, the part's file had 31 edges more shared by more than two triangles)
      if (to < 0 && !dropLoose) out[from] = scad.union([out[from], chip]);
    }
    return out.filter((p2, i) => p2.numTri() > 0 || ps[i].numTri() === 0);
  };
  /** The parts cut from body, with the studs a cut went through as set (Studs a cut goes through: never half a stud on a part unless asked; geom/studs.ts). */
  // (a stud run into a wall beside it found too (a step's against the points' bed: not a circle of its own))
  const whole = (body: Man, parts: Man[]) => ((o.studsAtCuts ?? 'off') === 'split' ? parts
    : wholeStuds(scad, findStuds(scad, body, track.c.postD / 2, track.o.studH, PLATE_H, PLATE_H, true), parts, track.c.postD / 2, track.o.studH, o.studsAtCuts === 'whole', fitsBed));
  /** A part too big for the bed cut as the parts filling it are: straight across where it can (tiles.ts planCuts), then along stepped paths (fitter). */
  /** taken: the rail-end tongue joints earlier cuts of the piece m is a part of made (cutter.ts jointsNear). */
  /** after: the studs put on the parts once they're cut (standStuds), counted with the rest. */
  /** keep: more places no cut goes (a section's own track ends inside it: endKeeps). */
  /** Where the straight cuts of a part too big for the bed go (tiles.ts planCuts), clear of keep: off the pegs of the cuts so far (taken) too, or not (any). */
  const bedPlan = (m: Man, pieceRoutes: Route[], taken: JointAt[], keep: Keep[], any = false) => {
    const bb = m.boundingBox(), pegs = any ? [] : pegsKept(taken).filter((q) => q[0] > bb.min[0] - 8 && q[0] < bb.max[0] + 8 && q[1] > bb.min[1] - 8 && q[1] < bb.max[1] + 8), off = [...keep, ...pegs];
    return { pegs: pegs.length > 0, ...planCuts([bb.min[0], bb.min[1], bb.max[0], bb.max[1]], o.printBedX, o.printBedY, 0, 0, 0, off.length ? [...pointsAvoid, ...off] : pointsAvoid, pieceRoutes, bandHalf, jointRoom, track.c.railOffset, crossings) };
  };
  /** plain: its parts just butt together (ballast alone under a bought piece, which holds them: a peg or a clip stood in its sleepers' seat). */
  const bedCut = (m: Man, pieceRoutes: Route[], taken: JointAt[] = [], keep: Keep[] = [], after: [number, number][] = [], plain = false): Man[] => {
    const join = plain ? { ...joinAll, joint: 'butt' as const, flatRails: false } : joinAll;
    if (fitsBed(m)) return [m];
    let plan = bedPlan(m, pieceRoutes, taken, keep);
    const cutAt = (cuts: [number[], number[]]) => {
      const took = [...taken];
      const lines: CutLine[] = [...cuts[0].map((x): CutLine => ({ p: [x, 0], d: [0, 1] })), ...cuts[1].map((y): CutLine => ({ p: [0, y], d: [1, 0] }))];
      const holes: Keep[] = [], cells = lines.length ? cutPiece(scad, track, m, pieceRoutes, lines, join.joint, join.flatRails, noTongue, holes as [number, number, number][], fitsBed, took) : [m];
      const fit = fitter(pieceRoutes, keep.length ? [...keep, ...holes] : holes, took, join);
      return { cuts, took, parts: cells.filter((c2) => c2.numTri() > 0).flatMap((c2) => fit(c2)) };
    };
    let best = cutAt([plan.xs, plan.ys]);
    if (plan.pegs && !best.parts.every((p2) => fitsBed(p2))) { const by = bedPlan(m, pieceRoutes, taken, keep, true); if (JSON.stringify([by.xs, by.ys]) !== JSON.stringify([plan.xs, plan.ys])) { const got = cutAt([by.xs, by.ys]); if (got.parts.every((p2) => fitsBed(p2))) { best = got; plan = by; } } }
    // (a cut along a face of the piece (cutter.ts facePlanes) a stud on or back, if no stud is lost by it: the parts cut
    // both ways, the studs left whole on them counted (studs.ts studsLeft). Nor any more parts, or one too big for the bed)
    const onFace = plan.beside && plan.xs.length + plan.ys.length ? facePlanes(m) : undefined;
    const r = track.c.postD / 2;
    let studs: Stud[] | undefined, left: ReturnType<typeof studsLeft> | undefined;
    const count = (ps: Man[]) => {
      const ws = whole(m, ps), l = studsLeft(scad, studs!, ws, r);
      return { ...l, whole: l.whole + ws.reduce((n, p2) => n + studsStanding(scad, track, p2, after).length, 0) };
    };
    if (onFace) for (const axis of [0, 1] as const) for (let i = 0; i < best.cuts[axis].length; i++) {
      const v = best.cuts[axis][i];
      if (!onFace(v, axis)) continue;
      studs ??= findStuds(scad, m, r, track.o.studH, PLATE_H, PLATE_H, true);
      const through = (w: number) => studs!.filter((q) => Math.abs(q.c[axis] - w) < r).length;
      for (const w of plan.beside!(best.cuts[axis], i, axis)) {
        // (a line through more studs than the one there's not worth trying)
        if (onFace(w, axis) || through(w) > through(v)) continue;
        const cuts: [number[], number[]] = [[...best.cuts[0]], [...best.cuts[1]]];
        cuts[axis][i] = w;
        const got = cutAt(cuts);
        if (got.parts.length !== best.parts.length || !got.parts.every((p2) => fitsBed(p2))) continue;
        left ??= count(best.parts);
        const l2 = count(got.parts);
        if (l2.whole < left.whole || l2.partial > left.partial) continue;
        best = got; left = l2;
        break;
      }
    }
    taken.splice(0, taken.length, ...best.took);
    return best.parts;
  };
  /** (track on sleepers) Those of the lines that cross a track of m where there's no bed to join with: a gap between its sleepers, or the edge of one. */
  const inGaps = (m: Man, pieceRoutes: Route[], lines: CutLine[]): CutLine[] => {
    if (!lines.length) return lines;
    const bed = m.slice(PLATE_H - 0.6), near = clipNear(w, bed, 8);
    return lines.filter((L) => pieceRoutes.some((rt) => {
      const len = routeLength(rt), n = Math.max(1, Math.ceil(len)), v = (s2: number) => { const q = routePose(rt, s2); return (q[0] - L.p[0]) * -L.d[1] + (q[1] - L.p[1]) * L.d[0]; };
      for (let k = 1, was = v(0); k <= n; k++) {
        const now = v((len * k) / n);
        if ((was < 0) !== (now < 0)) { const q = routePose(rt, (len * (k - 0.5)) / n), at: [number, number] = [q[0], q[1]]; if (near(at).intersect(w.CrossSection.square([10, 10], true).translate(at)).area() < 95) return true; }
        was = now;
      }
      return false;
    }));
  };
  // (pointsAvoid: the plate-style levers' keep-outs are added as each is placed (leverItem); crossings: the overlay's, no straight cut through them)
  return { fitsBed, turnOf, tightOf, pointsAvoid, keepTines, blades, zones, noTongue, join: joinAll, jointRoom, bandHalf, bandHalf0, bp, crossings, fitter, bedCut, bedPlan, inGaps, whole, bodies, rehome };
}
/** How cutting a part to fit goes: the bed, where no cut goes, how cuts join, and the cutters. */
type CutContext = ReturnType<typeof cutContext>;

/** A part as plain data (baked): its mesh for the view, its STL, its volume, whether it fits the bed. */
/** turn: how far its file's turned to fit the bed (degrees; cutContext turnOf); tight: one too big, its tightest box */
/** says: what the build says of it (a support that had no room, where the part now needs the slicer's: unsupported) */
type Baked = { positions: Float32Array; supports?: Float32Array; stl: Uint8Array; volume: number; fits: boolean; box: { min: number[]; max: number[] }; turn?: number; tight?: number[]; says?: string[];
  /** (expert, stage 6) where its label went (mm, the design's frame; for the plan), and the hand labels it took (by id) */
  labels?: PlacedLabel[] };
/** (expert, stage 6) A label as engraved, for the plan (Overlay.labels): where (mm), its way (degrees, as the plan's headings), its text and capitals' height (mm); id: a hand label's, else the app's; part: the part it's under. */
export interface PlacedLabel { at: [number, number]; heading: number; text: string; cap: number; id?: string; part?: string }

/**
 * One build's pieces as they're made: what makes, cuts, labels and caches
 * them (the cut context, the track, the options), and where they go (pieces,
 * volume, warnings, the overlay's grips and issues).
 */
interface PieceBuild {
  w: Wasm; scad: Scad; o: PieceOptions; gaugeStuds: number; track: Track; cut: CutContext; prog: Progress;
  pieces: Piece[]; volume: number; bedWarnings: Set<string>; overlay: Overlay;
  /** the design's hand cuts across its tracks (handcuts.ts); undefined: none */
  handCuts?: DesignCuts;
  /** the design's cut paths (expert, handcuts.ts designPaths), mm on the stud grid; and what became of each, as the sections are built */
  cutPaths?: HandPath[]; pathsDone?: Map<string, HandPathDone>;
  /** the cuts worked out where tracks join inside trackwork (Cut where tracks join in trackwork, jointcuts.ts), mm, each with its joint's place; and whether each was made, as the sections are built */
  jointCuts?: (KerfCut & { at: [number, number]; more?: [number, number][] })[]; jointsDone?: Map<string, boolean>;
  /** with those: the design's routes and which piece of trackwork each is of (jointcuts.ts trackGroups) */
  jointGroups?: { routes: Route[]; group: number[] };
  /** A heavy job (BuildJob): built (or found in the cache); or, planning, listed (if it isn't cached) and passed over. */
  job: <T>(key: string, cost: number, f: () => T, none: T) => T;
  /** labels engraved under the parts (name, label_*) */
  labelOn: boolean;
  /** (expert, stage 6) the labels placed by hand, or the app's taken off (Design.expert.labels), on a flat underside; undefined: none */
  labels?: LabelItem[];
  /** (a test-print kit's coupon) its number, marked on its track parts (marked); markBoth: on both its sides */
  mark?: number; markBoth?: boolean;
  /**
   * The track parts' numbers, one run for the whole build: part, the last part numbered; sec, the sections and blocks
   * numbered so far (labelled parts are named by theirs). (Each way of cutting counted from 1 on its own: the X yard had
   * two track2 and two track12, a section's and a block's, and a part's name is its file's.)
   */
  num: { part: number; sec: number };
  /** track only, its underside lined up with the track: no grip added along the cut edges on the baseplate's grid */
  alongTrack: boolean;
  /** the design's stud grid (the first route's start): every part's underside on it (but lined up with the track) */
  gridPose: Pose;
  /** track only with sleepers: the bed kept across each cut, so the parts there have floor to join with */
  sleepered: boolean;
  /** route ends that end in a buffer stop, by where they are */
  bufs: [number, number][];
  /** the layout's tables (design.tables): the track cut at their seams */
  tables: Table[];
  /** the bought switches (boughtswitch.ts): their ballast a part of its own, kept clear of */
  boughtSw: BoughtSwitch[];
  /** every route of the trackwork (the bought switches' legs cut out of them): the ground under each one's sleepers is its own track's (trackBeds) */
  trackRoutes: Route[];
  /** flangeway cuts lengthened by hand, and their edits (for the cache keys) */
  grooveCuts: Man[]; grooveKeeps: Man[]; grooveEdits: Trackwork['groove'];
  /** the ends of rts left on other track by points taken out (droppedInner) */
  dropInner: (rts: Route[], more?: Iterable<string>) => Set<string>;
  /** (expert, stage 4) the rails and sleepers laid by hand: whole, and as they join a part over it (from FREE_FLOOR up, above its underside's hollow) */
  free?: { kind: FreeItem['kind']; whole: Man; merge: Man }[];
  /** (the ballast printed apart, alone) room each side round the track in its seat, mm: what's laid by hand is the track's, and has its room here */
  seatTol?: number;
  /** (its part's build only to say where the track keeps its bed at its cuts, buildOne beds) put here */
  beds?: { put: BedKept[]; /** only where its pieces join (from the plan, no section built), else only along its cuts */ joints: boolean };
  /** (the ballast printed apart, alone, the track over it on sleepers) where the track has bed between its sleepers: where its pieces join, and at its cuts; key: what the cuts are worked out from, for the cache keys */
  trackKept?: { joints: () => BedKept[]; cuts: () => BedKept[]; key: string };
  /** with them: where every track's sleepers lie, in plan (its band): a bit of one off every band that touches a part is that part's */
  bands?: CS;
  /** and where the tracks' own running rails are (each 4 mm either side of its line): what's laid by hand gives way there,
   * the track's rail being there already (and a cut's rail-end tongue made of it at a joint) */
  railLines?: CS;
  /** the same, FOOT_IN either side: as near as what's laid in a gap between sleepers comes to a running rail's foot */
  railFeet?: CS;
}

/** What's said of a part l by w mm at its tightest, too big for the bed. */
const tooBig = (l: number, w: number, o: { printBedX: number; printBedY: number }) => `A part ${l.toFixed(0)} x ${w.toFixed(0)} mm: too big for the ${o.printBedX} x ${o.printBedY} print bed, however it's turned`;
/** A part too big for the bed: ringed where it is. */
/** tight: its tightest box, turned any way (the longer side first): its size as said. */
function bedIssue(b: PieceBuild, bb: { min: number[]; max: number[] }, tight: number[] = [bb.max[0] - bb.min[0], bb.max[1] - bb.min[1]]) {
  b.overlay.issues.push({ at: [(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2],
    r: Math.hypot(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1]) / 2, text: tooBig(tight[0], tight[1], b.o), area: true });
}

/**
 * A part for the view and its file: its triangles; its breakaway supports' apart, to show or hide: the ones carried
 * with it (kernel.ts Supports), finished (geom/supports.ts finishSupports: every one clear of the part); file: the
 * part with them, each a loose body, as it's printed (volume: its mm3). Nothing is taken for a support by its size:
 * a loose bit of the part is the part's (and found by the checks: a part in two pieces).
 */
// (clean: the part less any flat, empty shells (no volume) the cuts left where faces met, drawn as loose bits and
// written to the file; and as its flat copy's bodies have it (kernel.ts flat), not as the solid's own triangles: those
// can have corners a rounding apart that are one in the file (80 triangles of no size in a crossing on ballast), and
// the part read back from them, as the checks read it, came out another shape, 250 mm3 of its bed gone. While
// supports were bodies of the part, a part with any was drawn from its bodies already.)
function viewOf(w: Wasm, m: Man, notes?: SupportNote[]): { positions: Float32Array; supports?: Float32Array; clean: Man; file: Man; volume: number } {
  // (and a chip of a few mm3 loose in it dropped: a stub of a sleeper's wall cut off where a stud stands across it, 0.7 to 0.9 mm3)
  const all = flat(w, m, false).decompose(), bits = all.filter((b) => b.volume() >= CHIP_DROP || all.length === 1);
  const clean = !bits.length ? m : bits.length === 1 ? bits[0] : w.Manifold.compose(bits);
  const own = finishSupports(w, m, notes), file = own ? w.Manifold.compose([clean, own]) : clean, volume = m.volume() + (own?.volume() ?? 0);
  // (tests: the loose bits that were once taken for supports, much smaller than the part: listed)
  if (supportCheck && bits.length > 1) { const vs = bits.map((b) => b.volume()), cut = Math.min(1000, 0.25 * Math.max(...vs)); supportCheck.push(...bits.filter((_, k) => vs[k] < cut).map((b) => ({ volume: b.volume(), box: b.boundingBox() }))); }
  return { positions: meshPositions(clean.getMesh()), ...(own && { supports: meshPositions(own.getMesh()) }), clean, file, volume };
}
/** (tests) A part's loose bits much smaller than it (what was taken for a support before supports were carried): listed here while it's set. */
let supportCheck: { volume: number; box: { min: ArrayLike<number>; max: ArrayLike<number> } }[] | undefined;
export function setSupportCheck(list: typeof supportCheck) { supportCheck = list; }

/** A part as it's printed, where its file isn't its view's (a moving part's, as it lies on the bed): with its supports, finished. */
const printed = (w: Wasm, m: Man): Man => printedWith(w, m).file;

/**
 * What's said of a part whose supports had no room (finishSupports' notes: cut back from the part, or left out):
 * nothing, if what each held is held still (supports.ts heldBy); else that the spot needs the slicer's supports.
 */
function unsupported(w: Wasm, part: Man, notes: SupportNote[]): string[] {
  const out: string[] = [];
  for (const n of notes) {
    const lo = n.box.min, hi = n.box.max, { meant, now } = heldBy(w, part, n);
    supportNotes?.push({ ...n, meant, now });
    if (meant - now > UNHELD) out.push(`a print support at ${((lo[0] + hi[0]) / 16).toFixed(0)}, ${((lo[1] + hi[1]) / 16).toFixed(0)} (studs) had no room beside the part: print that part with the slicer's supports on`);
  }
  return out;
}
/** (mm2) More than this of the part no longer held where a support had no room: said (less bridges from what's held beside it; a rail end's tongue is about 20). */
const UNHELD = 8;
/** (tests) Each support cut back or left out, with what it held (mm2: as meant, and now): listed here while it's set. */
let supportNotes: (SupportNote & { meant: number; now: number })[] | undefined;
export function setSupportNotes(list: typeof supportNotes) { supportNotes = list; }
/** What a baked part says, said by the build. */
const said = (b: PieceBuild, b2: { says?: string[] }) => { for (const say of b2.says ?? []) b.bedWarnings.add(say); };

/** A part as plain data (its mesh for the view, its STL, its volume, whether it fits the bed), so its solid can be let go. */
/** (mm) A rail or sleeper laid by hand joins a part from this high up: clear of its underside's hollow (the studs' 2 mm under it), into its plate. */
const FREE_FLOOR = 2.2;
/**
 * (expert, stage 4) The rails and sleepers laid by hand (Design.expert.free), where they are in the design (mm): whole,
 * as one printed on its own is; and from FREE_FLOOR up, as one joins a part it lies on. A rail stands on the bed's
 * floor as the track's own do (its foot down to the underside: RAIL_PROFILE); a sleeper is the plate's height.
 */
export function freeSolids(scad: Scad, items: readonly FreeItem[], sleeperWStuds: number): { id: string; kind: FreeItem['kind']; whole: Man; merge: Man }[] {
  const above = scad.cube([1e5, 1e5, 100]).translate([-5e4, -5e4, FREE_FLOOR]);
  return items.map((f) => {
    let whole: Man;
    if (f.kind === 'rail') {
      const ax = f.a[0] * STUD, ay = f.a[1] * STUD, dx = f.b[0] * STUD - ax, dy = f.b[1] * STUD - ay, len = Math.hypot(dx, dy);
      const cs = scad.polygon(RAIL_PROFILE.map(([x, y]) => [x, y + PLATE_H] as [number, number]));
      // (swept along +y from 0, then turned to run from a to b)
      whole = cs.extrude(len).rotate([90, 0, 0]).translate([0, len, 0]).rotate([0, 0, (Math.atan2(dy, dx) * 180) / Math.PI - 90]).translate([ax, ay, 0]);
    } else {
      const w = (f.w ?? sleeperWStuds) * STUD, l = f.len * STUD;
      whole = scad.cube([l, w, PLATE_H], true).translate([0, 0, PLATE_H / 2]).rotate([0, 0, f.heading]).translate([f.at[0] * STUD, f.at[1] * STUD, 0]);
    }
    return { id: f.id, kind: f.kind, whole, merge: scad.intersection(whole, above) };
  });
}
/**
 * The underside of what's laid by hand where it stands on the baseplate past the track (no ballast), so it goes down
 * over the studs there: a sleeper hollow inside its wall with its anti-stud tubes, as the track's own are
 * (underside.ts hollowGrid); a rail, its foot a channel already, with each stud's round room out of the foot's sides.
 * grid: the studs' (at 4 + 8k in its frame).
 */
function onStuds(scad: Scad, track: Track, m: Man, kind: FreeItem['kind'], grid: Pose, grip?: Grip): Man {
  const bb = m.boundingBox(), cavH = track.o.studH + 0.2, wd = (x: number, y: number) => poseToWorld(grid, [x, y]) as [number, number];
  const c = [[bb.min[0], bb.min[1]], [bb.max[0], bb.min[1]], [bb.min[0], bb.max[1]], [bb.max[0], bb.max[1]]].map((q) => worldToPose(grid, [q[0], q[1]]));
  const [i0, j0] = [0, 1].map((k) => Math.floor(Math.min(...c.map((q) => q[k])) / STUD) - 1), [i1, j1] = [0, 1].map((k) => Math.ceil(Math.max(...c.map((q) => q[k])) / STUD) + 1);
  let cut: CS;
  if (kind === 'sleeper') {
    const foot = m.slice(cavH / 2), u = hollowGrid(scad, track, foot.offset(-BOTTOM_WALL, 'Miter', 4), wd, i0, i1, j0, j1, grip ?? 'edges', { foot, stubs: true });
    cut = u.tubes ? u.cut.subtract(u.tubes) : u.cut;
  } else cut = scad.w.CrossSection.union(Array.from({ length: (i1 - i0 + 1) * (j1 - j0 + 1) }, (_, k) => scad.w.CrossSection.circle(track.c.rowW / 2, 24).translate(wd((i0 + (k % (i1 - i0 + 1)) + 0.5) * STUD, (j0 + Math.floor(k / (i1 - i0 + 1)) + 0.5) * STUD))));
  return cut.isEmpty() ? m : scad.difference(m, [scad.extrude(cut, cavH + 1).translate([0, 0, -1])]);
}
/** (mm) How near a running rail's line what's laid in a gap between sleepers comes, low down: 0.3 into the rail's foot (track.ts railFootHalfW). */
const FOOT_IN = 3.6;
/** Where every track's sleepers lie, in plan: each route's band, its sleepers' length wide. */
function trackBands(scad: Scad, routes: Route[], sleeperLen: number): CS {
  const bands = routes.filter((rt) => rt.segments.length).map((rt) => {
    const L = routeLength(rt), n = Math.max(2, Math.ceil(L / 4)), hw = sleeperLenOf(rt, sleeperLen) / 2;
    const side = (off: number) => Array.from({ length: n + 1 }, (_, k) => railPoint(rt, (L * k) / n, off));
    return scad.polygon([...side(-hw), ...side(hw).reverse()] as [number, number][]);
  });
  return scad.w.CrossSection.union(bands);
}
/** Where every track's running rails are, in plan: 4 mm (half) either side of each one's line. */
function railLines(scad: Scad, routes: Route[], railOffset: number, half = 4): CS {
  const out = routes.filter((rt) => rt.segments.length).flatMap((rt) => {
    const L = routeLength(rt), n = Math.max(2, Math.ceil(L / 4)), g = railOffsetOf(rt, railOffset);
    const side = (off: number) => Array.from({ length: n + 1 }, (_, k) => railPoint(rt, (L * k) / n, off));
    return [-1, 1].map((sd) => scad.polygon([...side(sd * g - half), ...side(sd * g + half).reverse()] as [number, number][]));
  });
  return scad.w.CrossSection.union(out);
}
/** (mm) How far short of a part's ends its own band stops (ownBand): its rails' tongues reach 4 into the next part. */
const OWN_END = 4.5;
/**
 * (track on sleepers) Where a part has track, in plan, the gaps between its sleepers too: each route's band along every
 * stretch the part has both rails of. What's laid by hand over a gap there is that part's, not another track's.
 */
function ownBand(b: PieceBuild, outline: CS): CS | undefined {
  const { w, scad, track } = b, near = clipNear(w, outline, 2), has = (q: [number, number]) => near(q).intersect(w.CrossSection.square([0.2, 0.2], true).translate(q)).area() > 0.02;
  const bands = b.trackRoutes.flatMap((rt) => {
    const L = routeLength(rt), n = Math.max(1, Math.ceil(L / 2)), g = railOffsetOf(rt, track.c.railOffset), hw = sleeperLenOf(rt, track.c.sleeperLen) / 2, out: CS[] = [];
    const bb = outline.bounds(), on = (k: number) => [-1, 1].every((sd) => { const q = railPoint(rt, (L * k) / n, sd * g) as [number, number]; return q[0] > bb.min[0] && q[0] < bb.max[0] && q[1] > bb.min[1] && q[1] < bb.max[1] && has(q); });
    for (let k = 0; k <= n; k++) {
      if (!on(k)) continue;
      const k0 = k;
      while (k < n && on(k + 1)) k++;
      const s0 = (L * k0) / n + OWN_END, s1 = (L * k) / n - OWN_END, m = Math.ceil((s1 - s0) / 4);
      if (s1 - s0 < 1) continue;
      const side = (off: number) => Array.from({ length: m + 1 }, (_, j) => railPoint(rt, s0 + ((s1 - s0) * j) / m, off));
      out.push(scad.polygon([...side(-hw), ...side(hw).reverse()] as [number, number][]));
    }
    return out;
  });
  return bands.length ? w.CrossSection.union(bands) : undefined;
}
/** The baseplate's studs in a box (x0, y0, x1, y1), as the underside is lined up: on the baseplate's grid, or along each track. */
function studsUnder(b: PieceBuild, box: number[]): [number, number][] {
  const inBox = (q: [number, number]) => q[0] > box[0] - 3 && q[0] < box[2] + 3 && q[1] > box[1] - 3 && q[1] < box[3] + 3, out: [number, number][] = [];
  if (b.o.undersideGrid === 'track') {
    // (the nearest track's rows run on as far as the box reaches: what's laid across a gap can go on past the track's sides)
    const c: [number, number] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], far = b.trackRoutes.map((rt) => { const p = routePose(rt, routeSOf(rt, c)); return Math.hypot(p[0] - c[0], p[1] - c[1]); }), first = far.indexOf(Math.min(...far));
    const wide = (k: number, half: number) => (k === first ? half + STUD * Math.max(0, Math.ceil((far[k] + Math.hypot(box[2] - box[0], box[3] - box[1]) / 2 - half) / STUD)) : half);
    for (const [k, rt] of b.trackRoutes.entries()) for (let s2 = STUD / 2, h = wide(k, sleeperLenOf(rt, b.track.c.sleeperLen) / 2); s2 < routeLength(rt); s2 += STUD) for (let x = -h + STUD / 2; x < h; x += STUD) { const q = railPoint(rt, s2, x) as [number, number]; if (inBox(q)) out.push(q); }
    return out;
  }
  const c = [[box[0], box[1]], [box[2], box[1]], [box[0], box[3]], [box[2], box[3]]].map((q) => worldToPose(b.gridPose, [q[0], q[1]])), lo = [0, 1].map((k) => Math.floor(Math.min(...c.map((q) => q[k])) / STUD) - 1), hi = [0, 1].map((k) => Math.ceil(Math.max(...c.map((q) => q[k])) / STUD) + 1);
  for (let i = lo[0]; i <= hi[0]; i++) for (let j = lo[1]; j <= hi[1]; j++) { const q = poseToWorld(b.gridPose, [(i + 0.5) * STUD, (j + 0.5) * STUD]); if (inBox([q[0], q[1]])) out.push([q[0], q[1]]); }
  return out;
}
/** The grid the baseplate's studs are on by m: the baseplate's; with the underside lined up with the track, the nearest track's there. */
function gridBy(b: PieceBuild, m: Man): Pose {
  if (b.o.undersideGrid !== 'track') return b.gridPose;
  const bb = m.boundingBox(), c: [number, number] = [(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2];
  const at = b.trackRoutes.map((rt) => { const sv = routeSOf(rt, c), p = routePose(rt, sv); return { rt, sv, d: Math.hypot(p[0] - c[0], p[1] - c[1]) }; }).sort((x, y) => x.d - y.d)[0];
  return at ? routePose(at.rt, Math.min(Math.floor(routeLength(at.rt) / STUD), Math.round(at.sv / STUD)) * STUD) : b.gridPose;
}
/** A part with its share of the rails and sleepers laid by hand that lie over it (in plan, inside its outline), and what of one lies off every track and touches it. */
function withFree(b: PieceBuild, m: Man): Man {
  if (!b.free?.length) return m;
  const bb = m.boundingBox(), grow = 0.5, near = b.free.filter(({ whole: f }) => { const q = f.boundingBox(); return q.max[0] > bb.min[0] - grow && q.min[0] < bb.max[0] + grow && q.max[1] > bb.min[1] - grow && q.min[1] < bb.max[1] + grow; });
  if (!near.length) return m;
  // (the ballast printed apart: laid on the track, which has it; here a seat for it, as for the track. It was built into both)
  if (b.seatTol !== undefined) return b.scad.difference(m, [trackSeat(b.scad, b.scad.union(near.map((f) => f.whole)), b.seatTol)]);
  const outline = m.project(), prism = (cs: CS) => b.scad.extrude(cs, 200).translate([0, 0, -50]);
  // (over the part: its share, above the underside's hollow)
  const share = near.map((f) => b.scad.intersection(f.merge, prism(outline))).filter((x) => x.volume() > 0.01);
  // (off every track's band, touching this part: the whole height, standing on the bed as the part does (no supports), run
  // 0.3 mm into the part so the two are one solid, not two faces flush; a bit that touches another track's band too is
  // left to print on its own, freeLeftovers, rather than be two parts')
  // (the gaps between this part's own sleepers aren't another track's: a rail laid along the track was left out over each,
  // cut up into bits 16 mm long that printed on their own)
  const own = b.sleepered ? ownBand(b, outline) : undefined, off0 = own ? outline.offset(0.5).add(own) : outline.offset(0.5);
  const others = b.bands ? b.bands.subtract(off0) : undefined, inner = outline.offset(-0.3);
  const past = new Map<Man, FreeItem['kind']>(), ends = near.flatMap((f) => {
    const off = b.scad.difference(f.whole, [prism(others ? others.add(inner) : inner)]);
    return off.decompose().filter((q) => {
      if (q.volume() < 0.01) return false;
      const pr = q.project();
      if (pr.intersect(outline).area() < 1e-4) return false;
      if (others && pr.offset(0.1).intersect(others).area() >= 1e-4) return false;
      past.set(q, f.kind);
      return true;
    });
  });
  // (where it crosses a track's own running rail, that rail's there already: it gives way, so a joint's rail tongue cut there is the track's alone)
  const giveWay = (q: Man) => (b.railLines ? b.scad.difference(q, [prism(b.railLines)]) : q);
  // (in a gap between the part's sleepers it stands on the baseplate as the track's own rails do there, with room for the
  // studs under it; and it runs a hair into those rails' feet, which are all there is beside it)
  const gaps = own?.subtract(outline), inGap = (q: Man) => {
    // (past the track's sides, no gap of its under it: on the baseplate there, over its studs)
    if (!gaps || q.project().intersect(gaps).area() < 0.5) return giveWay(b.o.ballast === 'none' ? onStuds(b.scad, b.track, q, past.get(q)!, gridBy(b, q), b.o.grip) : q);
    const bb2 = q.boundingBox(), rooms = studsUnder(b, [bb2.min[0], bb2.min[1], bb2.max[0], bb2.max[1]]).map((c) => b.scad.cylinder(b.track.o.studH + 0.2 + 1, b.track.c.rowW / 2).translate([c[0], c[1], -1]));
    const q2 = rooms.length ? b.scad.difference(q, rooms) : q, low = b.scad.extrude(own!, PLATE_H - 0.3 + 1).translate([0, 0, -1]);
    return b.railFeet ? b.scad.union([giveWay(q2), b.scad.difference(b.scad.intersection(q2, low), [prism(b.railFeet)])]) : giveWay(q2);
  };
  const add2 = [...share.map(giveWay), ...ends.map(inGap)].filter((q) => q.volume() > 0.01);
  if (!add2.length) return m;
  // (the part's studs that what's added would run into: taken off whole, never cut through; a stud there is under the rail)
  const r = b.track.c.postD / 2, foot = b.scad.w.CrossSection.union(add2.map((q) => q.project())).offset(r + 0.3, 'Round', 2, 24);
  const under = findStuds(b.scad, m, r, b.track.o.studH, PLATE_H, PLATE_H).filter((st) => foot.intersect(b.scad.w.CrossSection.circle(0.05, 8).translate(st.c)).area() > 0);
  const bare = under.length ? b.scad.difference(m, under.map((st) => b.scad.cylinder(b.track.o.studH + 1, r + 0.15).translate([st.c[0], st.c[1], PLATE_H + 0.01]))) : m;
  return b.scad.union([bare, ...add2]);
}
/** (stage 4) Where what's laid by hand lies over a part, in plan, a stud's reach round it: no stud stood there after a cut (standStuds). */
function freeFoot(b: PieceBuild): CS | undefined {
  if (!b.free?.length) return undefined;
  return b.scad.w.CrossSection.union(b.free.map((f) => f.whole.project())).offset(b.track.c.postD / 2 + 0.3, 'Round', 2, 24);
}
function bake(b: PieceBuild, m0: Man, freeDone = false): Baked {
  const m = freeDone ? m0 : withFree(b, m0), labels = labelPlaces.get(m0);
  // (the copies it's told apart on let go at once: a part's worth each, and a build has hundreds)
  return arena(b.w, () => {
    const notes: SupportNote[] = [], { positions, supports, file, volume } = viewOf(b.w, m, notes);
    // (by its file, not the part as cut: a support of the part beside it, taken for this one's by their boxes, is left out
    // of the file (finishSupports), and a part 245 mm long was said not to fit a 256 mm bed)
    const fits = b.cut.fitsBed(file), turn = b.cut.turnOf(file), says = unsupported(b.w, m, notes);
    return { positions, supports, stl: stlBytes(file.getMesh(), true, turn), volume, fits, box: file.boundingBox(), ...(turn && { turn }), ...(!fits && { tight: b.cut.tightOf(file) }), ...(says.length && { says }), ...(labels && { labels }) };
  }, () => []);
}

/** The most ribs a test-print coupon is numbered with (marked): a ladder's rungs, 1 to 7. */
export const MARK_MAX = 7;
/**
 * A test-print coupon's number (BuildOpts.mark), to tell it by once it's off the bed: that many upright ribs (1.5 wide,
 * 0.55 proud, 2.4 high, 3 apart) on its side at its +x edge, about its middle: a sleeper's end, on a short straight
 * laid along y (the kit's); on a curve's or a crossing's end where its wall is. Left off where they wouldn't all be part of it.
 * markBoth: the same on its -x edge too (a kit with two ladders: the second one's coupons have ribs on both sides).
 */
function marked(b: PieceBuild, m0: Man): Man {
  const n = Math.min(MARK_MAX, Math.round(b.mark!));
  let m = m0;
  for (const side of b.markBoth ? [1, -1] : [1]) {
    const bb = m.boundingBox(), cy = (bb.min[1] + bb.max[1]) / 2;
    // (each rib on the part's outline where it is at its own y, 1.2 up: on a straight's sleeper end that is the bounding box's
    // +x edge; on a curve's end or a crossing's arm it's where the wall is. Tried at the middle, then each side of it along y)
    const sl = m.slice(bb.min[2] + 1.2), wide = bb.max[0] - bb.min[0] + 2, parts = m.decompose().length;
    const xAt = (y: number) => { const row = b.w.CrossSection.square([wide, 0.2]).translate([bb.min[0] - 1, y - 0.1]).intersect(sl); return row.isEmpty() ? undefined : side > 0 ? row.bounds().max[0] : row.bounds().min[0]; };
    for (let k = 0; k < 40; k++) {
      const y0 = cy + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 1.5, ys = Array.from({ length: n }, (_, i) => y0 + (i - (n - 1) / 2) * 3), xs = ys.map(xAt);
      if (xs.some((x) => x === undefined)) continue;
      const out = b.scad.union([m, ...ys.map((y, i) => b.scad.cylinder(2.4, 0.75).translate([xs[i]! - side * 0.2, y, bb.min[2]]))]);
      if (out.decompose().length === parts) { m = out; break; }
    }
  }
  return m;
}

/** A piece added: local, as printed; world, where it sits in the design. */
function add(b: PieceBuild, name: string, color: number, local0: Man, world0: Man, turn?: Piece['turn'], move?: Pick<Piece, 'slide' | 'hinge' | 'set'>) {
  // (a track part that lies where it's built: its share of the rails and sleepers laid by hand; a switch's own parts, built
  // where they print, not: what lies over one of those is printed on its own, buildAll's leftovers)
  const local = local0 === world0 && !move && color === TRACK_COLOR ? withFree(b, local0) : local0, world = local0 === world0 ? local : world0;
  // (the copies it's told apart on let go at once, as bake's)
  arena(b.w, () => {
    const notes: SupportNote[] = [], { positions, supports, file, volume } = viewOf(b.w, world, notes);
    for (const say of unsupported(b.w, world, notes)) b.bedWarnings.add(say);
    // (its file turned to lie within the bed, a part that fits it only on the slant)
    const bedTurn = b.cut.turnOf(local);
    let f = stlOf.get(local);
    // (each file lying on the bed: a part modelled where it sits in the track (the blades on the bed's top, say) came in floating)
    if (!f || f.turn !== bedTurn) { f = { stl: stlBytes((local === world ? file : printed(b.w, local)).getMesh(), true, bedTurn), turn: bedTurn }; stlOf.set(local, f); }
    b.pieces.push({ name, color, positions, stl: f.stl.slice(), ...(supports && { supports }), ...(turn && { turn }), ...move, ...(bedTurn && { bedTurn }) });
    labelsSeen(b, labelPlaces.get(local0) ?? labelPlaces.get(world0), name);
    b.volume += local === world ? volume : local.volume() + (supportsOf(local)?.volume() ?? 0);
  }, () => []);
}

// Labels (name, label_*), engraved under the parts with a flat underside: the name, and the size, the gauge and,
// on a part cut from a bigger one, its number; where they don't fit, the number alone.
function labelled(b: PieceBuild, m0: Man, rts: Route[], size?: string, num?: string, pose?: Pose): Man {
  const o = b.o, m = b.mark ? marked(b, m0) : m0;
  // (expert, stage 6: the labels placed by hand, or taken off, whose middle is over this part: only where it's built where
  // it lies in the design (pose: a switch's base built in its own frame, which keeps the app's))
  const hand = !pose && b.labels?.length && rts.length ? b.labels.filter((l) => overFloor(b, m, [l.at[0] * 8, l.at[1] * 8])) : [];
  if ((!b.labelOn && !hand.length) || !rts.length) return m;
  const no = o.labelParts !== false && num ? `#${num}` : undefined;
  // (the gauge: the piece's routes' own, mixed gauges; the design's where they differ among themselves)
  const gs = new Set(rts.map((rt) => rt.gauge)), ln = gs.size === 1 && rts[0].gauge !== undefined ? rts[0].gauge / 8 - 1 : b.gaugeStuds;
  const lines = labelLines(b.track.c.sleeperLen, o.labelText ?? '', [o.labelSize !== false ? size ?? '' : '', o.labelGauge ? `Ln${ln}` : '', no ?? ''], gs.size === 1 ? rts : rts.map(({ gauge: _g, ...rt }) => rt));
  const places: PlacedLabel[] = [];
  const heading = (dir: [number, number]) => Math.round(((Math.atan2(-dir[0], dir[1]) * 180) / Math.PI) * 100) / 100;
  if (hand.length) {
    // (each placed by hand engraved where it is, its own text or the part's own on one line; none of the app's then)
    const cuts: Man[] = [];
    for (const l of hand) {
      if (l.off) continue;
      const text = l.text ?? (lines.map((q) => q.text).join(' ') || no || '');
      const h = (l.heading * Math.PI) / 180, dir: [number, number] = [-Math.sin(h), Math.cos(h)], at: [number, number] = [l.at[0] * 8, l.at[1] * 8];
      const got = text ? labelCutAt(b.scad, m, text, at, dir, l.cap) : undefined;
      if (got) { cuts.push(got.cut); places.push({ at, heading: l.heading, text, cap: got.cap, id: l.id }); }
      else b.bedWarnings.add(`a label placed by hand at ${l.at[0].toFixed(0)}, ${l.at[1].toFixed(0)} (studs) isn't engraved: ${text ? 'it doesn\'t fit over the part\'s solid underside there (move it, or make it smaller)' : 'it has no text'}`);
    }
    const out = cuts.length ? b.scad.difference(m, cuts) : m;
    if (places.length) labelPlaces.set(out, places);
    return out;
  }
  const cut = labelCut(b.scad, m, rts, lines, no, (p: LabelPlace) => {
    const at = pose ? poseToWorld(pose, p.at) as [number, number] : p.at, tip = pose ? poseToWorld(pose, [p.at[0] + p.dir[0], p.at[1] + p.dir[1]]) as [number, number] : [p.at[0] + p.dir[0], p.at[1] + p.dir[1]];
    places.push({ at: [at[0], at[1]], heading: heading([tip[0] - at[0], tip[1] - at[1]]), text: p.text, cap: p.cap });
  });
  const out = cut ? b.scad.difference(m, [cut]) : m;
  if (places.length) labelPlaces.set(out, places);
  return out;
}
/** (expert, stage 6) Where each labelled part's labels went (labelled), for its baked data and the plan. */
const labelPlaces = new WeakMap<Man, PlacedLabel[]>();
/** Is q (mm, as the part) over the part's floor, its bottom 0.3 mm up? */
function overFloor(b: PieceBuild, m: Man, q: [number, number]): boolean {
  const bb = m.boundingBox();
  if (q[0] < bb.min[0] || q[0] > bb.max[0] || q[1] < bb.min[1] || q[1] > bb.max[1]) return false;
  return !b.scad.w.CrossSection.square([0.4, 0.4], true).translate(q).intersect(m.slice(bb.min[2] + 0.3)).isEmpty();
}
/** A part's labels on the plan (Overlay.labels), its name with them. */
function labelsSeen(b: PieceBuild, ls: PlacedLabel[] | undefined, part: string) { if (ls?.length) (b.overlay.labels ??= []).push(...ls.map((l) => ({ ...l, part }))); }

/**
 * A part with the studs put on after the cuts (crossing.ts after: the ones outside the stock rails of points another
 * track runs through): each one whose whole footing the part has, the bed's top under all of it and 0.2 more all round
 * (no part's edge, no pocket), and nothing of the part above the bed within 0.1 of it. The others (on a cut, by an
 * edge) aren't made. So the piece is cut as it was without them, and each is a whole stud on one part.
 */
function standStuds(b: PieceBuild, m: Man, pts: [number, number][]): Man {
  const { scad, track } = b, on = studsStanding(scad, track, m, pts);
  return on.length ? scad.union([m, ...on.map((q) => T(track.stud(track.c.postD, track.c.postH), [q[0], q[1], PLATE_H - 0.2]))]) : m;
}
/** The ones of pts that stand on m (standStuds). */
function studsStanding({ w }: Scad, track: Track, m: Man, pts: [number, number][]): [number, number][] {
  if (!pts.length || m.numTri() === 0) return [];
  const r = track.c.postD / 2, bb = m.boundingBox();
  if (bb.min[2] > PLATE_H - 0.5 || bb.max[2] < PLATE_H - 0.01) return [];
  const mine = pts.filter((q) => q[0] > bb.min[0] + r && q[0] < bb.max[0] - r && q[1] > bb.min[1] + r && q[1] < bb.max[1] - r);
  if (!mine.length) return [];
  const under = m.slice(PLATE_H - 0.1), footing = under.offset(-(r + 0.2), 'Round', 2, 24);
  const overs = [0.05, 0.7, track.c.postH - 0.25].map((dz) => m.slice(PLATE_H + dz)), over = w.CrossSection.union(overs), room = over.offset(r + 0.1, 'Round', 2, 24);
  const ok = footing.subtract(room), rings = ok.toPolygons() as [number, number][][];
  for (const k of [under, footing, ...overs, over, room, ok]) k.delete();
  return mine.filter((q) => {
    let inside = false;
    for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xa, ya] = ring[i], [xb, yb] = ring[j];
      if ((ya > q[1]) !== (yb > q[1]) && q[0] < xa + ((q[1] - ya) * (xb - xa)) / (yb - ya)) inside = !inside;
    }
    return inside;
  });
}

/**
 * Where no cut goes by a track's end inside a piece (P: the end; into: 1 at its start, -1 at its end, the way back along
 * it), other track going on past it. On sleepers the end connector's two sides are held by the last sleeper before it: a
 * cut nearer the end than that sleeper's middle left the connector a part of its own, or two (the R56 switch with its
 * turnout curve: 1379 and 625 mm3, in one file). On a solid bed or ballast, or near, clear of
 * the connector itself.
 */
function endKeep(b: PieceBuild, rt: Route, P: Pose, into: number, near = false): Keep[] {
  const { o, track } = b, hw = sleeperLenOf(rt, track.c.sleeperLen) / 2, out: Keep[] = [];
  const back = b.sleepered && !near ? ((o.sleeperGapStuds ?? 2) + (o.sleeperWidthStuds ?? 2) / 2) * STUD : 0;
  if (!back) { for (let x = -hw; x <= hw + 1e-9; x += STUD) { const q = poseToWorld(P, [x, into * 2]); out.push([q[0], q[1], 10, 8]); } return out; }
  // (kept 7.9 clear of: up to that sleeper's middle, where a cut may go as it does through any sleeper)
  for (let y = 0; y <= back + 1e-9; y += STUD) for (let x = -hw; x <= hw + 1e-9; x += STUD) { const q = poseToWorld(P, [x, into * y]); out.push([q[0], q[1], 10, 7.9]); }
  return out;
}
/** The ends of a piece's tracks well inside it (not at its edges, where a part's ends are, nor where another track joins on), kept clear of. */
function endsInside(b: PieceBuild, routes: Route[], box: Rect): Keep[] {
  return routes.flatMap((rt) => ([[0, 1], [routeLength(rt), -1]] as const).flatMap(([s, into]) => {
    const P = routePose(rt, s), joined = routes.some((r2) => r2 !== rt && [0, routeLength(r2)].some((v) => { const q = routePose(r2, v); return Math.hypot(q[0] - P[0], q[1] - P[1]) < 1; }));
    return joined || P[0] < box[0] + 24 || P[0] > box[2] - 24 || P[1] < box[1] + 24 || P[1] > box[3] - 24 ? [] : endKeep(b, rt, P, into);
  }));
}

/** (mm) A section's middle cut puts no rail-end tongue this near the joint at a track's own end (halved). */
const MID_JOINT_GAP = 6;
/** (mm3) A bit of track smaller than this is an end connector, or less of one, cut off on its own (under 5 a cut drops it itself: cutter.ts tidy). */
const CUT_OFF = 1000;
/**
 * Has a part a cut left a bit that small on its own, or is it one? Two lengths of track in it that don't touch are no
 * fault: they're parts of their own later. (Looked at apart from cutContext's bodies, which notes a part as in one body,
 * and rehome then passes its loose chips over.) at: only a bit by one of these ends (endKeep's points) counts. One
 * anywhere else is there however the ends are kept clear of, and rehome puts it with the part it's from: a narrow-gauge
 * crossing's, 129 mm3 and 30 mm from any end, had its part cut twice for nothing, an eighth of its whole build's time.
 */
function cutOff(b: PieceBuild, m: Man, at?: Keep[]): boolean {
  const by = (x: Man) => { if (!at) return true; const { min, max } = x.boundingBox(); return at.some((q) => Math.hypot(Math.max(0, min[0] - q[0], q[0] - max[0]), Math.max(0, min[1] - q[1], q[1] - max[1])) < 2 * STUD); };
  if (bodyCount(m) < 2) return m.volume() < CUT_OFF && by(m);
  return arena(b.w, () => flat(b.w, m).decompose().some((x) => { const v = x.volume(); return v > 5 && v < CUT_OFF && by(x); }), () => []);
}

/** Cut lines across a box as the stretches of bed kept along them (BedKept). */
const linesIn = (lines: CutLine[], r: number[]): BedKept[] => lines.map((L) => (L.d[0] !== 0 ? { p: [r[0], L.p[1]], d: [1, 0], len: r[2] - r[0] } : { p: [L.p[0], r[1]], d: [0, 1], len: r[3] - r[1] }));
/** A stretch of bed across a track where two of its pieces join, at P. */
const bedAcross = (rt: Route, P: Pose, sl: number): BedKept => {
  const hw = sleeperLenOf(rt, sl) / 2, p = poseToWorld(P, [-hw, 0]), h = (P[2] * Math.PI) / 180;
  return { p: [p[0], p[1]], d: [Math.cos(h), Math.sin(h)], len: 2 * hw, joint: [P[0], P[1]] };
};
/** (the ballast printed apart) Those of the track's stretches of bed (PieceBuild.trackKept) over a piece of it, in a box round the piece, with how far along the track the seat has room for them; not a joint where the piece has an end too (ends). */
const keptOver = (kept: BedKept[], box: number[], ends: Pose[]): BedKept[] => kept.filter((q) => {
  if (q.joint && ends.some((e) => Math.hypot(e[0] - q.joint![0], e[1] - q.joint![1]) < 1)) return false;
  const e = [q.p[0] + q.d[0] * q.len, q.p[1] + q.d[1] * q.len];
  return [0, 1].every((k) => Math.min(q.p[k], e[k]) < box[k + 2] + 10 && Math.max(q.p[k], e[k]) > box[k] - 10);
}).map((q) => ({ ...q, room: q.joint ? SEAT_JOINT : Math.max(SEAT_CUT, (q.reach ?? 0) + 4) }));
/** The track's cuts of those, for the seat to be made round its sleepers as they are with its bed kept there (crossing.ts bedAt): some beside a cut are left out or moved. */
const cutBeds = (kept: BedKept[]) => { const cuts = kept.filter((q) => !q.joint).map(({ p, d, len, reach }) => ({ p, d, len, ...(reach !== undefined && { reach }) })); return cuts.length ? cuts : undefined; };
/** Those stretches of bed in plan: along each track by one, as wide as its sleepers (and wider, each side), from room before it to room past. */
function bandsAt(b: PieceBuild, rts: Route[], kept: BedKept[], wider = 0): CS[] {
  const { scad, track } = b, bands: CS[] = [];
  for (const rt of rts) {
    const L = routeLength(rt), n = Math.max(1, Math.ceil(L)), hw = sleeperLenOf(rt, track.c.sleeperLen) / 2 + wider, at = (k: number) => routePose(rt, (L * k) / n);
    for (const q of kept) {
      const near = (k: number) => { const P = at(k), dx = P[0] - q.p[0], dy = P[1] - q.p[1], u = dx * q.d[0] + dy * q.d[1]; return Math.abs(dy * q.d[0] - dx * q.d[1]) < q.room! && u > -10 && u < q.len + 10; };
      for (let k = 0; k <= n; k++) {
        if (!near(k)) continue;
        const k0 = k;
        while (k < n && near(k + 1)) k++;
        const side = (off: number) => Array.from({ length: k - k0 + 1 }, (_, j) => railPoint(rt, (L * (k0 + j)) / n, off));
        if (k > k0) bands.push(scad.polygon([...side(-hw), ...side(hw).reverse()]));
      }
    }
  }
  return bands;
}
/**
 * The ballast printed apart, its seat with room for the track's bed at those places (kept: keptOver's): cut down to the
 * bed's underside along each track there, as wide as its sleepers and the seat's fit, from its room before to its room past. A
 * stud on the ballast's step it takes part of goes whole; and none is stood there later (after: standStuds).
 */
function seatRoom(b: PieceBuild, m: Man, rts: Route[], kept: BedKept[], after?: [number, number][]): Man {
  if (!kept.length || m.numTri() === 0) return m;
  const { w, scad, track } = b, bands = bandsAt(b, rts, kept, b.seatTol ?? 0);
  if (!bands.length) return m;
  const room = w.CrossSection.union(bands), r = track.c.postD / 2;
  if (after?.length) after.splice(0, after.length, ...after.filter((q) => w.CrossSection.circle(r, 16).translate(q).intersect(room).isEmpty()));
  // (the step's studs, round and whole, that it takes part of)
  const studs = m.slice(track.o.studH / 2).decompose().filter((cs) => {
    const bb = cs.bounds(), x = bb.max[0] - bb.min[0], y = bb.max[1] - bb.min[1];
    return Math.abs(x - y) < 0.1 && Math.abs(x - 2 * r) < 0.2 && cs.area() > 0.9 * Math.PI * r * r && !cs.intersect(room).isEmpty() && cs.subtract(room).area() > 0.01;
  }).map((cs) => { const bb = cs.bounds(); return w.CrossSection.circle(r + 0.05, 32).translate([(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2]); });
  return scad.difference(m, [T(scad.extrude(studs.length ? w.CrossSection.union([room, ...studs]) : room, 200), [0, 0, 0])]);
}

/** (mm) How much bigger than its tracks' beds a piece can be: a lever's arm out at either side. */
const ARM_OUT = 96;
/** Is a piece in a box this big near enough the print bed's size that the track in it may be cut? */
const nearlyTooBig = (o: { printBedX: number; printBedY: number }, box: number[]) => { const w2 = box[2] - box[0] + ARM_OUT, h2 = box[3] - box[1] + ARM_OUT; return !((w2 <= o.printBedX && h2 <= o.printBedY) || (w2 <= o.printBedY && h2 <= o.printBedX)); };

/** rebuild: (sleepers) the piece built again with the bed kept across the cut lines (crossing.ts bedAt). */
function addTrack(b: PieceBuild, name: string, world0: Man, pieceRoutes: Route[], size?: string, rebuild?: (lines: CutLine[]) => Man, after: [number, number][] = []) {
  const { w, scad, o, track, cut: cx } = b, bp = cx.bp;
  const bb = world0.boundingBox(), r: Rect = [bb.min[0], bb.min[1], bb.max[0], bb.max[1]];
  if (b.beds && (b.beds.joints || !rebuild || (!bp && cx.fitsBed(world0)))) return;
  if (!bp && cx.fitsBed(world0)) { const lm = labelled(b, standStuds(b, world0, after), pieceRoutes, size); return add(b, name, TRACK_COLOR, lm, lm); }
  // too big for the print bed (or at the baseplate edges): cut across the
  // track (tiles.ts planCuts), each part joined to the next like LEGO track
  const inside = b.sleepered ? endsInside(b, pieceRoutes, r) : [];
  const cutUp = (ends: Keep[]) => {
    const plan = planCuts(r, o.printBedX, o.printBedY, bp, (o.baseplateX ?? 0) * 8, (o.baseplateY ?? 0) * 8, [...cx.pointsAvoid, ...ends], pieceRoutes, cx.bandHalf, cx.jointRoom, track.c.railOffset, cx.crossings);
    // (baseplate edges always joined: two or more axles across, as far apart as they go, where the bed's thick enough for them (on ballast), else peg and clip; the cuts to fit the bed as chosen)
    // (with Parts join with: Straight cuts, the baseplate edges too)
    const lj = (v: number) => (o.joint === 'butt' ? {} : plan.edges?.has(v) ? { joint: 'axle' as const } : plan.combs?.has(v) ? { comb: true } : {});
    const lines: CutLine[] = [...plan.xs.map((x): CutLine => ({ p: [x, 0], d: [0, 1], ...lj(x) })), ...plan.ys.map((y): CutLine => ({ p: [0, y], d: [1, 0], ...lj(y) }))];
    if (b.beds) { b.beds.put.push(...linesIn(lines, r)); return { plan, all: [] as Man[], off: false }; }
    b.prog.steps++; b.prog.step(plan.why === 'bed' ? `Cutting ${name} to fit the print bed` : `Cutting ${name} at the baseplate edges`);
    const world = rebuild && lines.length ? rebuild(lines) : world0;
    const cut = cached(`cut:${bp}:${o.joint}:${JSON.stringify(track.o.studGrid ?? 0)}:${o.tongueRails ?? 'all'}:${JSON.stringify(lines)}:${JSON.stringify(pieceRoutes)}:${sizeKey(world)}`, () => arena(w, () => { const holes: Keep[] = [], taken: JointAt[] = []; return { cells: cutPiece(scad, track, world, pieceRoutes, lines, cx.join.joint, cx.join.flatRails, cx.noTongue, holes as [number, number, number][], cx.fitsBed, taken), holes, taken }; }, (r2) => r2.cells), true);
    const cells = cut.cells, ek = ends.length ? `ends${JSON.stringify(ends)}:` : '';
    const fitAll = cx.fitter(pieceRoutes, [...ends, ...cut.holes], [...cut.taken]);
    const fit = cached(`fit:${o.printBedX}x${o.printBedY}:${bp}:${o.joint}:${JSON.stringify(track.o.studGrid ?? 0)}:${o.tongueRails ?? 'all'}:${JSON.stringify(lines)}:${JSON.stringify(pieceRoutes)}:${ek}${sizeKey(world)}`, () => {
      // (and each part gripping along its cut edges too)
      const parts0 = cells.flatMap((m) => arena(w, () => fitAll(m), (r2) => r2)); // (each cell's leftovers freed as it goes)
      if (parts0.length < 2) return { parts: parts0, off: false };
      // (off: a bit cut off by a track's end, looked for before what's loose still is put across a cut's gap: cut again
      // clear of that end if it can be, first)
      const near = cx.rehome(cx.whole(world, parts0)), off = inside.length > 0 && near.some((m) => cutOff(b, m, inside)), parts = cx.rehome(near, false, world);
      const gp = routePose(pieceRoutes[0], 0), bottom = world.boundingBox().min[2] + 0.02;
      return { parts: parts.map((m) => arena(w, () => (b.alongTrack ? m : edgeGrip(scad, track, m, gp, bottom, o.grip, pieceRoutes)), (r2) => [r2])), off };
    });
    return { plan, all: fit.parts, off: fit.off };
  };
  // (a part left that's no more than a track's end connector, or loose: cut again clear of the ends of tracks inside it, if
  // that fits the bed and leaves none: endsInside)
  let done = cutUp([]);
  if (b.beds) return;
  if (done.off) {
    const better = cutUp(inside);
    if (better.all.every((m) => cx.fitsBed(m) && !cutOff(b, m))) done = better;
  }
  const { plan, all } = done;
  all.forEach((m, k) => arena(w, () => { const lm = labelled(b, standStuds(b, m, after), pieceRoutes, all.length > 1 ? undefined : size, all.length > 1 ? `${k + 1}` : undefined); add(b, all.length > 1 ? `${name}${plan.why === 'baseplate' ? '-plate' : ''}${k + 1}` : name, TRACK_COLOR, lm, lm); }, () => []));
  if (all.some((m) => !cx.fitsBed(m))) b.bedWarnings.add(`some parts don't fit the ${o.printBedX} x ${o.printBedY} print bed: there's nowhere left to cut them`);
  for (const m of all) if (!cx.fitsBed(m)) bedIssue(b, m.boundingBox(), cx.tightOf(m));
}

const place = (m: Man, P: Pose) => T(R(m, [0, 0, P[2]]), [P[0], P[1], 0]);

// ---- (prototype) layered: the piece in two layers stacked from the top ----
// The lower layer (the ballast's bottom, with the pockets the moving parts
// sit in) and the deck over it (the bed, rails and frogs, slotted for the
// blades): the moving parts are dropped in and the deck laid on, held by
// studs on the lower layer under the deck, which is hollow over them as a
// LEGO plate is (2 x 2 studs inside a wall round a tube, or two in a row
// with a pin between), as LEGO plates stack.
/**
 * Where the lid goes over a points set, in its frame: the bed across all its
 * routes from before the toe to past the heels, and the throw's arm out to
 * the stud line past the lever, on whole studs.
 */
function lidRects(track: Track, frameRoutes: Route[], v: { toeY: number; pointsEndY: number; throwDir: number; leverX: number; throwY: number; throwStockX: number }) {
  const y0 = Math.floor((v.toeY - 16) / 8) * 8, y1 = Math.ceil((v.pointsEndY + 12) / 8) * 8;
  let x0 = Infinity, x1 = -Infinity;
  for (const rt of frameRoutes) {
    const L = routeLength(rt), n = Math.max(1, Math.ceil(L / 2));
    for (let k = 0; k <= n; k++) for (const off of [-track.c.sleeperLen / 2, track.c.sleeperLen / 2]) {
      const q = railPoint(rt, (L * k) / n, off);
      if (q[1] >= y0 && q[1] <= y1) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); }
    }
  }
  const xOut = v.throwDir * Math.ceil((v.throwDir * (v.leverX + v.throwDir * 10)) / 8 - 1e-6) * 8;
  return [
    [Math.floor(x0 / 8) * 8, Math.ceil(x1 / 8) * 8, Math.max(8, y0), y1],
    [Math.min(v.throwStockX, xOut), Math.max(v.throwStockX, xOut), v.throwY - 12, v.throwY + 12],
  ] as [number, number, number, number][];
}
/**
 * The piece and a lid over each points set (lidRects, in frame P): the lid
 * is everything above the moving parts there (bed, rails, frog, slotted for
 * the blades; the arm's top with the lever's ears), the piece keeps the
 * floor, the points' pockets and the throw's slot under it. Studs on the
 * piece hold it on: in fours, the lid hollow over each four as a 2 x 2
 * plate's underside (a wall round them, a tube between), or where there's
 * no room for four, two in a row as a 1 x 2 plate's (a channel, a pin
 * between them); the groups 3 studs apart or more.
 */
function layerSplit(scad: Scad, track: Track, params: SwitchParams, whole: Man, lids: { P: Pose; rects: [number, number, number, number][] }[], gp: Pose) {
  const zs = switchGlobals(params).cavityTop;
  const prisms = lids.flatMap(({ P, rects }) => rects.map((r) => place(T(scad.cube([r[1] - r[0], r[3] - r[2], 100 - zs]), [r[0], r[2], zs]), P)));
  const region = scad.union(prisms);
  let lower = scad.difference(whole, [region]), deck = scad.intersection(whole, region);
  // the studs that hold it: in groups on the stud grid, where both are solid round the group (and the lid thick enough over it)
  const bb = deck.boundingBox(), sl = lower.slice(zs - 0.3), d0 = deck.slice(zs + 0.3), d1 = deck.slice(zs + 2.3), CS2 = scad.w.CrossSection;
  const studs: Man[] = [], hollows: (typeof sl)[] = [], got: [number, number][] = [];
  const reach = Math.ceil((Math.hypot(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1]) + Math.hypot(bb.min[0] - gp[0], bb.min[1] - gp[1])) / 8) + 2;
  const wq = (lx: number, ly: number) => poseToWorld(gp, [lx, ly]);
  const put = (cs: typeof sl, c: [number, number], turn = 0) => cs.rotate(gp[2] + turn).translate(c);
  const solid = (r: typeof sl) => [sl, d0, d1].every((cs) => r.subtract(cs).area() < 0.01);
  const far = (c: [number, number]) => got.every((q) => Math.hypot(q[0] - c[0], q[1] - c[1]) > 22);
  const inBox = (c: [number, number]) => c[0] > bb.min[0] && c[0] < bb.max[0] && c[1] > bb.min[1] && c[1] < bb.max[1];
  const fit = track.o.antistudFit ?? ANTISTUD_FIT, hh = 8 - BOTTOM_WALL;
  const four = CS2.square([2 * hh, 2 * hh], true).subtract(CS2.circle((TUBE_OD - fit) / 2, 24).subtract(CS2.circle((TUBE_ID + fit) / 2, 24)));
  const two = rowUnderside(scad, track, -8, 8);
  // (2 x 2 studs about a grid corner)
  for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) {
    const c = wq(8 * i, 8 * j);
    if (!inBox(c) || !far(c) || !solid(put(CS2.square([16.4, 16.4], true), c))) continue;
    got.push(c); hollows.push(put(four, c));
    for (const dx of [-4, 4]) for (const dy of [-4, 4]) { const q = wq(8 * i + dx, 8 * j + dy); studs.push(T(track.stud(), [q[0], q[1], zs - 0.01])); }
  }
  // (two in a row, along the grid or across it, where four don't fit)
  for (const turn of [0, 90]) for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) {
    const c = turn ? wq(4 + 8 * i, 8 * j) : wq(8 * i, 4 + 8 * j);
    if (!inBox(c) || !far(c) || !solid(put(CS2.square([16.4, 8.4], true), c, turn))) continue;
    got.push(c); hollows.push(put(two, c, turn));
    for (const d of [-4, 4]) { const q = turn ? wq(4 + 8 * i, 8 * j + d) : wq(8 * i + d, 4 + 8 * j); studs.push(T(track.stud(), [q[0], q[1], zs - 0.01])); }
  }
  if (studs.length) { lower = scad.union([lower, ...studs]); deck = scad.difference(deck, [T(scad.extrude(CS2.union(hollows), track.o.studH + 0.2), [0, 0, zs - 0.01])]); }
  return { lower, deck };
}

/** (mm) A corner of bed two parts share, thinner than this both ways across it: one gives it up (cornersGiven). Wider, it's no corner: left for the checks to find. */
const CORNER = 5;
/** (mm) How far clear of the other part a corner given up is cut. */
const CORNER_CLEAR = 0.15;
/**
 * Where a section's bed lies in a corner of another section's, and gives it up: each section's outlines (mm), by its
 * place in the plan. Two pieces whose bases overlap are built as one (planSections), but that's looked for at points
 * 6 and 8 mm apart: a sleeper's corner a few mm into the next part's was in both (a narrow-gauge curve's in the end of
 * the standard track beside it, 8 x 1.4 mm). And a lever's housing isn't a track's base at all: two of them back to back
 * between tracks 15.94 studs apart were half a mm in each other. A housing gives way to track, the later part to the
 * earlier; a piece within a connector's length of its end only if the other is too.
 */
function cornersGiven(b: PieceBuild, all: Route[], plan: ReturnType<typeof planSections>, splits: SplitParts[], solSplits: Split[]): Map<number, [number, number][][]> {
  const { w, scad, track, cut: cx } = b, given = new Map<number, [number, number][][]>();
  if (plan.sections.length < 2) return given;
  arena(w, () => {
    const secOf = new Map(plan.sections.flatMap((sec, si) => sec.map((k) => [k, si] as const)));
    type Foot = { si: number; cs: CS; box: number[]; ends: Pose[]; arm: boolean };
    const boxOf = (cs: CS) => { const q = cs.bounds(); return [q.min[0], q.min[1], q.max[0], q.max[1]]; };
    // (the outward heading at each end: two pieces joined there meet face to face, and nothing's a corner)
    const feet: Foot[] = plan.pieces.map(([i, a, e], k) => {
      const rt = all[i], hw = cx.bandHalf0 + (railOffsetOf(rt, track.c.railOffset) - track.c.railOffset), n = Math.max(2, Math.ceil((e - a) / 4));
      const side = (off: number) => Array.from({ length: n + 1 }, (_, j) => railPoint(rt, a + ((e - a) * j) / n, off)), p0 = routePose(rt, a), p1 = routePose(rt, e);
      const cs = scad.polygon([...side(-hw), ...side(hw).reverse()]);
      return { si: secOf.get(k)!, cs, box: boxOf(cs), ends: [[p0[0], p0[1], p0[2] + 180], p1], arm: false };
    });
    for (const sp of splits) {
      const ss = solSplits[sp.src], toeS = ss.merge ? ss.spans[0][1] : ss.spans[0][0], k = plan.pieces.findIndex(([i, a, e]) => i === ss.routes[0] && toeS >= a - 1e-6 && toeS <= e + 1e-6);
      if (k < 0 || !sp.adds.length) continue;
      const cs = w.CrossSection.union(sp.adds.map((m) => m.project()));
      if (!cs.isEmpty()) feet.push({ si: secOf.get(k)!, cs, box: boxOf(cs), ends: [], arm: true });
    }
    const nearEnd = (f: Foot, q: number[]) => f.ends.some((e) => { const l = worldToPose(e, [q[0], q[1]]); return Math.abs(l[1]) < STUD + 1; });
    feet.forEach((f, i) => feet.slice(i + 1).forEach((g) => {
      if (f.si === g.si || f.box[0] >= g.box[2] || f.box[2] <= g.box[0] || f.box[1] >= g.box[3] || f.box[3] <= g.box[1]) return;
      if (f.ends.some((p) => g.ends.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < STUD / 2 && Math.cos(((p[2] - q[2]) * Math.PI) / 180) < -0.99))) return;
      for (const c of f.cs.intersect(g.cs).decompose()) {
        if (c.area() < 0.1 || !c.offset(-CORNER / 2, 'Miter', 2).isEmpty()) continue;
        const bb = c.bounds(), at = [(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2];
        const [first, last] = f.si < g.si ? [f, g] : [g, f];
        const by = f.arm !== g.arm ? (f.arm ? f : g) : nearEnd(last, at) && !nearEnd(first, at) ? first : last;
        // (not the joints of its own that stand out past its other tracks' ends there: their rails' tongues and what's under them)
        const own = feet.filter((o) => o.si === by.si && !o.arm).flatMap((o) => o.ends).filter((e) => Math.hypot(e[0] - at[0], e[1] - at[1]) < 60)
          .map((e) => { const hw = track.c.railOffset + 4.1; return w.CrossSection.square([2 * hw, STUD + 0.2]).translate([-hw, -0.1]).rotate(e[2]).translate([e[0], e[1]]); });
        const cs = c.offset(CORNER_CLEAR, 'Miter', 2), left = own.length ? cs.subtract(w.CrossSection.union(own)) : cs;
        const polys = (left.toPolygons() as [number, number][][]).map((pl) => pl.map((q): [number, number] => [Math.round(q[0] * 1000) / 1000, Math.round(q[1] * 1000) / 1000]));
        if (polys.length) given.set(by.si, [...(given.get(by.si) ?? []), ...polys]);
      }
    }));
  }, () => []);
  return given;
}
/** A part less the corners it gives up (cornersGiven), cut straight down through its bed; a stud on its sleepers the cut touches goes whole. */
function cornersOff(b: PieceBuild, m: Man, polys: [number, number][][]): Man {
  const { w, scad } = b, to = new w.CrossSection(polys), out = yielded(b, m, to, PLATE_H + 0.01);
  const studs = scad.intersection(out, T(scad.extrude(to.offset(6, 'Round'), 1.2), [0, 0, PLATE_H + 0.3])).decompose().map((c) => c.boundingBox())
    .filter((bb) => bb.max[0] - bb.min[0] < 5.4 && bb.max[1] - bb.min[1] < 5.4 && !to.intersect(w.CrossSection.square([bb.max[0] - bb.min[0], bb.max[1] - bb.min[1]]).translate([bb.min[0], bb.min[1]])).isEmpty());
  return unchipped(w, studs.length ? scad.difference(out, studs.map((bb) => T(scad.cube([bb.max[0] - bb.min[0] + 0.04, bb.max[1] - bb.min[1] + 0.04, 3]), [bb.min[0] - 0.02, bb.min[1] - 0.02, PLATE_H]))) : out);
}

/** (mm2) A loose bit is put back on the part it lies against by more than this: over a slit or an edge, less. */
const BIT_FACE = 3;
/**
 * The parts of a piece built in blocks (tiled), each made with no other block's in sight: a bit one block's cuts left loose
 * (rehome) that is one with a part of another block, put back on that part, the one it lies against most of those that
 * still fit the bed with it. The rest are as they were.
 */
function bitsAcross<P extends Baked & { block: number; bits?: boolean }>(b: PieceBuild, out: P[]): P[] {
  const { w } = b, meets = (p: { min: number[]; max: number[] }, q: { min: number[]; max: number[] }) => [0, 1, 2].every((k) => p.min[k] <= q.max[k] + 0.5 && q.min[k] <= p.max[k] + 0.5);
  if (!out.some((p) => p.bits)) return out;
  const parts = [...out];
  /** p's solid, its supports with it (each goes with the body it's nearest, kernel.ts). */
  const solid = (p: P) => { const m = solidFrom(w, p.positions), own = m && p.supports && solidFrom(w, p.supports); return own ? withSupports(w, m, own) : m; };
  /** p with this shape instead (finished, all but its file), its labels and all else as they were. */
  const as = (p: P, m: Man): P => { const { tight: _, turn: _2, supports: _3, ...rest } = p, now = bake(b, m, true), says = [...(p.says ?? []), ...(now.says ?? [])]; return { ...rest, ...now, ...(says.length && { says }) } as unknown as P; };
  out.forEach((p, i) => { if (p.bits) arena(w, () => {
    const bs = solid(parts[i])?.decompose().sort((x, y) => y.volume() - x.volume()) ?? [], body = bs.filter((x, k) => k === 0 || x.volume() >= LOOSE_BIT), left = [...body];
    for (const bit of bs.slice(body.length)) {
      const bb = bit.boundingBox(), near = parts.flatMap((q, k) => {
        if (q.block === p.block || !meets(q.box, bb)) return [];
        const m = solid(q);
        if (!m) return [];
        const face = Math.max(...[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, y]) => bit.translate([0.03 * x, 0.03 * y, 0]).intersect(m).volume() / 0.03));
        return face > BIT_FACE ? [{ k, m, face }] : [];
      }).sort((x, y) => y.face - x.face);
      const to = near.map(({ k, m }) => ({ k, m, u: flat(w, m.add(bit)) })).find(({ k, m, u }) => bodyCount(u) === bodyCount(m) && (b.cut.fitsBed(u) || !parts[k].fits));
      if (to) parts[to.k] = as(parts[to.k], to.u); else left.push(bit);
    }
    if (left.length < bs.length) parts[i] = as(parts[i], left.length > 1 ? w.Manifold.compose(left) : left[0]);
  }, () => []); });
  return parts;
}

// (tiles: tiled)
const MARGIN = 72; // (past a cropped end's effects on the bed and underside, true)
const BLOCK = 450; // (built together: about as much as builds quickly)

// In separate pieces with ordinary track ends, the plate-style way (sections.ts):
// each section built from its own pieces of track, its cut ends given
// standard end connectors.
function sectioned(b: PieceBuild, name: string, all: Route[], checks: CheckRail[], splits: SplitParts[], solSplits: Split[], copt: typeof CROSSING_DEFAULTS, key: string) {
  const { w, scad, o, track, cut: cx } = b, { bp, bandHalf, join, fitsBed, noTongue } = cx;
  // (the longest plain piece: as long as goes on the bed beside the track's width, corner to corner if that's longer)
  const room = longestFit(2 * bandHalf, o.printBedX, o.printBedY) - 4, exact = Math.max(0, Math.round(o.pieceLengthStuds ?? 16)) * 8;
  // (pieces of the length set, if they fit the bed; else as long as fits)
  const ex = exact > 0 && exact <= room ? exact : 0;
  const plates = bp ? { size: bp, x: (o.baseplateX ?? 0) * 8, y: (o.baseplateY ?? 0) * 8 } : undefined;
  // (bought pieces on: plain stretches cut where LEGO's straights, its R40 curves and BrickTracks' curves would join,
  // so those pieces are them; on ballast, a curve's ballast printed alone under it)
  // ('lego-only': LEGO's straights and R40 curves bought, BrickTracks' radii printed)
  // (bought: only track at LEGO's gauge, 4 studs, the design's or a route's own)
  const isStd = (rt: Route) => (rt.gauge ?? track.c.trackGauge) === 40;
  const bought = (o.legoTrack ?? 'lego') !== 'print' && all.some(isStd), legoOnly = o.legoTrack === 'lego-only';
  const std = bought ? (legoOnly ? new Map([[40 * 8, STD_CURVES.get(40 * 8)!]]) : STD_CURVES) : undefined;
  const stdStraights = bought && !legoOnly ? BT_STRAIGHTS.map(([l]) => l) : [], lead = bought && !legoOnly ? BT_LEAD : 0;
  const tables = b.tables, seamOf = tables.length ? (q: [number, number]) => tableAt(tables, q) : undefined;
  // (the longest piece of a segment that goes on the bed, turned any way, a millimetre to spare: by its radius and its base's reach)
  const fitLens = new Map<string, number>();
  const pieceFit = (sg: Route['segments'][number], half: number) => {
    const r = sg.kind === 'arc' ? sg.radius : 0, k = `${r}:${half}`;
    if (!fitLens.has(k)) fitLens.set(k, longestTrack(r, half, Math.min(half, track.c.sleeperLen / 2), END_REACH + 0.5, o.printBedX, o.printBedY) - 1);
    return fitLens.get(k)!;
  };
  // (the hand cuts across these routes (expert): joints of the plan's too; with none, the plan and its key as ever)
  const hc = b.handCuts && handCutsFor(b.handCuts, all);
  // (the ends of these routes cut where they join the next track inside trackwork (jointcuts.ts): none of the app's own joints close by)
  const jAt = (P: Pose) => !!b.jointCuts?.some((c) => [c.at, ...(c.more ?? [])].some((q) => Math.hypot(q[0] - P[0], q[1] - P[1]) < 1));
  const jointEnds = b.jointCuts?.length ? all.map((rt): [boolean, boolean] => [jAt(routePose(rt, 0)), jAt(routePose(rt, routeLength(rt)))]) : undefined;
  const plan = cached(`secplan:${key}:${room}:${o.printBedX}x${o.printBedY}:${bandHalf}:${ex}:${JSON.stringify(plates)}:${JSON.stringify(std && [...std])}:${stdStraights}:${lead}:${JSON.stringify(tables)}${hc ? `:hand${JSON.stringify(hc.hand)}` : ''}${jointEnds ? `:je${JSON.stringify(jointEnds)}` : ''}`, () => planSections(all, solSplits, cx.bandHalf0, room, 40, ex, plates, std, stdStraights, lead, seamOf, track.c.trackGauge, pieceFit, hc?.hand, jointEnds));
  const st = (q: [number, number]) => `${(q[0] / 8).toFixed(0)}, ${(q[1] / 8).toFixed(0)}`;
  if (hc) {
    const at = (q: number[]) => `${+(q[0] / 8).toFixed(1)}, ${+(q[1] / 8).toFixed(1)}`;
    for (const c of hc.lost) b.bedWarnings.add(`the hand cut at ${at(c.at)} (studs) on ${c.name} isn't made: it is in points (cut before or after them)`);
    for (const bl of plan.blocked) b.bedWarnings.add(`the hand cut at ${at(routePose(all[bl.route], bl.s))} (studs) isn't made: ${bl.why === 'laid' ? 'a rail or sleeper laid by hand lies across it there (move the cut, or what\'s laid, 2 studs clear)' : bl.why === 'rails' ? 'a guard rail\'s tapered end or a check rail added by hand is there (move the cut, or the rail)' : bl.why === 'points' ? 'it is in points or a crossing (cut before or after them)' : 'the track is one part with the track beside it there'}`);
  }
  if (hc) for (const g of plan.gapped) b.bedWarnings.add(`the hand cut at ${routePose(all[g.route], g.s).slice(0, 2).map((v) => +(v / 8).toFixed(1)).join(', ')} (studs) isn't made: a gap in a rail is there (move one of them 2 studs)`);
  // (where the track's cut across into pieces: for the plan)
  (b.overlay.joints ??= []).push(...plan.pieces.flatMap(([i, a]) => (a > 0 ? [[routePose(all[i], a)[0], routePose(all[i], a)[1]] as [number, number]] : [])));
  for (const sm of plan.seams) b.bedWarnings.add(sm.kind === 'blocked' ? `a table's seam crosses points or a crossing at ${st(sm.at)} (studs): the track isn't cut there (move the table's edge)`
    : `a table's seam at ${st(sm.at)} (studs) isn't where two track pieces join: the piece there is printed in two (move the table's edge to a joint to buy it)`);
  // (only where its pieces join: their end connectors, bed there)
  if (b.beds?.joints) {
    for (const [i, a] of plan.pieces) if (a > 0) b.beds.put.push(bedAcross(all[i], routePose(all[i], a), track.c.sleeperLen));
    return;
  }
  const gridPose = b.gridPose;
  const gives = cornersGiven(b, all, plan, splits, solSplits);
  b.prog.steps += plan.sections.length;
  // (its sections' numbers: on from the ones before it)
  const base = b.num.sec;
  b.num.sec += plan.sections.length;
  // (middleCut's last: did it go by the way the track runs in the section, not where its route starts; and asked to go by that instead)
  const way = { turned: false, asStarts: false };
  /**
   * Where to cut a section of two tracks side by side (a crossover) across its middle: on each track at the joint of
   * the plain track beside it nearest the middle, stepping along between the tracks where those two aren't level
   * (a stud-grid path for splitOnPath); with sleepers, the lines of its runs, for the bed kept across them. Only for
   * tracks square to the grid; undefined when it's not two tracks wide.
   */
  const middleCut = (m: Man, sec: number[], keeps: Keep[] = []) => {
    way.turned = false;
    const h0 = routePose(all[sec.length ? plan.pieces[sec[0]][0] : 0], 0)[2], q = ((h0 % 90) + 90) % 90;
    if (Math.min(q, 90 - q) > 0.5) return undefined;
    // (the way the track runs in the section, not where its route starts, a corner away: the R56 corner's switches were
    // cut along their tracks, then across, into four parts, an end connector one of them)
    const [pi0, a0, b0] = sec.length ? plan.pieces[sec[0]] : [0, 0, 0], here = sec.length ? routePose(all[pi0], (a0 + b0) / 2)[2] : h0;
    way.turned = !way.asStarts && Math.abs(Math.cos(((here - h0) * Math.PI) / 180)) < Math.SQRT1_2;
    const h = way.turned ? h0 + 90 : h0;
    // (along: the axis the tracks run on; the cut runs across them, along the other)
    const al = Math.round(Math.abs(Math.sin((h * Math.PI) / 180))) === 1 ? 0 : 1, ac = 1 - al, axis = al === 1 ? 1 : 0;
    const bb = m.boundingBox(), lo = [bb.min[0], bb.min[1]], hi = [bb.max[0], bb.max[1]];
    if (hi[ac] - lo[ac] < 2 * track.c.sleeperLen) return undefined;
    const cMid = Math.round((lo[ac] + hi[ac]) / 2 / 8) * 8, aMid = (lo[al] + hi[al]) / 2;
    // (the plain track's joints beside it, each side of the middle)
    // (not where one of its own pieces ends inside it: keeps, the section's endKeeps)
    const joints = plan.pieces.flatMap(([pi, a, b2], k) => (sec.includes(k) ? [] : [a, b2].map((sv) => routePose(all[pi], sv))))
      .filter((jp) => jp[al] > lo[al] + 48 && jp[al] < hi[al] - 48 && jp[ac] > lo[ac] - 8 && jp[ac] < hi[ac] + 8 && !keeps.some((q) => Math.abs(q[al] - jp[al]) <= (q[3] ?? 0)));
    const nearest = (side: number) => joints.filter((jp) => Math.sign(jp[ac] - cMid) === side).map((jp) => jp[al]).sort((u, v) => Math.abs(u - aMid) - Math.abs(v - aMid))[0];
    const j0 = nearest(-1) ?? nearest(1) ?? Math.round(aMid / 8) * 8, j1 = nearest(1) ?? j0;
    // (the path in (across, along), a stud a step: from beyond one side at a0 to the middle, along to a1, on beyond the other)
    const pathAt = (a0: number, a1: number) => {
      const pts: [number, number][] = [];
      for (let c2 = cMid - Math.ceil((cMid - lo[ac] + 16) / 8) * 8; c2 < cMid; c2 += 8) pts.push([c2, a0]);
      const n = Math.round((a1 - a0) / 8);
      for (let k = 0; k <= Math.abs(n); k++) pts.push([cMid, a0 + Math.sign(n) * 8 * k]);
      for (let c2 = cMid + 8; c2 <= hi[ac] + 16; c2 += 8) pts.push([c2, a0 + 8 * n]);
      return pts.map(([c2, a2]): [number, number] => (ac === 0 ? [c2, a2] : [a2, c2]));
    };
    // (not through a lever, its two ears either side of the cut: a yard's was cut through its second switch's, one ear and
    // a corner of the housing a part of their own, 879 mm3. Through the edge of a housing is fine: a double slip's levers
    // stand 10 mm off its middle. Else straight across at the row nearest the middle that's clear of all the points' parts,
    // as every other cut is, within 6 studs; else not this way)
    const clearOf = (p2: [number, number][], ks: Keep[]) => ks.every((q) => p2.every((e, k) => k === 0 || segDist([q[0], q[1]], p2[k - 1], e) >= (q[2] ?? 22)));
    const ears = b.overlay.items.filter((it) => it.kind === 'throw').map((it): Keep => [it.at[0], it.at[1], 8]);
    const usual = pathAt(j0, j1), row = Math.round(aMid / 8) * 8;
    const path = clearOf(usual, ears) ? usual : [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6].map((k) => pathAt(row + 8 * k, row + 8 * k)).find((p2) => clearOf(p2, cx.pointsAvoid) && clearOf(p2, keeps));
    if (!path) return undefined;
    // (each straight run of the path, for the bed kept across it)
    const bedAt: { p: [number, number]; d: [number, number]; len: number }[] = [];
    for (let k = 1; k < path.length; k++) {
      const d: [number, number] = [Math.sign(path[k][0] - path[k - 1][0]), Math.sign(path[k][1] - path[k - 1][1])], last = bedAt[bedAt.length - 1];
      if (last && last.d[0] === d[0] && last.d[1] === d[1]) last.len += 8; else bedAt.push({ p: path[k - 1], d, len: 8 });
    }
    return { path, axis: axis as 0 | 1, bedAt };
  };
  /**
   * Where to cut a section of three tracks or more side by side (a throat) in two down its middle: a stud-grid path
   * along the tracks (pathSplit's, clear of the points), near the middle across them; with sleepers, its runs, for the
   * bed kept across them. Only for tracks square to the grid; undefined when it's narrower or there's no such path.
   */
  const lengthwiseCut = (m: Man, rts: Route[]) => {
    const h = routePose(rts[0], 0)[2], q = ((h % 90) + 90) % 90;
    if (Math.min(q, 90 - q) > 0.5) return undefined;
    const al = Math.round(Math.abs(Math.sin((h * Math.PI) / 180))) === 1 ? 0 : 1, ac = 1 - al;
    const bb = m.boundingBox(), lo = [bb.min[0], bb.min[1]], hi = [bb.max[0], bb.max[1]];
    if (hi[ac] - lo[ac] < 2 * track.c.sleeperLen + 24 * 8) return undefined;
    const cMid = (lo[ac] + hi[ac]) / 2, axis = (ac === 0 ? 0 : 1) as 0 | 1;
    const got = pathSplit(scad, m, rts, track.c.railOffset, cx.pointsAvoid, axis, cMid, { join, window: [cMid - 48, cMid + 48] });
    if (!got || got.parts.length < 2) return undefined;
    const bedAt: BedKept[] = got.runs.map((r) => ({ p: r.p, d: r.d, len: r.len }));
    return { path: got.path, axis, bedAt };
  };
  /**
   * A part the cuts at its tracks' joints left still too big, which no ordinary cut would part (a crossing piece with
   * frogs all along it): cut straight across its longer side on the stud-grid line nearest its middle that a cut can
   * run on, as a section too big is cut across its middle. Checked as a slip's own cuts are (cutpaths.ts pathProblem):
   * clear of every moving part, not down a rail, through a frog's V if it must. Undefined: no such line within 6 studs
   * of the middle, or the grid isn't square to the plan.
   */
  const midCut = (m: Man, rts: Route[], taken: JointAt[]): Man[] | undefined => {
    const ct = b.overlay.cutting;
    if (!ct || Math.abs(Math.sin((2 * ct.grid[2] * Math.PI) / 180)) > 1e-6) return undefined;
    const bb = m.boundingBox(), ax = bb.max[0] - bb.min[0] >= bb.max[1] - bb.min[1] ? 0 : 1, o = 1 - ax;
    const mid = (bb.min[ax] + bb.max[ax]) / 2, c0 = ct.grid[ax] + Math.round((mid - ct.grid[ax]) / 8) * 8;
    const tr = { routes: b.trackRoutes, railG: ct.railG, no: ct.no, slip: true, free: true };
    for (const k of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6]) {
      const c = c0 + 8 * k, e0 = bb.min[o] - 8, e1 = bb.max[o] + 8;
      const pts: [number, number][] = ax === 0 ? [[c, e0], [c, e1]] : [[e0, c], [e1, c]];
      if (pathProblem(pts.map((q): [number, number] => [q[0] / 8, q[1] / 8]), [], tr)) continue;
      // (cut as a section is across its middle: splitOnPath, along the grid line a stud a step)
      const g0 = ct.grid[o] + Math.floor((e0 - ct.grid[o]) / 8) * 8, path: [number, number][] = [];
      for (let v = g0; v <= e1 + 8; v += 8) path.push(ax === 0 ? [c, v] : [v, c]);
      const sp = splitOnPath(scad, m, rts, path, ax as 0 | 1, join, taken);
      if (sp.parts.length > 1) { taken.push(...sp.tongueAt); return sp.parts.map((h) => flat(w, h)); }
    }
    return undefined;
  };
  plan.sections.forEach((sec, si) => {
    b.prog.step(`Building ${name}: section ${si + 1} of ${plan.sections.length}`);
    const ps = sec.map((k) => plan.pieces[k]);
    const rts = ps.map(([i, a, b2]) => (a === 0 && b2 === routeLength(all[i]) ? all[i] : { ...subRoute(all[i], a, b2), throwSide: all[i].throwSide }));
    const pieceOf = (i: number, s: number) => ps.findIndex(([pi, a, b2]) => pi === i && s >= a - 1e-6 && s <= b2 + 1e-6);
    const cChecks = checks.flatMap((cr) => ps.flatMap(([pi, a, b2], k) => {
      if (pi !== cr.route) return [];
      // (a bit of one cut off by a joint of its track, shorter than a check rail's flare: left out. The rest of it is
      // flared away from it at the joint, and the bit stood there on its own, a nub 1 mm wide and 3.5 long)
      const s0 = Math.max(cr.s0, a), s1 = Math.min(cr.s1, b2);
      return s1 > s0 && (s1 - s0 >= CHECK_FLARE || s1 - s0 > cr.s1 - cr.s0 - 1e-6) ? [{ ...cr, route: k, s0: s0 - a, s1: s1 - a }] : [];
    }));
    // its points: those whose toe is on one of its pieces
    const mine = splits.flatMap((sp) => {
      const ss = solSplits[sp.src], toeS = ss.merge ? ss.spans[0][1] : ss.spans[0][0];
      if (pieceOf(ss.routes[0], toeS) < 0) return [];
      const inner = sp.inner.map((e) => {
        const [j, end] = e.split(':'), jj = Number(j);
        const pj = end === 'start' ? pieceOf(jj, 0) : pieceOf(jj, routeLength(all[jj]));
        return pj >= 0 ? `${pj}:${end}` : '-';
      });
      return [{ ...sp, inner, // (a blade's cut on every piece of its route here: the rail it replaces can be on a later one than the route's first)
        bladeCuts: sp.bladeCuts.flatMap(([i, m]) => ps.flatMap(([pi], k) => (pi === i ? [[k, m] as [number, Man]] : []))) }];
    });
    const secInner = b.dropInner(rts);
    // (where a piece of a track runs on into the next piece of it inside this section (both overlap other track's base,
    // sections.ts): the two fused there (crossing.ts CrossingExtras.fuse), the plan's joint between them as it was)
    const fuse = new Map(ps.flatMap(([pi, , b2], k): [number, number][] => { const j = ps.findIndex(([pj, a2]) => pj === pi && a2 === b2); return j >= 0 ? [[k, j]] : []; }));
    // (where its pieces end inside it, at a joint with the track on from them: a track's end running into the track
    // beside or across it. No cut through that end's connector: cut there, its rail-end tongues and its peg and clip,
    // which stand out past the end, were left loose in the part past the cut (endKeeps))
    const ownEnds = rts.flatMap((rt, k) => [!secInner.has(`${k}:start`) && { P: routePose(rt, 0), into: 1, rt }, !secInner.has(`${k}:end`) && { P: routePose(rt, routeLength(rt)), into: -1, rt }])
      .filter((e): e is { P: Pose; into: number; rt: Route } => !!e && !b.bufs.some((bq) => Math.hypot(bq[0] - e.P[0], bq[1] - e.P[1]) < 1));
    /** The ends of its pieces well inside m (not at its edges, where a part's ends are): points across each connector, kept out of every cut. */
    const endKeeps = (m: Man, near = false): Keep[] => {
      const bb = m.boundingBox(), inside = (q: Pose) => q[0] > bb.min[0] + 24 && q[0] < bb.max[0] - 24 && q[1] > bb.min[1] + 24 && q[1] < bb.max[1] - 24;
      return ownEnds.filter((e) => inside(e.P)).flatMap((e) => endKeep(b, e.rt, e.P, e.into, near));
    };
    /** A part too big for the bed cut (bedCut), clear of its tracks' end connectors inside it; and where that leaves one cut off (cutOff), no nearer those ends than their last sleepers, if it fits the bed and leaves none that way. */
    const bedCutHere = (m: Man, tk: JointAt[], after: [number, number][]): Man[] => {
      const had = [...tk], got = cx.bedCut(m, rts, tk, endKeeps(m, true), after), keep = b.sleepered ? endKeeps(m) : [];
      if (!keep.length || !got.some((p) => cutOff(b, p, keep))) return got;
      const tk2 = [...had], better = cx.bedCut(m, rts, tk2, keep, after);
      if (better.some((p) => !fitsBed(p) || cutOff(b, p))) return got;
      tk.splice(0, tk.length, ...tk2);
      return better;
    };
    /**
     * The section, too big for the bed, cut across its middle (or lengthwise, a throat) if it can be: its halves, not yet
     * cut to the bed. On sleepers, its bed is kept across that cut, and across the straight ones its halves will be cut on
     * (bedCut), where they'd run in a gap between sleepers: nothing but the rails to join there, and a length of check
     * rail left with no bed under it. build: the section with its bed kept along those (beds); step: each step's leftovers let go.
     */
    const halved = (body0: Man, build: (beds: BedKept[]) => Man, step: <T extends Man | Man[]>(f: () => T) => T, across = true) => {
      const mc = arena(w, () => lengthwiseCut(body0, rts) ?? middleCut(body0, sec, endKeeps(body0, true)), () => []);
      let beds = mc?.bedAt ?? [], tongueAt: JointAt[] = [];
      // (no rail-end tongue within MID_JOINT_GAP of the joint at a track's own end: across the bed's corner by one, the rail there
      // got a second tongue, 4 mm from the first and through it into the next part. The cuts after this one keep further off
      // (cutter.ts jointsNear); a middle cut past that is as it always was)
      const ends = endJoints(track, rts, secInner), midJoin = { ...join, noTongue: (q: [number, number], lean?: boolean) => join.noTongue(q, lean) || ends.some((e) => Math.hypot(e[0] - q[0], e[1] - q[1]) < MID_JOINT_GAP) };
      const split = (m: Man, look = false) => (mc ? step(() => { const sp = splitOnPath(scad, m, rts, mc.path, mc.axis, midJoin, undefined, look); tongueAt = sp.tongueAt; return look ? sp.parts : sp.parts.map((h) => flat(w, h)); }) : [m]);
      if (!b.sleepered) return { body: body0, halves: split(body0), beds, tongueAt, across: false };
      // (where the halves will be cut again is seen on ones cut from the section as it is, so its bed is built once more, not
      // twice; no need to look where each half's box goes on the bed as it lies: its side of the path, and its joints')
      const bb0 = body0.boundingBox(), lo = [bb0.min[0], bb0.min[1]], hi = [bb0.max[0], bb0.max[1]];
      const lies = (a: number, c: number) => (a <= o.printBedX && c <= o.printBedY) || (a <= o.printBedY && c <= o.printBedX);
      const small = !!mc && (() => { const v = mc.path.map((q) => q[mc.axis]), wide = hi[1 - mc.axis] - lo[1 - mc.axis]; return lies(Math.max(...v) + 8 - lo[mc.axis], wide) && lies(hi[mc.axis] + 8 - Math.min(...v), wide); })();
      if (across && !small) beds = [...beds, ...arena(w, () => split(body0, true).flatMap((h) => {
        if (fitsBed(h)) return [];
        const pl = cx.bedPlan(h, rts, tongueAt, endKeeps(h, true)), bb = h.boundingBox();
        const kept = linesIn(cx.inGaps(h, rts, [...pl.xs.map((x): CutLine => ({ p: [x, 0], d: [0, 1] })), ...pl.ys.map((y): CutLine => ({ p: [0, y], d: [1, 0] }))]), [bb.min[0], bb.min[1], bb.max[0], bb.max[1]]).map((q) => ({ ...q, reach: CUT_BED, room: CUT_BED + 2 }));
        if (!kept.length) return kept;
        // (not where it would join two tracks beside each other at a cut into a part too big for the bed: seen in plan, the
        // bed as it is and with it kept there, in each cell between the cuts)
        const bed = h.slice(PLATE_H - 0.6), more = w.CrossSection.union([bed, ...bandsAt(b, rts, kept)]), xs = [bb.min[0], ...pl.xs, bb.max[0]].sort((p, q) => p - q), ys = [bb.min[1], ...pl.ys, bb.max[1]].sort((p, q) => p - q);
        const over = (cs: CS) => xs.slice(1).reduce((t, x1, k) => t + ys.slice(1).reduce((t2, y1, j) => t2 + cs.intersect(w.CrossSection.square([x1 - xs[k], y1 - ys[j]]).translate([xs[k], ys[j]])).decompose().filter((c) => { const q = c.bounds(); return !lies(q.max[0] - q.min[0], q.max[1] - q.min[1]); }).length, 0), 0);
        return over(more) > over(bed) ? [] : kept;
      }), () => [])];
      const body = beds.length ? step(() => build(beds)) : body0, halves = split(body);
      return { body, halves, beds, tongueAt, across: beds.length > (mc?.bedAt.length ?? 0) };
    };
    // (each of its pieces a bought track piece, if it is one, ordinary ends both sides: a 16-stud straight LEGO's (53401),
    // BrickTracks' 1/2, 1/4 and 1/10 straights, LEGO's R40 curves and BrickTracks' R56 to R120 ones; none crossing another)
    const plainSec = bought && !mine.length && !cChecks.length && !secInner.size
      && !rts.some((rt) => [routePose(rt, 0), routePose(rt, routeLength(rt))].some((e) => b.bufs.some((bq) => Math.hypot(bq[0] - e[0], bq[1] - e[1]) < 1)));
    const each = plainSec ? rts.map((rt) => (isStd(rt) ? stdPiece(rt, legoOnly) : undefined)) : [];
    const allBought = plainSec && each.every((e) => !!e) && !piecesCross(rts);
    const one = allBought && rts.length === 1 ? each[0]! : undefined, sg0 = rts[0].segments[0];
    // (one piece, and its ballast bought too: a LEGO straight on LEGO plates (6 x 16 and two 2 x 16, two more 6 x 16 for
    // the buddy layer); a BrickTracks curve on a flat underside on BrickTracks' own ballast and buddy (theirs float on the
    // studs, they don't grip them))
    // (track only, a LEGO straight is shown as bought, as the curves are: its own sleepers and underside)
    const whole = !one ? undefined : one[0].part === '53401' && o.ballast !== 'none' ? legoStraight(o.ballast)
      : sg0.kind === 'arc' && o.ballast !== 'none' && o.bottomStyle === 'float' && one[0].shop === 'bricktracks' ? [...one, ...brickTracksBallast(one, o.ballast)] : undefined;
    // (else each piece bought, as LEGO and BrickTracks make them (their sleepers), and on ballast its ballast printed, the
    // section's in one, with a seat each piece drops into)
    const seated = allBought && !whole && o.ballast !== 'none', apart = allBought && !whole;
    // (keyed by what it's built from, as the tiles are)
    const sb = routesBox(rts, bandHalf + 8);
    // (a section many print beds big, a whole yard's throat: built in blocks as a big layout cut to fill the bed is,
    // not as one piece: one piece of it took the kernel minutes to cut, and ran it out of memory)
    if ((sb[2] - sb[0]) * (sb[3] - sb[1]) > 8 * o.printBedX * o.printBedY && tiled(b, name, rts, cChecks, mine, copt, true, fuse, gives.get(si))) return;
    const zs = cx.zones.filter((z) => z.box[2] >= sb[0] && z.box[0] <= sb[2] && z.box[3] >= sb[1] && z.box[1] <= sb[3]).map((z) => [z.rt.id, z.s0, z.s1, z.box]);
    // (the cut paths drawn by hand that reach it (expert): among what it's built from; none, the section and its key as ever)
    const hps = pathsIn(b, sb);
    // (cut at its tracks' joints: which piece of trackwork each of its routes is of, by where it lies on the design's own)
    const jg = b.jointGroups, groups = jg && rts.length > 1 ? rts.map((rt, k) => { const m = routePose(rt, routeLength(rt) / 2), q: [number, number] = [m[0], m[1]], di = jg.routes.findIndex((dr) => Math.abs(routeLat(dr, q)) < 0.05); return di >= 0 ? jg.group[di] : -1 - k; }) : undefined;
    // (the cuts worked out where tracks join (jointcuts.ts) inside it: where two of its pieces, of two tracks, meet end to
    // end, built as one. A joint with its other track in the next section is an ordinary track end already)
    // (a cut across several joints beside each other, a switch's tracks each joined to the next piece's: by any of them)
    const jcs = (b.jointCuts ?? []).filter((c) => [c.at, ...(c.more ?? [])].some((at) => at[0] >= sb[0] && at[0] <= sb[2] && at[1] >= sb[1] && at[1] <= sb[3]
      && new Set(ps.filter(([pi, a, b2]) => [a, b2].some((sv) => { const q = routePose(all[pi], sv); return Math.hypot(q[0] - at[0], q[1] - at[1]) < 1; })).map(([pi]) => pi)).size > 1));
    // (a bought base "A" beside it, its ends as bought: what of the section reaches into it taken away, so its ends
    // are shaped round the bought one's, as the next piece's end goes in a bought switch's)
    const baseAs = b.boughtSw.filter((bs) => bs.kind === BRICKTRACKS_SWITCH_BASE_A && (() => { const r = routesBox(bs.legs, 64); return r[0] <= sb[2] && r[2] >= sb[0] && r[1] <= sb[3] && r[3] >= sb[1]; })());
    const give = gives.get(si);
    // (the ballast alone: where the track's pieces over it join, and whether that track may be cut here)
    const ends = rts.flatMap((rt) => [routePose(rt, 0), routePose(rt, routeLength(rt))]);
    // (and where the ballast's join and the track runs on over them: its sleepers there, a sleeper and a half in, stand where the seat has an end connector)
    const runsOn = (P: Pose) => !b.trackKept!.joints().some((q) => Math.hypot(q.joint![0] - P[0], q.joint![1] - P[1]) < 1);
    const joins = !b.trackKept || apart ? [] : [...keptOver(b.trackKept.joints(), sb, ends),
      ...ps.flatMap(([i, a, b2]) => [a, b2].filter((s2) => s2 > 0 && s2 < routeLength(all[i])).map((s2) => routePose(all[i], s2)).filter(runsOn).map((P) => ({ ...bedAcross(all[i], P, track.c.sleeperLen), room: SEAT_END })))];
    const overCuts = !!b.trackKept && !apart && (hps.length > 0 || jcs.length > 0 || nearlyTooBig(o, sb));
    const sk = `sec:${JSON.stringify({ rts, cChecks, ...(baseAs.length > 0 && { ba: baseAs.map((bs) => bs.legs) }), m: mine.map((x) => [x.key, x.inner, x.bladeCuts.map(([i]) => i)]), copt, g: b.grooveCuts.length || b.grooveKeeps.length ? b.grooveEdits : 0, di: [...secInner],
      gp: gridPose, bp, bxy: [o.baseplateX, o.baseplateY], joint: o.joint, ...(apart && { seat: o.trackFitTol ?? 0.2, seated, bb: o.boughtBallast }), ...(o.ballast !== 'none' && (b.boughtSw.length || seated) && { sw: groundKey(b, routesBox(rts, bandHalf + 64), seated) }), bed: [o.printBedX, o.printBedY], zs, ...(b.boughtSw.length > 0 && { pt: partingsNear(b, sb) }), ...((b.labelOn || b.labels) && { lab: [o.labelText, o.labelSize, o.labelGauge, o.labelParts, base + si + 1, ...(b.labels ? [b.labels] : [])] }), ...(hps.length > 0 && { hps }), ...(jcs.length > 0 && { jcs, no: b.overlay.cutting?.no.moving }), ...(groups && { groups }), ...(fuse.size > 0 && { fuse: [...fuse] }), ...(give && { give }), ...(joins.length > 0 && { joins }), ...(overCuts && { tk: b.trackKept!.key }) })}`;
    // (only where it keeps its bed at its cuts: along the hand paths, and across its middle where it's cut there)
    const alongPaths = (cs: { pts: [number, number][] }[]) => cs.flatMap((hp) => hp.pts.slice(1).flatMap((q, k): BedKept[] => { const a = hp.pts[k], len = Math.hypot(q[0] - a[0], q[1] - a[1]); return len > 0.05 ? [{ p: a, d: [(q[0] - a[0]) / len, (q[1] - a[1]) / len], len }] : []; }));
    if (b.beds) {
      if (apart) return;
      if (hps.length || jcs.length) { b.beds.put.push(...alongPaths([...hps, ...jcs])); return; }
      if (bp || !nearlyTooBig(o, routesBox(rts, bandHalf))) return;
      b.beds.put.push(...arena(w, () => {
        const build = (bedAt?: BedKept[]) => networkBody(scad, rts, { crossings: [], grooves: [], splits: [], checkRails: cChecks }, copt, mine, undefined, { gridPose, innerEnds: secInner, ...(bedAt && { bedAt }), ...(groups && { groups }), ...(fuse.size && { fuse }) });
        const m = build();
        return fitsBed(m) ? [] : halved(m, build, (f) => f()).beds;
      }, () => []));
      return;
    }
    let part: { ms: (Baked & { id?: string; lego?: LegoPart[]; seats?: Pose[]; on?: number })[]; grips: [number, number][]; paths?: HandPathDone[]; joints?: { id: string; made: boolean }[] };
    const cost = rts.reduce((t, rt) => t + routeLength(rt), 0) + 400 * mine.length;
    try { part = b.job(sk, cost, () => { const beds = overCuts ? [...joins, ...keptOver(b.trackKept!.cuts(), sb, ends)] : joins; return arena(w, () => {
      const grips: [number, number][] = [];
      const cuts = b.grooveCuts.filter((m) => { const bb = m.boundingBox(); return rts.some((rt) => { const b2 = routesBox([rt], bandHalf + 8); return bb.max[0] >= b2[0] && bb.min[0] <= b2[2] && bb.max[1] >= b2[1] && bb.min[1] <= b2[3]; }); });
      const keeps = b.grooveKeeps.filter((m) => { const bb = m.boundingBox(); return rts.some((rt) => { const b2 = routesBox([rt], bandHalf + 8); return bb.max[0] >= b2[0] && bb.min[0] <= b2[2] && bb.max[1] >= b2[1] && bb.min[1] <= b2[3]; }); });
      // (the studs stood on its parts once it's cut: standStuds)
      const after: [number, number][] = [];
      const buildBody0 = (bedAt?: { p: [number, number]; d: [number, number]; len?: number; reach?: number }[]) => { grips.length = 0; after.length = 0; return networkBody(scad, rts, { crossings: [], grooves: [], splits: [], checkRails: cChecks }, copt, mine, grips, { cuts, keeps, gridPose, innerEnds: secInner, after, ...(bedAt && { bedAt }), ...(groups && { groups }), ...(fuse.size && { fuse }) }); };
      const buildBody = (bedAt?: { p: [number, number]; d: [number, number]; len?: number; reach?: number }[]) => { const m0 = seatRoom(b, buildBody0(bedAt ?? cutBeds(beds)), rts, beds, after), m = give ? cornersOff(b, m0, give) : m0; return b.free?.length ? withFree(b, m) : m; };
      // (bought pieces: each as bought, track only (LEGO's sleepers, as both make theirs); on ballast, the section's ballast
      // printed alone, seated for them all, cut for the bed if it has to be)
      if (apart) {
        const none = { crossings: [], grooves: [], splits: [], checkRails: [] }, tol = o.trackFitTol ?? 0.2;
        // (its underside its own, lined up with the piece, each sleeper hollow as a plate: not the baseplate's grid's
        // tubes, which a bought curve hasn't; studs under it go up into a sleeper square to them (Piece.seats))
        const asBought = { ...copt, sleepers: 'sleepers' as const, sleeperGapStuds: 2, sleeperWidthStuds: 2, ballast: 'none' as const, ballastOnly: undefined, undersideGrid: 'track' as const };
        const trs = rts.map((rt) => networkBody(scad, [rt], none, asBought, [], grips, { gridPose }));
        // (track only: where studs under it go up into it (raised track's beams'): its sleepers, and its ends)
        const seatsOf = (rt: Route) => [0, ...ownSleeperSpots(rt, false, false, 2, 2), routeLength(rt)].map((v) => routePose(rt, v));
        const ms: (Baked & { id?: string; lego?: LegoPart[]; seats?: Pose[]; on?: number })[] = trs.map((m, k) => ({ ...bake(b, m), lego: each[k]!, ...(!seated && { seats: seatsOf(rts[k]) }) }));
        // (each piece's ballast a part of its own, whole, as the piece is: clear of every piece's seat, and where two
        // pieces' ballast would overlap (beside a switch), the first's; clear of a bought switch's ballast too)
        if (seated && o.boughtBallast === 'together') {
          // (or the section's in one, cut for the bed and at the tables' seams)
          const seat = scad.union(trs.map((m) => trackSeat(scad, m, tol)));
          // (clear of a bought switch's ballast beside it, a part of its own, but under its own track's sleepers)
          const bal = yielded(b, crossingPiece(scad, rts, { ...copt, sleepers: 'sleepers', sleeperGapStuds: 2, sleeperWidthStuds: 2, ballastOnly: tol, supports: false }, none, grips, { gridPose, innerEnds: secInner, seat }), switchKeepOut(b, routesBox(rts, bandHalf + 64)));
          const bals = byTables(b, bal).flatMap((m) => (fitsBed(m) ? [m] : cx.whole(m, cx.bedCut(flat(w, m), rts))));
          const kept = bals.filter((m) => m.numTri() > 0), id = (k: number) => (kept.length > 1 ? `${base + si + 1}-${k + 1}` : `${base + si + 1}`);
          kept.forEach((m, k) => ms.push({ ...bake(b, labelled(b, m, rts, kept.length > 1 || rts.length > 1 ? undefined : sizeOf(rts), id(k))), ...(b.labelOn && { id: id(k) }) }));
        } else if (seated) {
          const seat = scad.union(trs.map((m) => trackSeat(scad, m, tol)));
          // (in plan, cut straight down: cut by the other's solid, what was left of this one under the other's hollow
          // underside hooked the two together. Under its own sleepers it's this piece's whatever else reaches there
          // (trackBeds); else an earlier piece's, or a bought switch's)
          // (other track's: not the routes its own pieces are lengths of, whose band the same width over, sampled its
          // own way, left slivers along the piece's sleepers' ends)
          // (and where two tracks' sleepers' ground is the same ground, close beside each other on from a switch: the
          // route's that comes first)
          const routeOf = (p: Route) => b.trackRoutes.findIndex((rt) => { const q = routePose(p, routeLength(p) / 2), at = routePose(rt, routeSOf(rt, [q[0], q[1]])); return Math.hypot(at[0] - q[0], at[1] - q[1]) < 0.5; });
          const sbox = routesBox(rts, bandHalf + 64), keep = switchKeepOut(b, sbox);
          const bedOf = (rt: Route) => { const hwBed = sleeperLenOf(rt, track.c.sleeperLen) / 2 + tol, L = routeLength(rt), n2 = Math.max(2, Math.ceil(L / 4)), side = (off: number) => Array.from({ length: n2 + 1 }, (_, k) => railPoint(rt, (L * k) / n2, off)); return scad.polygon([...side(-hwBed), ...side(hwBed).reverse()]); };
          const done: CS[] = [], doneBeds: CS[] = [];
          rts.forEach((rt, k) => {
            const own = crossingPiece(scad, [rt], { ...copt, sleepers: 'sleepers', sleeperGapStuds: 2, sleeperWidthStuds: 2, ballastOnly: tol, supports: false }, none, grips, { gridPose, seat });
            const ri = routeOf(rt), first = trackBeds(b, sbox, (r2) => b.trackRoutes.indexOf(r2) >= ri), later = trackBeds(b, sbox, (r2) => b.trackRoutes.indexOf(r2) <= ri);
            const bed = bedOf(rt), others = w.CrossSection.union([...done, ...(keep ? [keep] : []), ...(later ? [later] : [])]).subtract(bed);
            const m = yielded(b, own, w.CrossSection.union([others, ...doneBeds, ...(first ? [first] : [])]));
            done.push(own.project()); doneBeds.push(bed);
            const id = rts.length > 1 ? `${base + si + 1}-${k + 1}` : `${base + si + 1}`;
            // (one part: what's cut off it where it meets the next piece's, slivers, left out)
            const comps = m.decompose().sort((x, y) => y.volume() - x.volume()), big = comps[0]?.volume() ?? 0;
            const part = scad.union(comps.filter((x) => x.volume() > 0.05 * big));
            // (longer than the bed, an R104 curve's on a 150 mm one, say: cut for it as any part is, the bought piece whole over the cut)
            const cut = big <= 0 ? [] : fitsBed(part) ? [part] : cx.rehome(cx.whole(part, cx.bedCut(flat(w, part), [rt], [], [], [], true)), false, part).filter((x) => x.numTri() > 0);
            cut.forEach((x, j) => { const idx = cut.length > 1 ? `${id}-${j + 1}` : id; ms.push({ ...bake(b, labelled(b, x, [rt], cut.length > 1 ? undefined : sizeOf([rt]), idx)), ...(b.labelOn && { id: idx }), ...(cut.length > 1 && { on: k }) }); });
          });
        }
        return { ms, grips };
      }
      // (each step's leftovers let go as it's done, only what the next needs kept: a crossover on ballast, 128 studs
      // long, kept some thirty copies of itself to the job's end, 4 GB of them, all the kernel has)
      const step = <T extends Man | Man[]>(f: () => T): T => arena(w, f, (r) => (Array.isArray(r) ? r : [r]));
      // (on sleepers, the bed kept across each hand path's runs, as across the app's own cuts)
      const lined = [...hps, ...jcs];
      // (stage 4: what's laid by hand that lies over this section joins it before it's cut, so a cut across it cuts it as
      // the track's own rails are cut; and its parts are baked as they are)
      const freeIn = !!b.free?.length;
      let body = step(() => buildBody(lined.length && b.sleepered ? alongPaths(lined) : undefined));
      // (on ballast, its ballast clear of a bought switch's beside it, which is a part of its own: up to the sleepers' top)
      if (o.ballast !== 'none' && b.boughtSw.length) {
        const whole0 = body;
        body = step(() => yielded(b, whole0, switchKeepOut(b, routesBox(rts, bandHalf + 64)), PLATE_H + 0.01));
      }
      if (body.numTri() === 0) return { ms: [], grips };
      // (and where it crosses a baseplate edge, cut there with peg and clip: a plain piece of one track already ends at
      // the edges it crosses, planSections)
      let parts2 = [body];
      // (where this section's cuts so far put rail-end tongue joints: no later cut puts one near (cutter.ts jointsNear))
      const taken: JointAt[] = endJoints(track, rts, secInner);
      // (cut along the hand paths first: every part they leave is then as any other, cut again only if it's too big for the bed)
      let pathsDone: HandPathDone[] | undefined, jointsDone: { id: string; made: boolean }[] | undefined;
      if (jcs.length) {
        // (along the cuts at its tracks' joints first, then each part along the hand paths; a part still too big for
        // the bed cut across its middle first (midCut), as a section too big is, then as any part is (bedCut))
        const whole0 = body, bottom = body.boundingBox().min[2] + 0.02;
        const cutUp = step(() => {
          const got = cutOnKerfs(scad, whole0, rts, jcs, join, taken, (m) => flat(w, m));
          jointsDone = got.done;
          if (!hps.length) return got.parts;
          const made = new Map<string, HandPathDone>();
          const out = got.parts.flatMap((p) => { const g2 = cutOnPaths(scad, p, rts, hps, join, taken, (m) => flat(w, m)); for (const pd of g2.done) if (!made.get(pd.id)?.made) made.set(pd.id, pd); return g2.parts; });
          pathsDone = [...made.values()];
          return out;
        });
        const fit = (m: Man): Man[] => {
          if (fitsBed(m)) return [m];
          const hs = step(() => midCut(m, rts, taken) ?? []);
          return (hs.length > 1 ? hs : [m]).flatMap((h) => (fitsBed(h) ? [h] : step(() => bedCutHere(h, taken, after))));
        };
        if (cutUp.length > 1) parts2 = step(() => cx.whole(whole0, cutUp.flatMap((m) => fit(m))).map((m) => (b.alongTrack ? m : edgeGrip(scad, track, m, gridPose, bottom, copt.grip, rts))));
      } else if (hps.length) {
        const whole0 = body, bottom = body.boundingBox().min[2] + 0.02;
        const cutUp = step(() => { const got = cutOnPaths(scad, whole0, rts, hps, join, taken, (m) => flat(w, m)); pathsDone = got.done; return got.parts; });
        if (cutUp.length > 1) parts2 = step(() => cx.whole(whole0, cutUp.flatMap((m) => step(() => bedCutHere(m, taken, after)))).map((m) => (b.alongTrack ? m : edgeGrip(scad, track, m, gridPose, bottom, copt.grip, rts))));
      }
      const byHand = parts2.length > 1;
      if (byHand) { /* (cut already) */ } else if (bp && (mine.length || rts.length > 1)) {
        const bb = body.boundingBox(), ox = (o.baseplateX ?? 0) * 8, oy = (o.baseplateY ?? 0) * 8, lines: CutLine[] = [];
        // (not within two studs of its edge: an edge on a baseplate's cut off the track ends' tongues as parts of their own)
        // (joined as Parts join with says)
        for (let x = ox + Math.ceil((bb.min[0] + 16 - ox) / bp) * bp; x < bb.max[0] - 16; x += bp) lines.push({ p: [x, 0], d: [0, 1], joint: join.joint });
        for (let y = oy + Math.ceil((bb.min[1] + 16 - oy) / bp) * bp; y < bb.max[1] - 16; y += bp) lines.push({ p: [0, y], d: [1, 0], joint: join.joint });
        if (lines.length) { const bottom = body.boundingBox().min[2] + 0.02; parts2 = step(() => cx.whole(body, step(() => cutPiece(scad, track, body, rts, lines, join.joint, join.flatRails, noTongue, undefined, fitsBed, taken))).map((m) => (b.alongTrack ? m : edgeGrip(scad, track, m, gridPose, bottom, copt.grip, rts)))); }
      }
      // (a section still too big for the bed: points, frogs and crossings stay whole, so there was no ordinary track end
      // to cut at. A crossover is cut across its middle first, each side its own switch (middleCut); then any part
      // still too big as the parts filling the bed are (bedCut))
      if (byHand) { /* (cut already) */ } else if (!bp && !fitsBed(body)) {
        // (wider than a crossover, a throat fanning out to three tracks or more: cut in two down its middle, along the
        // tracks, as plate-style monster switches are; a crossover across its middle)
        // (each half a solid of its own (kernel.ts flat): cut again with its record of what it was cut from, a half of a
        // big piece took many minutes)
        const cutUp = (got: ReturnType<typeof halved>) => {
          // (the joints at its tracks' own ends counted in, as in every other cut: left out here, a cut 8 mm from an end had a
          // joint of its own there, and the two met in a slice of rail 0.05 mm long in the next part)
          const tk = [...taken, ...got.tongueAt], bottom = got.body.boundingBox().min[2] + 0.02;
          return step(() => cx.whole(got.body, got.halves.flatMap((m) => step(() => bedCutHere(m, tk, after)))).map((m) => (b.alongTrack ? m : edgeGrip(scad, track, m, gridPose, bottom, copt.grip, rts))));
        };
        const got = halved(body, buildBody, step), over = (ms: Man[]) => ms.filter((m) => !fitsBed(m)).length;
        parts2 = cutUp(got);
        // (bed kept across a cut can join two tracks beside each other there into a part too big for the bed: then without)
        if (got.across && over(parts2)) {
          const had = { grips: [...grips], after: [...after] }, without = cutUp(halved(body, buildBody, step, false));
          if (over(without) < over(parts2)) parts2 = without;
          else { grips.splice(0, grips.length, ...had.grips); after.splice(0, after.length, ...had.after); }
        }
        // (cut across its tracks (middleCut), a part of it doesn't fit: cut the other way, if fewer don't then)
        if (way.turned && over(parts2)) {
          const had = { grips: [...grips], after: [...after] };
          way.asStarts = true;
          const along = cutUp(halved(body, buildBody, step));
          way.asStarts = false;
          if (over(along) < over(parts2)) parts2 = along;
          else { grips.splice(0, grips.length, ...had.grips); after.splice(0, after.length, ...had.after); }
        }
      } else if (parts2.some((m) => !fitsBed(m))) {
        // (cut at the baseplate edges, and a part still too big for the bed: cut as the parts filling the bed are)
        const bottom = body.boundingBox().min[2] + 0.02;
        parts2 = parts2.flatMap((m) => (fitsBed(m) ? [m] : step(() => cx.whole(m, step(() => bedCutHere(flat(w, m), taken, after))).map((m2) => (b.alongTrack ? m2 : edgeGrip(scad, track, m2, gridPose, bottom, copt.grip, rts))))));
      }
      // (the track on from each far end of a bought switch a part of its own: partedAtSwitches)
      // (pieces of it that don't touch, each a part of its own: a file held two or three loose ones (past a three-way's frogs, the middle track and each branch's end))
      // (a bit a cut left loose: back on the part across the cut, cutContext rehome)
      // (then looked for again in the parts found to be one but for small bits, as addTrack does: a bit with a stepped cut's gap
      // round it goes with the part across that gap)
      parts2 = parts2.length > 1 ? step(() => cx.rehome(cx.rehome(parts2, true), false, body)) : parts2;
      const kept = parts2.filter((m) => m.numTri() > 0).flatMap((m) => partedAtSwitches(b, m)).flatMap((m) => cx.bodies(m, 600)), id = (k: number) => (kept.length > 1 ? `${base + si + 1}-${k + 1}` : `${base + si + 1}`);
      const ff = freeIn ? freeFoot(b) : undefined, standAt = ff ? after.filter((q) => ff.intersect(w.CrossSection.circle(0.05, 8).translate(q)).area() === 0) : after;
      // (what of it is within 3 studs of its far ends: the rest is under the base, where nothing printed is kept, dropInBaseA)
      const nearEnds = (bs: BoughtSwitch) => scad.union(bs.legs.map((lg) => { const P = routePose(lg, routeLength(lg)); return place(T(scad.cube([96, 48, 80]), [-48, -24, -20]), P); }));
      // (and its rails' past each far end, over the plate: the rails' tongues a joint in a section has, into the next
      // piece's, not into a bought one's; cut a tenth of a mm short of the end, not flush on it)
      const railsPast = (bs: BoughtSwitch) => bs.legs.flatMap((lg) => { const P = routePose(lg, routeLength(lg)); return [-20, 20].map((x) => place(T(scad.cube([8, 30, 40]), [x - 4, -29.9, PLATE_H - 0.05]), P)); });
      const views = baseAs.length ? scad.union([clearOf(b, scad.union(baseAs.map((bs) => scad.intersection(boughtView(b, bs, copt, gridPose).solid, nearEnds(bs))))), ...baseAs.flatMap(railsPast)]) : undefined;
      const shaped = (m: Man) => (views ? unchipped(w, scad.difference(m, [views])) : m);
      // (no stud stood on it where the bought end is, nor where one would be cut: whole studs only, studs.ts)
      const clearCs = views?.project(), standClear = clearCs ? standAt.filter((q) => clearCs.intersect(w.CrossSection.circle(track.c.postD / 2 + 0.2, 16).translate(q)).area() === 0) : standAt;
      return { ms: kept.map((m, k) => arena(w, () => ({ ...bake(b, labelled(b, standStuds(b, shaped(m), standClear), rts, kept.length > 1 ? undefined : sizeOf(rts), id(k)), freeIn), ...(b.labelOn && { id: id(k) }) }), () => [])), grips, ...(pathsDone && { paths: pathsDone }), ...(jointsDone && { joints: jointsDone }) };
    }, () => []); }, { ms: [], grips: [] }); } catch (err) {
      if (kernelBroke(err)) throw err;
      b.bedWarnings.add(`section ${si + 1} of ${name} failed to build: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    b.overlay.grips.push(...part.grips);
    for (const pd of part.paths ?? []) if (!b.pathsDone?.get(pd.id)?.made) (b.pathsDone ??= new Map()).set(pd.id, pd);
    for (const jd of part.joints ?? []) if (!b.jointsDone?.get(jd.id)) (b.jointsDone ??= new Map()).set(jd.id, jd.made);
    // (a piece of a track cut by hand only, too long for the bed: cut again to fit, as any part is, and said)
    if (hc && part.ms.length > 1 && ps.length === 1 && hc.hand[ps[0][0]]?.only) { const q = routePose(rts[0], routeLength(rts[0]) / 2); b.bedWarnings.add(`a part of a track cut by hand only doesn't fit the ${o.printBedX} x ${o.printBedY} print bed at ${(q[0] / 8).toFixed(0)}, ${(q[1] / 8).toFixed(0)} (studs): it's cut again to fit (add a cut there)`); }
    for (const b2 of part.ms) {
      // (bought pieces' ballast: printed, named for the track it's under)
      const lego = apart ? b2.lego : whole;
      // (a bought piece's ballast cut for the bed: lifted and tilted as the piece is. Each part tilted about its own middle, a sloped
      // R104 curve's stood 0.02 mm up into it over most of its seat, 1382 mm3 in all under a helix)
      const lift = liftOf(rts, (b2.on === undefined ? b2 : part.ms[b2.on]).positions);
      if (!lego) said(b, b2);
      b.pieces.push({ name: lego ? `track-bought-${lego[0].part.replace(/\s+/g, '')}-${++b.num.part}` : seated ? `${name}${b2.id ?? ++b.num.part}-ballast` : b2.id ? `${name}${b2.id}` : `${name}${++b.num.part}`, color: lego ? boughtColor(lego) : TRACK_COLOR, positions: b2.positions.slice(), stl: b2.stl.slice(), ...(b2.supports && !lego && { supports: b2.supports.slice() }), ...(lego && { lego }), ...(lift && { lift }), ...(onGround(rts, b.trackRoutes) && { ground: true as const }), ...(apart && b2.seats && { seats: b2.seats }), ...(b2.turn && !lego && { bedTurn: b2.turn }) });
      labelsSeen(b, b2.labels, b.pieces[b.pieces.length - 1].name);
      const bought = !!lego;
      if (!bought) b.volume += b2.volume;
      if (!b2.fits && !bought) b.bedWarnings.add(`some sections don't fit the ${o.printBedX} x ${o.printBedY} print bed: there's nowhere left to cut them`);
    }
  });
}

// A big piece in tiles (src/app/tiles.ts): each cell of the cuts built
// from the track near it only, cut to the cell with its joints. false: it
// needs no cutting (build it whole).
/** fuse: the pieces of all that run on into the next piece of their track, and that piece, fused there (CrossingExtras.fuse), as a section's; gives: the corners it gives up to the parts beside it (cornersGiven), as a section does. */
function tiled(b: PieceBuild, name: string, all0: Route[], checks: CheckRail[], splits: SplitParts[], copt: typeof CROSSING_DEFAULTS, big = false, fuse?: Map<number, number>, gives: [number, number][][] = []) {
  const { w, scad, o, track, cut: cx } = b, { join } = cx;
  // (a piece with an end connector of its own partway along its track has its sleepers from its connectors, not as the whole
  // track has them (crossing.ts ownSleeperSpots): said here, before it's cropped. A block with that end of it cropped away
  // took the whole track's, one with it the piece's, a stretch cropped both sides of it its own: the blocks either side
  // of an edge had other sleepers at it, each its pegs by its own, and one's peg stood in the other's bed (30 mm3))
  const own = new Set([...joinedEnds(all0), ...b.dropInner(all0)]);
  const all = all0.map((rt, i) => {
    const f = rt.sleeperFrame, L = routeLength(rt), in0 = own.has(`${i}:start`), in1 = own.has(`${i}:end`);
    return !f || ((in0 || f.s0 < 0.01) && (in1 || f.s0 + L > f.L - 0.01)) ? rt : { ...rt, sleeperFrame: { s0: 0, L, in0, in1, ...(!in0 && !in1 && rt.segments.every((sg) => sg.kind === 'arc') && { even: true }) } };
  });
  let bx = routesBox(all, Math.max(...all.map((rt) => sleeperLenOf(rt, track.c.sleeperLen))) / 2 + 24);
  for (const sp of splits) for (const m of sp.adds) { const bb = m.boundingBox(); bx = [Math.min(bx[0], bb.min[0]), Math.min(bx[1], bb.min[1]), Math.max(bx[2], bb.max[0]), Math.max(bx[3], bb.max[1])]; }
  const plan = planCuts(bx, o.printBedX, o.printBedY, cx.bp, (o.baseplateX ?? 0) * 8, (o.baseplateY ?? 0) * 8, cx.pointsAvoid, all, cx.bandHalf, cx.jointRoom, track.c.railOffset, cx.crossings);
  if (!plan.xs.length && !plan.ys.length) return false;
  // (only when it's big: in one build a piece is quicker, but a whole yard
  // runs the kernel out of memory)
  // (a section many beds big is tiled whatever its length: bought track cut into its pieces left a throat's section short
  // of it, built whole, and the kernel ran out of memory)
  if (!big && all.reduce((t, rt) => t + routeLength(rt), 0) < TILE_OVER) return false;
  if (b.beds) { if (b.sleepered && !b.beds.joints) b.beds.put.push(...linesIn([...plan.xs.map((x): CutLine => ({ p: [x, 0], d: [0, 1] })), ...plan.ys.map((y): CutLine => ({ p: [0, y], d: [1, 0] }))], bx)); return true; }
  const cs = tileBlocks(plan, bx, BLOCK).filter((R) => R[2] > bx[0] && R[0] < bx[2] && R[3] > bx[1] && R[1] < bx[3]);
  const gridPose = b.gridPose;
  const splitBoxes = splits.map((sp) => [...sp.adds, ...sp.cuts, sp.stock].map((m) => m.boundingBox()));
  b.prog.steps += cs.length;
  // (its blocks' numbers: on from the sections and blocks before it)
  const base = b.num.sec;
  b.num.sec += cs.length;
  let out: (Baked & { id?: string; block: number; bits?: boolean })[] = [];
  cs.forEach((R, ci) => {
    b.prog.step(`Building ${name}: part ${ci + 1} of ${cs.length}`);
    const cr = cropRoutes(all, R, MARGIN, checks);
    if (!cr.routes.length) return;
    // its cuts: those on and in the block, couplers along the block only
    // (so the blocks either side of an edge agree)
    const lines: CutLine[] = [
      ...plan.xs.filter((x) => x >= R[0] && x <= R[2]).map((x): CutLine => ({ p: [x, 0], d: [0, 1], span: [R[1], R[3]], ...(o.joint !== 'butt' && plan.edges?.has(x) ? { joint: 'axle' as const } : o.joint !== 'butt' && plan.combs?.has(x) ? { comb: true } : {}) })),
      ...plan.ys.filter((y) => y >= R[1] && y <= R[3]).map((y): CutLine => ({ p: [0, y], d: [1, 0], span: [R[0], R[2]], ...(o.joint !== 'butt' && plan.edges?.has(y) ? { joint: 'axle' as const } : o.joint !== 'butt' && plan.combs?.has(y) ? { comb: true } : {}) })),
    ];
    // the points near it, on the cropped routes
    const near = splits.flatMap((sp, k) => (splitBoxes[k].some((bb) => nearCell(bb, R, MARGIN)) ? [{ sp, k }] : []));
    const tileSplits = near.map(({ sp }): SplitParts => {
      const inner = sp.inner.map((e) => {
        const [j, end] = e.split(':'), kj = cr.map[Number(j)];
        const whole = kj >= 0 && (end === 'start' ? cr.ranges[kj][0] === 0 : cr.ranges[kj][1] === routeLength(all[Number(j)]));
        return whole ? `${kj}:${end}` : '-';
      });
      return { ...sp, inner, bladeCuts: sp.bladeCuts.filter(([i]) => cr.map[i] >= 0).map(([i, m]) => [cr.map[i], m] as [number, Man]) };
    });
    // (a piece fused to the next piece of its track, where the tile has that end of it and the next one's start whole)
    const tileFuse = new Map([...(fuse ?? [])].flatMap(([k, j]): [number, number][] => { const kj = cr.map[k], jj = cr.map[j]; return kj >= 0 && jj >= 0 && cr.ranges[kj][1] === routeLength(all[k]) && cr.ranges[jj][0] === 0 ? [[kj, jj]] : []; }));
    const tileCuts = b.grooveCuts.filter((m) => nearCell(m.boundingBox(), R, MARGIN)), tileKeeps = b.grooveKeeps.filter((m) => nearCell(m.boundingBox(), R, MARGIN)), tileInner = b.dropInner(cr.routes, cr.inner);
    // (on ballast, its ballast clear of a bought switch's beside it, as a section's)
    const kbox = [R[0] - MARGIN, R[1] - MARGIN, R[2] + MARGIN, R[3] + MARGIN], nearSw = o.ballast !== 'none' && b.boughtSw.length > 0;
    const give = gives.filter((pl) => pl.some((q) => q[0] > kbox[0] && q[0] < kbox[2] && q[1] > kbox[1] && q[1] < kbox[3]));
    // (keyed by what it's built from, not the whole design: an edit rebuilds only the tiles near it (the points near
    // it by what each is made from, network.ts SplitParts key; where no rail-end tongue goes, near it))
    const zs = cx.zones.filter((z) => z.box[2] >= R[0] - MARGIN && z.box[0] <= R[2] + MARGIN && z.box[3] >= R[1] - MARGIN && z.box[1] <= R[3] + MARGIN).map((z) => [z.rt.id, z.s0, z.s1, z.box]);
    const tk = `tile:${JSON.stringify({ r: cr.routes, c: cr.checks, i: [...tileInner], ...(tileFuse.size > 0 && { fu: [...tileFuse] }), R, lines, near: tileSplits.map((sp) => [sp.key, sp.inner, sp.bladeCuts.map(([i]) => i)]),
      copt, joint: o.joint, tongueRails: o.tongueRails, g: b.grooveCuts.length || b.grooveKeeps.length ? b.grooveEdits : 0, gp: gridPose, bed: [o.printBedX, o.printBedY], zs, ...(b.boughtSw.length > 0 && { pt: partingsNear(b, kbox) }), ...(nearSw && { sw: groundKey(b, kbox) }), ...(give.length > 0 && { give }), ...(b.trackKept && { tk: b.trackKept.key }), ...((b.labelOn || b.labels) && { lab: [o.labelText, o.labelSize, o.labelGauge, o.labelParts, base + ci + 1, ...(b.labels ? [b.labels] : [])] }) })}`;
    let part: { ms: (Baked & { id?: string; bits?: boolean })[]; grips: [number, number][] };
    // (how long it takes, about: its track, and points most of all)
    const cost = cr.routes.reduce((t, rt) => t + routeLength(rt), 0) + 400 * near.length;
    try { part = b.job(tk, cost, () => { const beds = b.trackKept ? keptOver(b.trackKept.cuts(), kbox, []) : []; return arena(w, () => {
      const grips: [number, number][] = [], after: [number, number][] = [];
      // (each step's leftovers let go as it's done, as a section's)
      const step = <T extends Man | Man[]>(f: () => T): T => arena(w, f, (r) => (Array.isArray(r) ? r : [r]));
      const body0 = step(() => seatRoom(b, networkBody(scad, cr.routes, { crossings: [], grooves: [], splits: [], checkRails: cr.checks }, copt, tileSplits, grips, { cuts: tileCuts, keeps: tileKeeps, innerEnds: tileInner, gridPose, after, ...(b.sleepered ? { bedAt: lines } : beds.length > 0 && { bedAt: cutBeds(beds) }), ...(tileFuse.size > 0 && { fuse: tileFuse }) }), cr.routes, beds, after));
      const body = nearSw ? step(() => yielded(b, body0, switchKeepOut(b, kbox), PLATE_H + 0.01)) : body0;
      const holes: [number, number, number][] = [], taken: JointAt[] = endJoints(track, cr.routes, tileInner);
      const got = step(() => cutPiece(scad, track, body, cr.routes, lines, join.joint, join.flatRails, cx.noTongue, holes, cx.fitsBed, taken).filter((m) => {
        const bb = m.boundingBox(), cx2 = (bb.min[0] + bb.max[0]) / 2, cy = (bb.min[1] + bb.max[1]) / 2;
        return cx2 > R[0] && cx2 < R[2] && cy > R[1] && cy < R[3];
      }));
      // (baked: the block's solids are all let go, a whole yard's would fill the kernel's memory)
      const bottom = body.boundingBox().min[2] + 0.02;
      // (and a part still too big, or in pieces that don't touch, fitted as addTrack's are: the straight cuts can't
      // always get round a curvy track without running along it)
      // (and the track on from each far end of a bought switch a part of its own: partedAtSwitches)
      // (the corners it gives up: off the parts that have them once they're cut, so the cuts are where they'd be without)
      const given = (m: Man) => { const bb = m.boundingBox(), its = give.filter((pl) => pl.some((q) => q[0] > bb.min[0] && q[0] < bb.max[0] && q[1] > bb.min[1] && q[1] < bb.max[1])); return its.length ? step(() => cornersOff(b, m, its)) : m; };
      // (a bit put back across a stepped cut's gap: of the block's own cells, with their joints cut, not of what it was built with
      // round them, the next block's rails in it)
      const cells = got.filter((m) => m.numTri() > 0), fit = cx.fitter(cr.routes, holes, taken), parts = step(() => cx.rehome(cx.rehome(cx.whole(body, cells.flatMap((m) => step(() => fit(m))))), false, scad.union(cells))).flatMap((m) => partedAtSwitches(b, m)).flatMap((m) => cx.bodies(m, 600)).map(given);
      return { ms: parts.map((m, k) => arena(w, () => ({ ...bake(b, labelled(b, standStuds(b, b.alongTrack ? m : edgeGrip(scad, track, m, gridPose, bottom, copt.grip, cr.routes), after), cr.routes, undefined, `${base + ci + 1}-${k + 1}`)), ...(bodyCount(m) > 1 && { bits: true }), ...(b.labelOn && { id: `${base + ci + 1}-${k + 1}` }) }), () => [])),
        grips: grips.filter((q) => q[0] > R[0] && q[0] <= R[2] && q[1] > R[1] && q[1] <= R[3]) };
    }, () => []); }, { ms: [], grips: [] }); } catch (err) {
      if (kernelBroke(err)) throw err; // (the kernel's broken now: no use carrying on)
      b.bedWarnings.add(`part ${ci + 1} of ${name} (x ${Math.max(R[0], bx[0]).toFixed(0)} to ${Math.min(R[2], bx[2]).toFixed(0)}, y ${Math.max(R[1], bx[1]).toFixed(0)} to ${Math.min(R[3], bx[3]).toFixed(0)}) failed to build: ${err instanceof Error ? err.message : `kernel error ${String(err)}`}`);
      return;
    }
    b.overlay.grips.push(...part.grips);
    out.push(...part.ms.map((m) => ({ ...m, block: ci })));
  });
  out = bitsAcross(b, out);
  for (const b2 of out) { said(b, b2); b.pieces.push({ name: b2.id && (out.length > 1 || base > 0) ? `${name}${b2.id}` : out.length > 1 || b.num.part > 0 ? `${name}${++b.num.part}` : name, color: TRACK_COLOR, positions: b2.positions.slice(), stl: b2.stl.slice(), ...(b2.supports && { supports: b2.supports.slice() }), ...(b2.turn && { bedTurn: b2.turn }) }); b.volume += b2.volume; labelsSeen(b, b2.labels, b.pieces[b.pieces.length - 1].name); }
  for (const b2 of out) if (!b2.fits) bedIssue(b, b2.box, b2.tight);
  if (out.some((b2) => !b2.fits)) b.bedWarnings.add(plan.why === 'bed'
    ? `some parts don't fit the ${o.printBedX} x ${o.printBedY} print bed without cutting along the track (it isn't)`
    : `a baseplate's worth of track doesn't fit the ${o.printBedX} x ${o.printBedY} print bed without cutting along the track (it isn't)`);
  return true;
}

/**
 * The rail-end tongue joints at a piece's own track ends (not the ones in inner, and where it runs on into another of
 * its tracks), as those of cuts already made (cutter.ts jointsNear): a cut to fit the bed that crosses a rail within a
 * joint's length of its end cuts it plain. With a joint there too, its tongue reached past the end into the next part's
 * rail (18 to 22 mm3, on a 150 mm bed).
 */
function endJoints(track: Track, rts: Route[], inner: Iterable<string>): JointAt[] {
  const on = new Set([...joinedEnds(rts), ...inner]);
  return rts.flatMap((rt, i) => (['start', 'end'] as const).filter((e) => !on.has(`${i}:${e}`)).flatMap((e) => {
    const o = railOffsetOf(rt, track.c.railOffset), s = e === 'start' ? 0 : routeLength(rt);
    return [-o, o].map((d): JointAt => { const q = railPoint(rt, s, d); return [q[0], q[1]]; });
  }));
}
/** The switches built on their own (planPieces): each one's base (cut to fit, or in layers), and its moving parts. */
/** The cut paths drawn by hand (expert) that reach a box (mm). */
const pathsIn = (b: PieceBuild, box: number[]): HandPath[] => (b.cutPaths ?? []).filter((hp) => hp.pts.some((q, k) => k > 0 && Math.max(q[0], hp.pts[k - 1][0]) >= box[0] && Math.min(q[0], hp.pts[k - 1][0]) <= box[2] && Math.max(q[1], hp.pts[k - 1][1]) >= box[1] && Math.min(q[1], hp.pts[k - 1][1]) <= box[3]));
/**
 * A switch's base cut along the hand paths that reach it (expert), in place of the app's own cuts: each part a
 * piece of its own (cut again only if it's still too big for the bed). False: none cuts it (it's built as ever).
 */
function switchByHand(b: PieceBuild, tag: string, whole: Man, rts: Route[], key: string): boolean {
  const { w, scad, o, track, cut: cx } = b, hps = pathsIn(b, routesBox(rts, cx.bandHalf + 8));
  if (!hps.length) return false;
  const got = cached(`swhand:${JSON.stringify({ key, hps, joint: o.joint, bed: [o.printBedX, o.printBedY], sc: o.studsAtCuts })}`, () => {
    const taken: JointAt[] = [], g = cutOnPaths(scad, whole, rts, hps, cx.join, taken, (m) => flat(w, m)), bottom = whole.boundingBox().min[2] + 0.02;
    return { done: g.done, parts: g.parts.length > 1 ? cx.whole(whole, g.parts).map((m) => (b.alongTrack ? m : edgeGrip(scad, track, m, b.gridPose, bottom, o.grip, rts))) : [] };
  });
  for (const pd of got.done) if (!b.pathsDone?.get(pd.id)?.made) (b.pathsDone ??= new Map()).set(pd.id, pd);
  if (!got.parts.length) return false;
  got.parts.forEach((m, j) => addTrack(b, `${tag}-base${j + 1}`, m, rts));
  return true;
}
/**
 * A switch's base cut across at its joint ties (base.ts baseCuts), joined as Parts join with says. Undefined where the
 * base's own cuts will do: none at all; tongues with a peg and clip (as LEGO axles are too where the bed's too thin for
 * their holes: cutter.ts kindOf); or ballast printed apart, cut straight with nothing joining it. (The base knew only
 * the peg and clip: a switch cut for a 180 mm bed came out with them whichever joint was chosen.)
 */
function joinedAsSet(b: PieceBuild, plan: SwitchPlan, g: ReturnType<typeof switchGeometry>, params: SwitchParams): { whole: Man; parts: Man[] } | undefined {
  const { scad, track, cut: cx } = b, { joint, flatRails } = cx.join;
  if (!plan.baseCuts.length || joint === 'lego' || (joint === 'butt' && params.ballastOnly !== undefined)) return undefined;
  const whole = g.base();
  if (jointKit(scad, track, whole.boundingBox().min[2]).kindOf(joint, flatRails) === 'lego') return undefined;
  // (in the switch's own frame, across its straight. No place kept free of rail tongues: the ties cut are clear of the points)
  const lines = plan.baseCuts.map((y): CutLine => ({ p: [0, y], d: [1, 0] }));
  const parts = cx.whole(whole, cutPiece(scad, track, whole, plan.routes, lines, joint, flatRails, undefined, undefined, cx.fitsBed));
  // (numbered from the toe on, as the base's own are)
  return { whole, parts: parts.map((m) => ({ m, y: m.boundingBox().min[1] })).sort((p, q) => p.y - q.y).map((q) => q.m) };
}
function buildSwitches(b: PieceBuild, switches: ReturnType<typeof planPieces>['switches'], routes: Route[], params: SwitchParams, layered: boolean) {
  const { scad, track, cut: cx } = b;
  switches.forEach((sw, n) => {
    b.prog.step(`Building switch ${n + 1} of ${switches.length}`);
    for (const note of sw.plan.notes) b.bedWarnings.add(note);
    const tag = switches.length > 1 ? `switch${n + 1}` : 'switch';
    const cl = sw.plan.checkList;
    const frameCuts = b.grooveCuts.map((m) => R(T(m, [-sw.pose[0], -sw.pose[1], 0]), [0, 0, -sw.pose[2]]));
    // (its underside on the design's stud grid, in its own frame: but lined up with the track, track alone)
    const grid: Pose | undefined = b.alongTrack ? undefined : [...worldToPose(sw.pose, [b.gridPose[0], b.gridPose[1]]), b.gridPose[2] - sw.pose[2]] as Pose;
    const gm = cached(`sw:${JSON.stringify({ routes: sw.routes, sets: sw.sets, params, cl, tw: b.grooveEdits, grid })}`, () => {
      const g = switchGeometry(scad, grid ? { ...sw.plan, p: { ...sw.plan.p, grid } } : sw.plan, frameCuts);
      const own = joinedAsSet(b, sw.plan, g, params);
      const bases = cx.rehome(own?.parts ?? g.basePieces());
      // (pieces of one that don't touch, each a part of its own, as a section's: past where a wye's branches part, on
      // ballast, one file held both. Not where they don't all fit: the whole of it's cut another way then, addTrack)
      return { bases: bases.every(cx.fitsBed) ? bases.flatMap((m) => cx.bodies(m, 600)) : bases, whole: own?.whole ?? g.base(), grips: g.grips, sets: sw.sets.map((_, k) => ({ thr: g.throwPart(k), thrPrint: g.throwPrint(k), thp: g.throwPostsPart(k), thpPrint: g.throwPostsPrint(k), rod: g.throwRodPart(k), rodPrint: g.throwRodPrint(k), pp: g.pointsParts(k), print: g.leverPrint(k), lever: g.leverPart(k), bracket: params.throwModule ? g.bracketPart(k) : undefined,
        spring: g.springPart(k), springPrint: g.springPrint(k), turns: g.pointsTurns(k), move: g.throwMove(k) })), nail: sw.sets.map((_, k) => g.isNail(k)) };
    });
    const bases = gm.bases;
    // (its tubes, for the plan's grip marks, in the design's frame)
    for (const q of gm.grips) b.overlay.grips.push(poseToWorld(sw.pose, q));
    if (!layered && switchByHand(b, tag, place(gm.whole, sw.pose), sw.covers.map(([ri, a, bb]) => subRoute(routes[ri], a, bb)), JSON.stringify({ routes: sw.routes, sets: sw.sets, params, cl, tw: b.grooveEdits, grid }))) { /* (cut along its hand paths) */ } else if (layered) {
      // (prototype) in two layers: the lower one and the deck, each cut for the bed on its own
      const lids = sw.sets.map((_, k) => ({ P: sw.pose, rects: lidRects(track, sw.plan.routes, sw.plan.sets[k]) }));
      const ls = cached(`lay:${JSON.stringify({ routes: sw.routes, sets: sw.sets, params, cl, tw: b.grooveEdits })}`, () => layerSplit(scad, track, params, place(gm.whole, sw.pose), lids, sw.pose));
      addTrack(b, `${tag}-base`, ls.lower, sw.covers.map(([ri, a, bb]) => subRoute(routes[ri], a, bb)));
      add(b, `${tag}-lid`, TRACK_COLOR, ls.deck, ls.deck);
    } else if (cx.bp || !bases.every(cx.fitsBed)) addTrack(b, `${tag}-base`, place(gm.whole, sw.pose), sw.covers.map(([ri, a, bb]) => subRoute(routes[ri], a, bb)), switchSize(sw.plan.routes));
    else bases.forEach((m, j) => {
      const lm = labelled(b, m, sw.plan.routes, bases.length > 1 ? undefined : switchSize(sw.plan.routes), bases.length > 1 ? `${j + 1}` : undefined, sw.pose);
      add(b, bases.length > 1 ? `${tag}-base${j + 1}` : `${tag}-base`, TRACK_COLOR, lm, place(lm, sw.pose));
    });
    gm.sets.forEach(({ thr, thrPrint, thp, thpPrint, rod, rodPrint, pp, print, lever, bracket, spring, springPrint, turns, move }, k) => {
      const mv = throwMoves(move, sw.pose);
      const sfx = sw.sets.length > 1 ? `${k + 1}` : '';
      if (bracket && !gm.nail[k]) add(b, `${tag}-bracket${sfx}`, 0x8a8f99, bracket, place(bracket, sw.pose));
      const turnOf = (j: number): Piece['turn'] => { const t2 = turns?.[j]; return t2 && { at: poseToWorld(sw.pose, t2.at), by: t2.by, swing: t2.swing, ...(t2.tilt && { tilt: t2.tilt.map((q) => poseToWorld(sw.pose, q)) as [[number, number], [number, number]] }) }; };
      // (set: its points' key, as their Trackwork item's, for the 3D view's Throw)
      const set = keyOf(sw.setAts[k]);
      pp.forEach((pts, j) => add(b, `${tag}-points${sfx}${pp.length > 1 ? (j === 0 ? '-a' : '-b') : ''}`, 0x4682b4, pts, place(pts, sw.pose), turnOf(j), { set }));
      // (Peco's spring: printed flat and straight, as assembled squeezed between its pins)
      if (spring && springPrint) add(b, `${tag}-points${sfx}-spring`, 0xc0392b, springPrint, place(spring, sw.pose), undefined, { set });
      add(b, `${tag}-throw${sfx}`, 0xe8892b, thrPrint, place(thr, sw.pose), undefined, { slide: mv.slide, set });
      if (thp && thpPrint) add(b, `${tag}-throw${sfx}-posts`, 0xe8892b, thpPrint, place(thp, sw.pose), undefined, { slide: mv.slide, set });
      // (the lever in a housing at a corner: the tie-rod out to it)
      if (rod && rodPrint) add(b, `${tag}-throw${sfx}-rod`, 0xe8892b, rodPrint, place(rod, sw.pose), undefined, { slide: mv.slide, set });
      if (!gm.nail[k]) add(b, `${tag}-lever${sfx}`, 0xd4af37, print, place(lever, sw.pose), undefined, { ...(mv.hinge && { hinge: mv.hinge }), set });
    });
  });
}

/**
 * Whose ground is whose where a bought switch's ballast meets other track's (it's a part of its own):
 * - the ground under a track's own sleepers (a band a sleeper long across it, and the fit's clearance) is that
 *   track's: its own ballast is there, or its own seat, and a bought switch's ballast stops short of it;
 * - the rest of a bought switch's ballast band (each leg's, from its toe to its ends) is the switch's: other track's
 *   ballast (its shoulders, running in beside the switch's ends) stops at it.
 * Both in plan, cut straight down through the parts (yielded), so nothing of one is left under or in the other.
 */
/** The ground under track's own sleepers near a box (mm), in plan: every route's but the bought switches' legs (not: nor these). */
function trackBeds(b: PieceBuild, box: number[], not?: (rt: Route) => boolean): CS | undefined {
  const { scad, w } = b, hwOf = (rt: Route) => sleeperLenOf(rt, (b.gaugeStuds + 1) * 8 + 24) / 2 + (b.o.trackFitTol ?? 0.2);
  const bands = b.trackRoutes.flatMap((rt) => {
    if (not?.(rt)) return [];
    const hw = hwOf(rt), r = routesBox([rt], hw);
    if (r[0] > box[2] || r[2] < box[0] || r[1] > box[3] || r[3] < box[1]) return [];
    // (only its stretch near the box: a yard's tracks are long)
    const L = routeLength(rt);
    let s0 = Infinity, s1 = -Infinity;
    for (let sv = 0; sv <= L + 4; sv += 4) {
      const q = routePose(rt, Math.min(L, sv));
      if (q[0] >= box[0] - hw && q[0] <= box[2] + hw && q[1] >= box[1] - hw && q[1] <= box[3] + hw) { s0 = Math.min(s0, Math.min(L, sv)); s1 = Math.max(s1, Math.min(L, sv)); }
    }
    s0 = s0 < 8 ? 0 : s0 - 4; s1 = s1 > L - 8 ? L : s1 + 4;
    if (!(s1 > s0)) return [];
    const n = Math.max(2, Math.ceil((s1 - s0) / 4)), side = (off: number) => Array.from({ length: n + 1 }, (_, k) => railPoint(rt, s0 + ((s1 - s0) * k) / n, off));
    return [scad.polygon([...side(-hw), ...side(hw).reverse()])];
  });
  return bands.length ? w.CrossSection.union(bands) : undefined;
}

/** Where the bought switches' ballast is, near a box (mm), in plan: each leg's widest ballast band, from its toe to its ends, less the ground under other track's own sleepers. */
function switchKeepOut(b: PieceBuild, box: number[]): CS | undefined {
  // (a bought switch is at LEGO's gauge, whatever the design's)
  const { scad, w, o } = b, sl = b.boughtSw.length ? 64 : (b.gaugeStuds + 1) * 8 + 24, hw = (o.ballast === 'buddy' ? sl + 32 : sl + 16) / 2 + 0.01;
  const bands = b.boughtSw.flatMap((bs) => bs.legs).filter((lg) => { const r = routesBox([lg], hw); return r[0] <= box[2] && r[2] >= box[0] && r[1] <= box[3] && r[3] >= box[1]; }).map((lg) => {
    const L = routeLength(lg), n = Math.max(2, Math.ceil(L / 4)), side = (off: number) => Array.from({ length: n + 1 }, (_, k) => railPoint(lg, (L * k) / n, off));
    return scad.polygon([...side(-hw), ...side(hw).reverse()]);
  });
  if (!bands.length) return undefined;
  const all = w.CrossSection.union(bands), beds = trackBeds(b, box);
  return beds ? all.subtract(beds) : all;
}

/**
 * A part less what it gives way to (in plan, cut straight down through it; top: only up to there, a printed track's
 * ballast under its sleepers' tops), and no stud of it left split by the cut: a stud on its ballast the cut passes
 * through goes whole (what stands on the ballast's top near the cut, no bigger than a stud and not a whole one).
 */
function yielded(b: PieceBuild, m: Man, to: CS | undefined, top = 150): Man {
  const { scad } = b;
  if (!to || to.isEmpty() || m.numTri() === 0) return m;
  const mb = m.boundingBox(), tb = to.bounds();
  if (tb.min[0] > mb.max[0] || tb.max[0] < mb.min[0] || tb.min[1] > mb.max[1] || tb.max[1] < mb.min[1]) return m;
  const out = scad.difference(m, [T(scad.extrude(to, top + 150), [0, 0, -150])]);
  if (out.numTri() === 0) return out;
  // (the studs near the cut: bodies of the slice just over the ballast's top (z 0), within reach of what was cut away
  // (a stud and more: the slice's own edge cuts studs too, further out; those don't touch the cut and stay))
  // (and the same a plate down, on the buddy's step under it (its top at -PLATE_H): a bought plain track's ballast
  // beside a switch's had studs there left in part, 0.15 to 0.93 of one)
  const split = [0, -PLATE_H].filter((z0) => mb.min[2] < z0 - 0.1 && mb.max[2] > z0 + 0.2).flatMap((z0) => {
    const near = scad.intersection(out, T(scad.extrude(to.offset(8, 'Round'), 2.4), [0, 0, z0 + 0.2]));
    if (near.numTri() === 0) return [];
    const atCut = T(scad.extrude(to.offset(1, 'Round'), 3), [0, 0, z0]);
    return near.decompose().flatMap((c) => {
      const bb = c.boundingBox(), dx = bb.max[0] - bb.min[0], dy = bb.max[1] - bb.min[1], dz = bb.max[2] - bb.min[2];
      if (Math.max(dx, dy) > 5.4) return [];
      // (a whole stud: round, as wide one way as the other, and all of it there)
      if (Math.abs(dx - dy) < 0.08 && dx > 4 && c.volume() > 0.76 * dx * dy * dz) return [];
      if (c.intersect(atCut).volume() < 1e-6) return [];
      return [T(scad.cube([dx + 0.04, dy + 0.04, 3]), [bb.min[0] - 0.02, bb.min[1] - 0.02, z0])];
    });
  });
  return split.length ? scad.difference(out, split) : out;
}
/** What a part near a box gives way to, as a cache key's part: the bought switches' ground there and (beds) other track's own, by their size and place. */
function groundKey(b: PieceBuild, box: number[], beds = false) {
  const sig = (cs: CS | undefined) => { if (!cs || cs.isEmpty()) return 0; const bb = cs.bounds(); return [cs.area(), cs.numVert(), ...bb.min, ...bb.max].map((v) => Math.round(v * 100) / 100); };
  return [sig(switchKeepOut(b, box)), beds ? sig(trackBeds(b, box)) : 0];
}

/** A printed piece cut along the tables' seams: its part on each table (and what's on none), each a part of its own. */
function byTables(b: PieceBuild, m: Man): Man[] {
  if (!b.tables.length) return [m];
  const { scad } = b, bb = m.boundingBox();
  const prisms = b.tables.map((t) => T(scad.extrude(scad.polygon(tableOutline(t).map(([x, y]) => [x * 8, y * 8] as [number, number])), bb.max[2] - bb.min[2] + 2), [0, 0, bb.min[2] - 1]));
  // (each table the part of it not on one before it, where they overlap)
  const out: Man[] = [];
  prisms.forEach((p, k) => out.push(scad.difference(scad.intersection(m, p), prisms.slice(0, k))));
  out.push(scad.difference(m, prisms));
  return out.flatMap((x) => x.decompose()).filter((x) => x.volume() > 1);
}

/**
 * A bought switch's ballast too long for the bed, in two: cut square across the switch (its toe's frame) where the cut
 * crosses least of its underside (its footprint, even-odd), each half fitting the bed; whole if no cut does.
 */
function halvesOf(b: PieceBuild, m: Man, bs: BoughtSwitch, under: [number, number][][]): Man[] {
  const { scad } = b, L = Math.max(...bs.legs.map((lg) => routeLength(lg)));
  const inside = (q: [number, number]) => {
    let n = 0;
    for (const poly of under) for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > q[1]) !== (yj > q[1]) && q[0] < ((xj - xi) * (q[1] - yi)) / (yj - yi) + xi) n++;
    }
    return n % 2 === 1;
  };
  // (each cut's cost: how much of the underside it crosses, every mm across)
  const cuts: [number, number][] = [];
  for (let y = 48; y <= L - 48; y += 1) {
    let c = 0;
    for (let x = -160; x <= 160; x += 1) if (inside(poseToWorld(bs.toe, [x, y]))) c++;
    cuts.push([y, c]);
  }
  cuts.sort((p, q) => p[1] - q[1] || Math.abs(p[0] - L / 2) - Math.abs(q[0] - L / 2));
  const half = (y: number, before: boolean) => {
    const box = T(scad.cube([1000, 1000, 400]), [-500, before ? y - 1000 : y, -200]);
    return scad.intersection(m, T(R(box, [0, 0, bs.toe[2]]), [bs.toe[0], bs.toe[1], 0]));
  };
  // (joined, unless Parts join with is Straight cuts: a dovetail each side of the switch, in the ballast past its sleepers'
  // ends, from the ballast's bottom to the top of its lower layer, the tab on the half before the cut, its socket 0.15
  // clear in the half after)
  const bb = m.boundingBox(), sl = 40 + 24, xs = [-(sl / 2 + 4), sl / 2 + 4]; // (a bought switch is at LEGO's gauge)
  const tail = (y: number, x: number, grow: number) => {
    const pts: [number, number][] = [[x - 2.2 - grow, y - 0.01], [x + 2.2 + grow, y - 0.01], [x + 3.4 + grow, y + 4.5 + grow], [x - 3.4 - grow, y + 4.5 + grow]];
    return scad.extrude(scad.polygon(pts.map((q) => poseToWorld(bs.toe, q))), -bb.min[2] + (grow ? 1 : 0)).translate([0, 0, bb.min[2] - (grow ? 0.5 : 0)]);
  };
  const joined = b.o.joint !== 'butt' && b.o.joint !== 'flataxle';
  for (const [y] of cuts.slice(0, 40)) {
    let hs = [half(y, true), half(y, false)].filter((h) => h.numTri() > 0);
    if (hs.length !== 2) continue;
    if (joined) {
      const tabs = xs.map((x) => tail(y, x, 0)), sockets = xs.map((x) => tail(y, x, 0.15));
      hs = [scad.union([hs[0], scad.intersection(scad.union(tabs), m)]), scad.difference(hs[1], sockets)];
    }
    if (hs.every(b.cut.fitsBed)) return hs;
  }
  return [m];
}

/**
 * The bought switches (boughtswitch.ts): each one as bought, not printed, in the parts list; on ballast, its ballast
 * printed alone with a seat it drops into (its underside's footprint, ballast between its sleepers as under a curve; the switch stand's spots,
 * a little bigger all round), cut for the bed if it has to be.
 */
/**
 * Where a bought BrickTracks base "A" alone stands (BRICKTRACKS_SWITCH_BASE_A), in its toe's frame (studs, x across, +
 * away from the branch; y along): its two legs' sleepers and the switch stand, from a stud behind the toe to its end.
 */
const BASE_A_ZONE = { x0: -8.5, x1: 8, y0: -1.5, y1: BT_BASE_A_STUDS + 1 };
/** The printed parts wholly where bought BrickTracks bases "A" alone stand (their points, throws, levers and track): left out, the bases bought in their place. */
function dropInBaseA(b: PieceBuild, bought: BoughtSwitch[]) {
  const bases = bought.filter((bs) => bs.kind === BRICKTRACKS_SWITCH_BASE_A);
  if (!bases.length) return;
  const inZone = (x: number, y: number) => bases.some((bs) => {
    const [lx, ly] = worldToPose(bs.toe, [x, y]), fx = (bs.hand === 'left' ? lx : -lx) / 8, fy = ly / 8;
    return fx >= BASE_A_ZONE.x0 && fx <= BASE_A_ZONE.x1 && fy >= BASE_A_ZONE.y0 && fy <= BASE_A_ZONE.y1;
  });
  b.pieces = b.pieces.filter((p) => {
    if (p.lego || !p.positions.length) return true;
    for (let k = 0; k < p.positions.length; k += 3) if (!inZone(p.positions[k], p.positions[k + 1])) return true;
    b.volume -= stlVolume(p.stl);
    return false;
  });
}
/** A binary STL's volume (mm3): its triangles' signed volumes about the origin, summed. */
function stlVolume(stl: Uint8Array): number {
  if (stl.length < 84) return 0;
  const dv = new DataView(stl.buffer, stl.byteOffset, stl.byteLength), n = dv.getUint32(80, true);
  let v = 0;
  for (let t = 0; t < n && 84 + 50 * t + 50 <= stl.length; t++) {
    const o = 84 + 50 * t + 12, f = (k: number) => dv.getFloat32(o + 4 * k, true);
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = [f(0), f(1), f(2), f(3), f(4), f(5), f(6), f(7), f(8)];
    v += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
  }
  return Math.abs(v);
}

/**
 * What a printed part beside a bought piece's end v keeps clear of: v's outline from above, 0.2 mm round it,
 * all the way up. The part goes down beside the bought one, its end round the other's (no part of either under the
 * other, to lock them together; slabs of v swept up, a step each, left the files with edges three faces shared).
 */
function clearOf(b: PieceBuild, v: Man): Man {
  const bb = v.boundingBox();
  return T(b.scad.extrude(v.project().offset(0.2, 'Miter', 2), bb.max[2] - bb.min[2] + 80), [0, 0, bb.min[2] - 20]);
}

/**
 * m less the chips a bought end took it down to (a rail's or a stud's end, under 50 mm3, loose): the part's bodies that are
 * more, with all its supports (without them, a star crossing's tracks with a chip were printed with none under their rail ends).
 */
function unchipped(w: Wasm, m: Man): Man {
  const all = flat(w, m, false).decompose(), big = all.filter((x) => x.volume() > 50), sp = supportsOf(m);
  if (big.length === all.length) return m;
  return withSupports(w, big.length === 1 ? big[0] : w.Manifold.compose(big), sp && flat(w, sp));
}

/** A bought switch as it's shown, and as the track beside it is shaped round (its footprint, the seat's outline, its ends as a track piece's). */
function boughtView(b: PieceBuild, bs: BoughtSwitch, copt: typeof CROSSING_DEFAULTS, gridPose: Pose) {
  const { w, scad } = b;
  // (as bought: its underside's footprint as its sleepers and base, a plate thick, and each leg's rails on them)
  const asBought = { ...copt, ballast: 'none' as const, ballastOnly: undefined, sleepers: 'sleepers' as const, sleeperGapStuds: 2, sleeperWidthStuds: 2, supports: false, buffers: undefined, undersideGrid: 'track' as const };
  const fp = footprint(bs), under = made(new w.CrossSection(fp.underside, 'EvenOdd'));
  const legs = scad.union(bs.legs.map((lg) => crossingPiece(scad, [lg], asBought, undefined, undefined, { gridPose }))), lb = legs.boundingBox();
  const rails = scad.intersection(legs, T(scad.cube([lb.max[0] - lb.min[0] + 2, lb.max[1] - lb.min[1] + 2, 50]), [lb.min[0] - 1, lb.min[1] - 1, PLATE_H + 0.01]));
  // (its three ends as a track piece's are: each leg built as bought, what of it is within a stud of an end, in
  // place of the footprint there and of anything traced past the end: the next piece's end goes in it as in any)
  const hwE = 20 + 12 + 8; // (a bought switch is at LEGO's gauge)
  const endBox = (P: Pose) => place(T(scad.cube([2 * hwE, 8 + 24, 60]), [-hwE, -8, -10]), P);
  // (the toe's from the leg whose route runs on through it: forced points' other leg ends a hair off it, and the two
  // ends, one over the other, narrowed the clip the next piece's peg goes in)
  const toeLeg = bs.legs[bs.through ?? 0], toeP = routePose(toeLeg, 0), toeBox = endBox([toeP[0], toeP[1], toeP[2] + 180]);
  const farBoxes = bs.legs.map((lg) => endBox(routePose(lg, routeLength(lg)))), endBoxes = scad.union([toeBox, ...farBoxes]);
  const ends = scad.union([scad.intersection(crossingPiece(scad, [toeLeg], asBought, undefined, undefined, { gridPose }), toeBox), scad.intersection(legs, scad.union(farBoxes))]);
  return { solid: scad.union([scad.difference(scad.union([scad.extrude(under, PLATE_H + 0.02), rails]), [endBoxes]), ends]), fp, under, ends };
}

function boughtSwitches(b: PieceBuild, bought: BoughtSwitch[], copt: typeof CROSSING_DEFAULTS, gridPose: Pose) {
  const { w, scad, o } = b;
  const tol = o.trackFitTol ?? 0.2, onBallast = o.ballast !== 'none';
  bought.forEach((bs, n) => {
    b.prog.step(`Building bought switch ${n + 1} of ${bought.length}`);
    const key = `bsw:${JSON.stringify({ legs: bs.legs, copt, gridPose, tol, onBallast, ...(onBallast && { beds: groundKey(b, routesBox(bs.legs, 80), true)[1] }), bed: [o.printBedX, o.printBedY], bb: o.boughtBallast, t: o.boughtBallast === 'together' ? b.tables : 0 })}`;
    // (a job, as a tile or a section is: its ballast is a few seconds' work, and a yard has several)
    const got = b.job<{ view: Baked; bal: Baked[] } | undefined>(key, 3000, () => arena(w, () => {
      const { solid, fp, under, ends } = boughtView(b, bs, copt, gridPose), view = bake(b, solid);
      if (!onBallast) return { view, bal: [] as Baked[] };
      // (its seat: its footprint and its ends' outlines; and no ballast of it under other track's own sleepers (trackBeds))
      const cs = w.CrossSection.union([under, ends.project(), ...fp.extras.map((pts) => scad.polygon(pts))]).offset(tol, 'Miter', 2);
      const none = { crossings: [], grooves: [], splits: [], checkRails: [] };
      let m = crossingPiece(scad, bs.legs, { ...copt, ballastOnly: tol, supports: false, buffers: undefined }, none, undefined, { gridPose, seat: scad.extrude(cs, 200) });
      m = yielded(b, m, trackBeds(b, routesBox(bs.legs, 80)));
      // (a pad under what of the switch reaches out past its ballast (LEGO's lever housing), from the ballast's bottom up
      // to the switch's: it stands on something)
      if (fp.pads.length && m.numTri() > 0) {
        const bb = m.boundingBox(), outline = scad.extrude(m.project(), 400).translate([0, 0, -200]);
        const pad = scad.difference(T(scad.extrude(w.CrossSection.union(fp.pads.map((pts) => scad.polygon(pts))), -bb.min[2]), [0, 0, bb.min[2]]), [outline]);
        if (pad.numTri() > 0) m = scad.union([m, pad]);
      }
      // (one part, whole, as the switch is; longer than the bed, in two, cut straight across it where the cut crosses
      // least of its underside (between its sleepers), each half fitting the bed: they butt together on the baseplate; or, where
      // no two halves fit, as any part too big for the bed is: an R104 switch's, 335 mm, on a 150 mm bed)
      if (m.numTri() === 0) return { view, bal: [] as Baked[] };
      // (or, Bought track's ballast: Together, cut at the tables' seams and for the bed)
      // (the two halves with no part of a stud the cut went through, as any cut's parts: studs.ts)
      const parts = o.boughtBallast === 'together' ? byTables(b, m).flatMap((p) => (b.cut.fitsBed(p) ? [p] : b.cut.whole(p, b.cut.bedCut(flat(w, p), bs.legs))))
        : b.cut.fitsBed(m) ? [m] : (() => { const hs = halvesOf(b, m, bs, fp.underside); return b.cut.whole(m, hs.length > 1 ? hs : b.cut.bedCut(flat(w, m), bs.legs, [], [], [], true)); })();
      // (nothing loose in them: a chip of a few mm3 a cut left (1 mm3 of an R104 switch's second half) dropped, as a cut part's are)
      return { view, bal: parts.filter((p) => p.numTri() > 0).map((p) => bake(b, tidy(scad, p))) };
    }, () => []), undefined);
    if (!got) return; // (planning: listed, not built)
    const tag = bought.length > 1 ? `switch${n + 1}` : 'switch';
    // (on a slope, its ballast lifted and tilted as the switch is, not each part about its own middle: 0.1 mm up into it)
    const lift = liftOf(bs.legs, got.view.positions);
    b.pieces.push({ name: `switch-bought-${bs.part.part.replace(/\s+/g, '')}-${n + 1}`, color: boughtColor([bs.part]), positions: got.view.positions.slice(), stl: got.view.stl.slice(), lego: [{ ...bs.part }], ...(lift && { lift }) });
    got.bal.forEach((p, k) => {
      said(b, p); b.pieces.push({ name: `${tag}-ballast${got.bal.length > 1 ? k + 1 : ''}`, color: TRACK_COLOR, positions: p.positions.slice(), stl: p.stl.slice(), ...(p.supports && { supports: p.supports.slice() }), ...(p.turn && { bedTurn: p.turn }), ...(lift && { lift }) });
      b.volume += p.volume;
      if (!p.fits) b.bedWarnings.add(`a bought switch's ballast doesn't fit the ${o.printBedX} x ${o.printBedY} print bed: there's nowhere left to cut it`);
    });
  });
}

/** (mm) The cut between the two tracks on from a bought switch (partedAtSwitches): this wide, as the stepped cuts' (pathsplit.ts). */
const PARTING_KERF = 0.1;
/** A parting: its line, and a spot just past each of the switch's far ends (the track on from each is there). */
interface Parting { pts: [number, number][]; ends: [number, number][] }
const partings = new WeakMap<PieceBuild, Parting[]>();
/**
 * Where the two tracks on from a bought switch's far ends part: for each switch a line (mm) down the middle of the gap
 * between them, from a stud behind the ends on to where their bases stand a stud clear of each other. Printed, the two
 * are cut apart along it (partedAtSwitches). None where an end has no track on from it, or the two stand clear from
 * the start (LEGO's switch, its ends 13 studs apart).
 */
function switchPartings(b: PieceBuild): Parting[] {
  const had = partings.get(b);
  if (had) return had;
  const out: Parting[] = [], clear = 2 * b.cut.bandHalf + 8;
  // (not a BrickTracks base "A" alone: the track on from it is the rest of its switch, its base "B", one part)
  for (const bs of b.boughtSw) if (bs.kind !== BRICKTRACKS_SWITCH_BASE_A) {
    // (the track on from each far end: a route that starts or ends there, taken from that end on)
    const on = bs.legs.map((lg) => {
      const e = routePose(lg, routeLength(lg));
      for (const rt of b.trackRoutes) {
        const L = routeLength(rt), a = routePose(rt, 0), z = routePose(rt, L);
        if (Math.hypot(a[0] - e[0], a[1] - e[1]) < 1) return { rt, L, at: (s: number) => routePose(rt, Math.min(L, s)) };
        if (Math.hypot(z[0] - e[0], z[1] - e[1]) < 1) return { rt, L, at: (s: number) => routePose(rt, Math.max(0, L - s)) };
      }
      return undefined;
    });
    const [A, B] = on;
    if (!A || !B) continue;
    // (half way between the one track and the nearest of the other, every 4 mm along the first)
    const pts: [number, number][] = [];
    for (let s = 0; s <= A.L + 1e-6; s += 4) {
      const p = A.at(s), q = routePose(B.rt, routeSOf(B.rt, [p[0], p[1]]));
      pts.push([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
      if (Math.hypot(p[0] - q[0], p[1] - q[1]) >= clear) break;
    }
    if (pts.length < 2) continue;
    const d = [pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]], dl = Math.hypot(d[0], d[1]) || 1;
    out.push({ pts: [[pts[0][0] - (8 * d[0]) / dl, pts[0][1] - (8 * d[1]) / dl], ...pts], ends: bs.legs.map((lg) => poseToWorld(routePose(lg, routeLength(lg)), [0, 4])) });
  }
  partings.set(b, out);
  return out;
}
/** The partings (switchPartings) near a box (mm): for a cache key, and the ones a part there may be cut along. */
const partingsNear = (b: PieceBuild, box: number[]) => switchPartings(b).filter(({ pts }) => pts.some((q) => q[0] >= box[0] - 16 && q[0] <= box[2] + 16 && q[1] >= box[1] - 16 && q[1] <= box[3] + 16));
/**
 * A printed track part that is the track on from both far ends of a bought switch, in two: cut down the middle of the
 * gap between the two tracks (switchPartings), each track's a part of its own from the switch on. In one, it had to go
 * onto both of the switch's ends at once, which point different ways: on a left-hand switch it couldn't (twoEndedParts).
 * The cut is in the gap, past both tracks' sleepers' ends; a stud of the ballast it passes through goes as any cut's
 * (cutContext whole). Only where the cut does part it in two, one end's track in each: else the part's left whole.
 */
function partedAtSwitches(b: PieceBuild, m: Man): Man[] {
  if (!b.boughtSw.length || m.numTri() === 0) return [m];
  const { scad, w } = b, hk = PARTING_KERF / 2;
  let parts = [m];
  for (const { pts, ends } of switchPartings(b)) parts = parts.flatMap((p) => {
    const bb = p.boundingBox();
    // (a part with track just past both ends: within 6 mm of the spot, as twoEndedParts looks)
    const has = (h: Man, q: [number, number]) => { const c = h.boundingBox(); return q[0] > c.min[0] && q[0] < c.max[0] && q[1] > c.min[1] && q[1] < c.max[1] && scad.intersection(h, T(scad.cube([12, 12, 400]), [q[0] - 6, q[1] - 6, -200])).volume() > 1; };
    if (!ends.every((q) => has(p, q))) return [p];
    const quads = pts.slice(1).map((q, k) => {
      const a = pts[k], dx = q[0] - a[0], dy = q[1] - a[1], l = Math.hypot(dx, dy) || 1, n = [(-dy / l) * hk, (dx / l) * hk], e = [(dx / l) * hk, (dy / l) * hk];
      return scad.polygon([[a[0] - e[0] - n[0], a[1] - e[1] - n[1]], [q[0] + e[0] - n[0], q[1] + e[1] - n[1]], [q[0] + e[0] + n[0], q[1] + e[1] + n[1]], [a[0] - e[0] + n[0], a[1] - e[1] + n[1]]]);
    });
    const slit = T(scad.extrude(w.CrossSection.union(quads), bb.max[2] - bb.min[2] + 2), [0, 0, bb.min[2] - 1]);
    const halves = b.cut.bodies(scad.difference(p, [slit]), 600);
    // (in two, the track on from one end in each)
    if (halves.length !== 2 || !halves.every((h) => ends.filter((q) => has(h, q)).length === 1)) return [p];
    return b.cut.whole(p, halves);
  });
  return parts;
}

/**
 * A printed part that's the track on from both far ends of a left-hand bought switch: said. A track end's peg is on
 * its right, looking out of the piece, so a part on both ends of a right-hand switch slides off along the straight
 * (the branch's peg slips out of its clip's mouth sideways); a left-hand one's is behind its clip's wall that way, and
 * the part comes off no straight way. (Each end's track a part of its own goes on as any piece does: the two are cut
 * apart down the gap between them, partedAtSwitches; this is said only where that cut couldn't part them.)
 */
function twoEndedParts(b: PieceBuild, bought: BoughtSwitch[]) {
  // (not a BrickTracks base "A" alone: the rest of its switch is printed on from it, one part across both legs, as its base "B" is)
  const lefts = bought.filter((bs) => bs.hand === 'left' && bs.kind !== BRICKTRACKS_SWITCH_BASE_A);
  if (!lefts.length) return;
  const printed = b.pieces.filter((p) => !p.lego && /^track[\d-]*$/.test(p.name) && p.positions.length);
  for (const bs of lefts) {
    // (just past each far end, on its centre line: the next part's end is there)
    const at = bs.legs.map((lg) => { const e = routePose(lg, routeLength(lg)); return poseToWorld(e, [0, 4]); });
    const on = (p: Piece, q: [number, number]) => { const v = p.positions; for (let i = 0; i < v.length; i += 3) if (Math.abs(v[i] - q[0]) < 6 && Math.abs(v[i + 1] - q[1]) < 6) return true; return false; };
    if (printed.some((p) => at.every((q) => on(p, q))))
      b.bedWarnings.add(`the printed track on from both ends of the bought switch at ${(bs.toe[0] / 8).toFixed(0)}, ${(bs.toe[1] / 8).toFixed(0)} (studs) is one part: it won't slide onto a left-hand switch's two ends (they point different ways), its pegs have to be forced in; move a cut so each track on from the switch is a part of its own`);
  }
}

/** (mm) A stretch the track on sleepers keeps its bed along, across the gaps between them: a cut's, from p along d (crossing.ts bedAt). */
type BedKept = { p: [number, number]; d: [number, number]; len: number; /** how far either side of it it's kept, mm (10) */ reach?: number; /** how far either side of it, along the track, the ballast's seat has room (keptOver) */ room?: number; /** it's where two pieces of the track join, at this place (their end connectors): only for ballast with no joint of its own there */ joint?: [number, number] };
/** (mm) How far either side of a straight cut to the bed a section's bed is kept (halved): its joints' room, and a little on. (At 8 to 10 its edge lay a hair off a sleeper's on some yards: slivers in the parts' files.) */
const CUT_BED = 11;
/** (mm) How far either side of the cut the seat has room for that bed: more than the bed's own 10, whose edge is found in steps of 2 mm along the track and a step on. */
const SEAT_CUT = 14;
/** (mm) And of a joint of the track's pieces: their end connectors, a stud deep each, and what stands out past them. */
const SEAT_JOINT = 12;
/** (mm) And at an end of the ballast's own that the track runs on over: past the sleeper beside it, two studs in. */
const SEAT_END = 18;
/** Thrown by a build that only wanted where the track keeps its bed at its cuts (buildOne beds), once it has them. */
const BEDS_ONLY = { bedsOnly: true };

/** One build: the track with its ballast (part undefined), or, printed apart, the ballast alone with its seat ('ballast'; the track is the build without ballast). */
function buildOne(w: Wasm, design0: Design, report: (what: string, frac: number) => void, early: ((overlay: unknown) => void) | undefined, opts: BuildOpts & { part?: 'track' | 'ballast'; /** (the track's part) only where it has bed between its sleepers (PieceBuild.beds), then BEDS_ONLY thrown */ beds?: PieceBuild['beds']; /** (the ballast's part) those of the track over it, each worked out when first asked for; joint: how the track's cuts join */ trackKept?: { joints: () => BedKept[]; cuts: () => BedKept[]; joint?: string } }) {
  const plan = opts.plan;
  const alone = opts.part === 'ballast';
  const job = <T>(key: string, cost: number, f: () => T, none: T): T => {
    if (!plan) return cachedData(key, f);
    if (!data.has(settingsKey + key)) plan.push({ key, cost, run: () => jobScope(f) });
    return none;
  };
  const t0 = performance.now();
  const prog = progressOf(report);
  const o = { ...OPTION_DEFAULTS, ...design0.options };
  const { routes, sol, solverOpts, tw, items, overlay, grooveCuts, grooveKeeps, forceWarnings, bankWarnings, bought, gridPose, metDesign } = solveTrackwork(w, design0, o, prog.step);
  // (from here on, the design with its tracks where the build has them (route/meet.ts): every reader of its routes the same)
  const design = metDesign;
  const dropInner = (rts: Route[], more: Iterable<string> = []) => droppedInner(routes, sol.dropped ?? [], rts, more);
  const toeShift = (q: [number, number]) => tw.points?.[keyOf(q)]?.toe ?? 0;
  // (with the points' own choice of moving blade, a single-point switch's, and their blades lengthened: Trackwork.points single, heel)
  const throwEdit = (q: [number, number]) => {
    const k = keyOf(q), pt = tw.points?.[k], single = pt?.single, heel = pt?.heel, bladeStyle = pt?.bladeStyle, blades = pt?.blades, mech = pt?.mech, bladeHeel = pt?.bladeHeel;
    return single || heel || bladeStyle || blades || mech || bladeHeel ? { ...tw.throw?.[k], ...(single && { single }), ...(heel && { heel }), ...(bladeHeel && { bladeHeel }), ...(bladeStyle && { bladeStyle }), ...(blades && { blades }), ...(mech && { mech }) } : tw.throw?.[k];
  };
  // Pieces: a switch wherever routes split, the rest as fixed trackwork.
  const scad = new Scad(w);
  const params = switchParams(o, design.gaugeStuds, alone);
  // (route ends that end in a buffer stop, by where they are)
  const bufs = bufferEnds(design), pegs = pegEnds(design), studsOff = studsOffMm(design.expert?.studsOff);

  let pc = planPieces(routes, sol.splits, params, toeShift, throwEdit, true);
  prog.steps = 2 + pc.switches.length + (pc.rest.length ? 1 : 0);
  // Switches that merge back in, cross other track, or can't stand on their
  // own (a crossover, a switch on a crossing): the whole design as one
  // network piece with the points built in.
  const groupOf = (r: number) => pc.switches.findIndex((sw) => sw.covers.some((c) => c[0] === r));
  // (a buffer stop on a switch's own track: built as a network piece, whose ends can have one)
  const bufOnSwitch = bufs.length > 0 && pc.switches.some((sw) => sw.covers.some(([ri, a, b]) => [a, b].some((sv) => {
    const q = routePose(routes[ri], sv); return bufs.some((bq) => Math.hypot(bq[0] - q[0], bq[1] - q[1]) < 0.5);
  })));
  // (a switch whose bed, or whose lever's arm, runs into another switch or other track: a network piece, whose levers are put
  // clear of the track about. Each built on its own, with rigid blades say (sprung ones at an angle to the grid are a
  // network anyway), one's arm stood 375 mm3 in the other's base)
  const bedHalf = ((design.gaugeStuds + 1) * 8 + 24 + (o.ballast === 'buddy' ? 32 : o.ballast === 'ballast' ? 16 : 0)) / 2;
  const reachOf = pc.switches.map((sw) => ({ beds: sw.covers.map(([ri, a, b2]): [Route, number, number] => [routes[ri], a, b2]), arms: armPoints(sw) }));
  const meets = (A: typeof reachOf[number], beds: [Route, number, number][]) => beds.some(([rt, a, b2]) => A.beds.some(([ra, a2, b3]) => bedsMeet(ra, a2, b3, rt, a, b2, bedHalf)) || A.arms.some((q) => inBed(q, rt, a, b2, bedHalf)));
  const switchesMeet = reachOf.some((A, k) => meets(A, pc.rest.map((rt): [Route, number, number] => [rt, 0, routeLength(rt)])) || reachOf.some((B, k2) => k2 !== k && meets(A, B.beds)));
  // (guard rails or a third rail on a switch's routes: built as a network piece too, so their ends meet the switch's in
  // one piece; a switch built on its own has none, and the track's connector there had extra rail ends that met nothing)
  const extraOnSwitch = pc.switches.some((sw) => sw.covers.some(([ri]) => !!routes[ri].extra));
  // (points on routes with a gauge of their own, mixed gauges: a network piece, each points set built at its routes' gauge)
  // (expert: sleepers edited by hand or a ballast width of its own on a switch's routes: a network piece, which lays them (a switch built on its own has its own bed);
  // and a rail run through a frog by hand: the network's rails are cut by the other routes' flangeways, which can be kept off it)
  const handOnSwitch = pc.switches.some((sw) => sw.covers.some(([ri]) => !!routes[ri].hand));
  // (expert, stage 7: a stud-off area by hand over a switch: a network piece, whose studs it keeps off (a switch built on its own lays its own))
  const offOnSwitch = studsOff.length > 0 && pc.switches.some((sw) => sw.covers.some(([ri, a, b2]) => Array.from({ length: Math.max(2, Math.ceil((b2 - a) / 8)) + 1 }, (_, k) => routePose(routes[ri], a + ((b2 - a) * k) / Math.max(2, Math.ceil((b2 - a) / 8)))).some((q) => studsOff.some((r) => q[0] > r[0] - 64 && q[0] < r[2] + 64 && q[1] > r[1] - 64 && q[1] < r[3] + 64))));
  const ownGaugeSwitch = sol.splits.some((sp) => sp.routes.some((ri) => routes[ri].gauge !== undefined));
  const network = sol.splits.length > 0 && (sol.splits.some((sp) => sp.merge) || pc.warnings.some((w2) => !/print bed/.test(w2))
    || sol.crossings.some((c) => groupOf(c.a.route) !== groupOf(c.b.route)) || bufOnSwitch || switchesMeet || extraOnSwitch || ownGaugeSwitch || handOnSwitch || offOnSwitch || grooveKeeps.length > 0
    // (expert, stage 5c: a points set with its own blade shape or moving blades: a network piece, which plans each set with its own)
    || Object.values(tw.points ?? {}).some((e) => !!(e.bladeStyle || e.blades || (e.mech && e.mech !== (params.mechStyle ?? 'plates')))));
  const bedWarnings = new Set<string>();
  const track = new Track(scad, { ...TRACK_DEFAULTS, gaugeStuds: design.gaugeStuds, studFit: o.studFit, antistudFit: o.antistudFit, sleeperWidthStuds: o.sleeperWidthStuds, axleStuds: o.axleStuds, axleFit: o.axleFit, flangewayDepth: o.flangewayDepth, ...(o.tongueRails === 'square' && { tongueMaxAngle: 12 }), ...(o.endSupports === false && { cutSupports: false }), ...(o.ballast === 'none' && o.undersideGrid !== 'track' && { studGrid: gridPose }) });
  {
    // (expert: a pair of tracks that run this close on purpose, accept.ts: marked on the plan, not warned of)
    const idOf = (k: number) => routes[k].id.replace(/[~:]\d+$/, ''), all = tracksOverEachOther(routes, sol, track.c.sleeperLen), gap = track.c.sleeperLen;
    const over = all.map((q) => ({ at: [q[0], q[1]] as [number, number], routes: [idOf(q[4]), idOf(q[5])] as [string, string], ok: accepted(design, idOf(q[4]), idOf(q[5])) }));
    if (over.length) overlay.over = over;
    const spots = all.filter((_, k) => !over[k].ok);
    for (const q of spots) overlay.issues.push({ at: [q[0], q[1]], r: 2 * gap, text: 'Tracks run over each other here: trains on them would hit' });
    if (spots.length) bedWarnings.add(`tracks run over each other (closer than their sleepers, nearly parallel) at ${spots.slice(0, 4).map((q) => `${(q[0] / 8).toFixed(0)}, ${(q[1] / 8).toFixed(0)}`).join('; ')}${spots.length > 4 ? ' …' : ''} (studs): trains on them would hit; move them apart, or cross at a steeper angle`);
  }
  // (a narrower track starting within a dual-gauge track's end, but not where its narrow gauge lies: the rails don't
  // meet across the joint. Said, with where to move it: routeedits.ts dualEndMismatches)
  for (const q of dualEndMismatches(design)) {
    overlay.issues.push({ at: [q.at[0] * 8, q.at[1] * 8], r: track.c.sleeperLen, text: q.text });
    bedWarnings.add(q.text);
  }
  const fdbPoints = params.mechStyle === 'plates';
  const cut = cutContext(w, scad, o, track, routes, sol.splits, overlay.crossings, fdbPoints);
  // (each set's keep-outs by its own mechanism: a plate-style set's tunnel, arm and pins; a set on tines among blades on
  // top, the whole set, as a tines design's are (cutContext); a set with blades on top in a tines design, its tunnel and arm too)
  const lever = (key: string, P: Pose, v: LeverPlan) => {
    if (fdbPoints && !v.fdb) cut.keepTines(poseToWorld(P, [0, 0]) as [number, number]);
    if (v.fdb) {
      // (the plate from where it starts only: its outline runs on to the toe, over the end connector there, fdbFront)
      const one = { sets: [v], p: params } as unknown as SwitchPlan, front = fdbFront(one);
      const plates = arena(w, () => fdbFootprint(one).plates.flatMap((pl) => new w.CrossSection(pl, 'NonZero').intersect(w.CrossSection.square([4000, 4000]).translate([-2000, front])).toPolygons()), () => []).map((pl) => pl.map((q) => poseToWorld(P, q as [number, number]) as [number, number])), pts = plates.flat();
      if (pts.length) cut.blades.push({ box: [Math.min(...pts.map((q) => q[0])), Math.min(...pts.map((q) => q[1])), Math.max(...pts.map((q) => q[0])), Math.max(...pts.map((q) => q[1]))], plates, hw: Math.min(...v.fdb.map((f) => f.hw)) });
    }
    leverItem(items, tw, fdbPoints || v.fdb ? cut.pointsAvoid : undefined, track.c.railOffset, key, P, v);
    // (expert, stage 5: each blade where it lies closed, toe to heel along its rail: the plan picks one blade of the points by it)
    const pit = items.find((it) => it.kind === 'points' && it.key === key);
    if (pit && v.sToe !== undefined && !v.three) {
      const s0 = v.sToe, G = track.c.railOffset;
      pit.blades = [0, 1].map((b) => { const rt = b === 0 ? v.ra : v.rb, o = b === 0 ? -G : G, s1 = heelOf(v as { sHeel: number; heels?: [number, number] }, b), n = 12; return Array.from({ length: n + 1 }, (_, k) => poseToWorld(P, railPoint(rt, s0 + ((s1 - s0) * k) / n, o)) as [number, number]); });
      if (v.fixed !== undefined && !v.joined) pit.fixed = v.fixed;
      if (v.joined) pit.joined = true;
    }
  };
  const layered = (o.pointsModule ?? 'built-in') === 'layers' && o.ballast !== 'none';
  if ((o.pointsModule ?? 'built-in') === 'layers' && o.ballast === 'none') bedWarnings.add('layered points need ballast (the track alone is too thin to split): built in one piece, the moving parts going in from below');
  // ---- the trackwork first (what the plan shows and the hand edits work
  // on), sent on ahead of the pieces, which take longer ----
  // (track only with sleepers: the bed kept across each cut, so the parts there have floor to join with)
  // (track only, its underside lined up with the track: no grip added along the cut edges on the baseplate's grid)
  const alongTrack = o.ballast === 'none' && o.undersideGrid === 'track';
  // (long track in pieces cut square across it, each end an ordinary connector, as LEGO track: Long track cut into)
  const inLengths = o.splitTrack === 'lengths';
  if (design.tables?.length && !inLengths) bedWarnings.add('the tables cut the track at their seams only with Long track cut into: Track pieces');
  const handCuts = designCuts(design);
  if (handCuts && !inLengths) bedWarnings.add('the hand cuts across tracks are made only with Long track cut into: Track pieces');
  const copt = { ...CROSSING_DEFAULTS, gaugeStuds: design.gaugeStuds, grip: o.grip ?? 'edges', flangeway: o.flangeway, flangewayDepth: o.flangewayDepth, checkRailW: o.checkRailW, checkRailFlare: o.checkRailFlare,
    ballast: o.ballast, bottomStyle: o.bottomStyle, supports: o.endSupports !== false, curveStuds: o.curveStuds,
    studFit: o.studFit, antistudFit: o.antistudFit, sleepers: o.sleepers, undersideGrid: o.ballast === 'none' ? o.undersideGrid : undefined, sleeperWidthStuds: o.sleeperWidthStuds, sleeperGapStuds: o.sleeperGapStuds,
    // (only what's set: the defaults' build, and its cache keys, as before)
    ...(o.tiesPastFrog === 'route' && { tiesPastFrog: 'route' as const }),
    ...(o.diamondBed === 'ties' && { diamondBed: 'ties' as const }),
    ...(bufs.length && { buffers: bufs, buffer: { postPlates: o.bufferPostPlates ?? 8, beamBottom: o.bufferBeamBottom ?? 2, beamTop: o.bufferBeamTop ?? 12, pinHoles: o.bufferPinHoles !== false, style: o.bufferStyle ?? 'frame' } }),
    // (expert, stage 4: the rails and sleepers laid by hand, which the parts take their share of: in every part's key, only when there are some)
    ...(design.expert?.free?.length && { free: design.expert.free }),
    // (expert, stage 6: the end connectors set by hand to have their peg and clip or not, by where they are: only when there are some)
    ...(pegs.length && { pegs }),
    // (expert, stage 7: the areas kept free of studs by hand: only when there are some)
    ...(studsOff.length && { studsOff }),
    ...(o.axleHoles && { axleHoles: true, axleFit: o.axleFit }), ...(o.pegOnBallast && { pegOnBallast: true }), ...(o.ballastEnds === 'stepped' && o.ballast !== 'none' && { ballastEnds: 'stepped' as const }), ...(alone && { ballastOnly: o.trackFitTol ?? 0.2 }), ...(o.studsFullPitch && { studsFullPitch: true }) };
  const tp = params;
  const netKey = JSON.stringify({ routes, tp, copt, tw });
  // (the cut paths drawn along and between tracks (expert): on the stud grid, the impossible ones left out and said)
  // (slipCuts 'reference': the double slips' sections as the reference's, cut paths worked out from the slips (slipcuts.ts) beside the design's own)
  // (they are cut clear of the moving parts themselves (each moving blade as it swings, its slider and arm: leverKeeps),
  // not of the points' whole span, and may go through a frog's V, as the reference's do: so the points are planned
  // first (the plan only: networkSplits, found again below))
  const slipOn = o.slipCuts === 'reference' && !!overlay.cutting;
  // (Cut where tracks join in trackwork: cuts worked out at the design's own joints, jointcuts.ts; checked as a slip's are, against the moving parts themselves)
  const jointOn = !!o.jointCuts && inLengths && !!overlay.cutting;
  let net: ReturnType<typeof networkSplits> | undefined;
  const netOf = () => {
    editChecks(items, tw, routes, sol.checkRails);
    // (only the plan's trackwork wanted: where the levers are, none of the points' parts built)
    return opts.planOnly ? cached(`netplan:${netKey}`, () => networkSplits(scad, routes, sol, tp, toeShift, throwEdit, true, true))
      : cached(`netsplits:${netKey}`, () => networkSplits(scad, routes, sol, tp, toeShift, throwEdit, true));
  };
  if ((slipOn || jointOn) && network) { net = netOf(); overlay.cutting!.no.moving = net.levers.flatMap((sp) => leverKeeps(track.c.railOffset, sp.frame, sp.set, true).map((k): [number, number, number] => [k[0], k[1], k[2] ?? 6])); }
  const slipPaths = slipOn ? slipCutPaths(routes, sol, [gridPose[0] / 8, gridPose[1] / 8, gridPose[2]],
    track.c.railOffset, overlay.cutting!.no, (design.expert?.cutPaths ?? []).map((p) => gridPath([gridPose[0] / 8, gridPose[1] / 8, gridPose[2]], p.pts))) : [];
  const cutPaths = overlay.cutting && designPaths(slipPaths.length ? { ...design, expert: { ...design.expert, cutPaths: [...(design.expert?.cutPaths ?? []), ...slipPaths] } } : design, gridPose, routes, track.c.railOffset, overlay.cutting.no, !!o.pathSquare, new Set(slipPaths.filter((q) => q.slip).map((q) => q.id)));
  if (cutPaths && !inLengths) bedWarnings.add('the cut paths are made only with Long track cut into: Track pieces');
  const jointRoutes = jointOn ? toRoutes(design).filter((rt, i) => rt.segments.length > 0 && !isMono(design.routes[i])) : [];
  const jointHalves = jointRoutes.map((rt) => cut.bandHalf0 + ((rt.gauge ?? track.c.trackGauge) - track.c.trackGauge) / 2);
  const jointCutList = jointOn ? (() => {
    const drs = jointRoutes;
    const tr = { routes, railG: track.c.railOffset, no: overlay.cutting!.no, slip: true, free: true };
    // (a cut at a toe is that piece's own end, as where points are drawn at a track's start: square across the track
    // there, 8 mm short of the blades themselves. Their keep-outs begin at the toe, round each blade's line to its tip:
    // those within a stud past the toe aren't in such a cut's way)
    const atToe = (P: Pose, m: [number, number, number]) => { const h = (P[2] * Math.PI) / 180, dx = m[0] - P[0], dy = m[1] - P[1], along = -Math.sin(h) * dx + Math.cos(h) * dy; return along > -1 && along < 8 && Math.abs(Math.cos(h) * dx + Math.sin(h) * dy) < cut.bandHalf0; };
    return jointCuts(drs, jointHalves)
      .filter((c) => !pathProblem(c.pts.map((q): [number, number] => [q[0] / 8, q[1] / 8]), [], c.toes ? { ...tr, no: { ...tr.no, moving: tr.no.moving?.filter((m) => !c.toes!.some((P) => atToe(P, m))) } } : tr));
  })() : [];
  // (on the plan from the start, as worked out (the plan alone wanted, the 3D view hidden: all that's said of them); which of them the build made, once it has: below)
  if (jointCutList.length) overlay.jointCuts = jointCutList.map((c) => ({ at: c.at, pts: c.pts, made: true }));
  const sleepered = o.sleepers === 'sleepers' && o.ballast === 'none';
  // (expert: the sleepers edited by hand that can't be made as they're asked for: said)
  // (the ballast printed apart: the track over it is on sleepers, its edits made there and in the seat)
  for (const wn of sleeperWarnings(design, alone ? { ...o, ballast: 'none' } : o)) bedWarnings.add(wn);
  for (const wn of railWarnings(design)) bedWarnings.add(wn);
  // (expert, stage 6: square rail ends asked for where they can't be: said, built with tongues there)
  for (const wn of squareWarnings(design, designJoints(design))) bedWarnings.add(wn);
  const labelOn = o.ballast !== 'none' && o.bottomStyle === 'float' && !!o.labelText?.trim();
  const b: PieceBuild = { w, scad, o, gaugeStuds: design.gaugeStuds, track, cut, prog, pieces: [], volume: 0, bedWarnings, overlay, job,
    ...(alone && { seatTol: o.trackFitTol ?? 0.2 }), ...(opts.beds && { beds: opts.beds }),
    ...(opts.trackKept && { trackKept: { ...opts.trackKept, key: JSON.stringify([opts.trackKept.joint, netKey, design.tables, handCuts, cutPaths?.cut, jointCutList]) } }),
    ...(design.expert?.free?.length && { free: freeSolids(scad, design.expert.free, o.sleeperWidthStuds ?? 2), bands: trackBands(scad, routes, track.c.sleeperLen), railLines: railLines(scad, routes, track.c.railOffset), railFeet: railLines(scad, routes, track.c.railOffset, FOOT_IN) }),
    labelOn, ...(o.ballast !== 'none' && o.bottomStyle === 'float' && design.expert?.labels?.length && { labels: design.expert.labels }), ...(opts.mark && { mark: opts.mark, markBoth: opts.markBoth }), num: { part: 0, sec: 0 }, alongTrack, gridPose, sleepered, bufs, grooveCuts, grooveKeeps, grooveEdits: tw.groove, dropInner, tables: design.tables ?? [], boughtSw: bought, trackRoutes: routes, ...(handCuts && { handCuts }), ...(cutPaths?.cut.length && inLengths && { cutPaths: cutPaths.cut }), ...(jointCutList.length > 0 && { jointCuts: jointCutList, jointGroups: { routes: jointRoutes, group: trackGroups(jointRoutes, jointHalves) } }) };
  if (network) {
    net ??= netOf();
    for (const sp of net.levers) lever(keyOf(sp.toe), sp.frame, sp.set);
  }
  const rest = network ? [] : pc.rest;
  const restSol = rest.length ? handChecks(rest, solve(rest, solverOpts), solverOpts.gauge / 2, solverOpts) : undefined;
  // (the track that's left, each stretch named for its route and which stretch of it (pieces.ts): the route's own id)
  if (restSol) editChecks(items, tw, rest, restSol.checkRails, (rt) => rt.id.replace(/:\d+$/, ''));
  if (!network) pc.switches.forEach((sw) => {
    sw.sets.forEach((_, k) => lever(keyOf(sw.setAts[k]), sw.pose, sw.plan.sets[k]));
    // its check rails, with the hand edits (keyed where they are in the design)
    const toWorld = (q: [number, number]) => poseToWorld(sw.pose, q);
    const cl = sw.plan.checkList, kept: typeof cl = [];
    for (const cr of cl) {
      const rt = sw.plan.routes[cr[0]], w2 = o.checkRailW / 2;
      const mid = toWorld(railPoint(rt, (cr[5] + cr[6]) / 2, cr[2] + w2)), key = keyOf(mid), e = tw.check?.[key] ?? {};
      if (e.off) { items.push({ kind: 'check', key, at: mid, pts: [], off: true, len: cr[6] - cr[5] }); continue; }
      const m: typeof cr = [cr[0], cr[1], cr[2] + cr[3] * (e.shift ?? 0), cr[3], cr[4], cr[5] - (e.d0 ?? 0), cr[6] + (e.d1 ?? 0)];
      const n2 = Math.max(2, Math.ceil(m[6] - m[5]));
      items.push({ kind: 'check', key, at: mid, len: m[6] - m[5], pts: Array.from({ length: n2 + 1 }, (_, k) => toWorld(railPoint(rt, m[5] + ((m[6] - m[5]) * k) / n2, m[2] + w2))) });
      kept.push(m);
    }
    cl.splice(0, cl.length, ...kept);
  });
  overlay.checkRails = items.filter((it) => it.kind === 'check' && !it.off).map((it) => it.pts);
  overlay.grooves = items.filter((it) => it.kind === 'groove').map((it) => it.pts);
  early?.(overlay);
  if (opts.planOnly) throw PLAN_ONLY;

  // (a piece built whole, the ballast alone: its seat with room for the bed the track over it keeps at its cuts)
  const overWhole = (rts: Route[]) => { const box = routesBox(rts, cut.bandHalf); return b.trackKept && (cut.bp || nearlyTooBig(o, box)) ? keptOver(b.trackKept.cuts(), box, []) : []; };
  if (net) {
    prog.steps = 3;
    prog.step(`Building the piece with its ${sol.splits.length} points`);
    // (expert, stage 5: a blade made longer by hand reaches on past where the points were worked out to end: no joint of
    // the app's in that, where its plate would lie over the next part's end connector)
    const longer = (sp: (typeof sol.splits)[number]) => { const t = railPoint(routes[sp.routes[0]], sp.merge ? sp.spans[0][1] : sp.spans[0][0], 0); return Math.max(0, ...(tw.points?.[keyOf(t)]?.bladeHeel ?? [0])); };
    const secSplits = sol.splits.some((sp) => longer(sp) > 0) ? sol.splits.map((sp) => { const x = longer(sp); return x > 0 ? { ...sp, spans: sp.spans.map(([a2, b2]) => (sp.merge ? [a2 - x - 16, b2] : [a2, b2 + x + 16]) as [number, number]) as typeof sp.spans } : sp; }) : sol.splits;
    if (inLengths) sectioned(b, 'track', routes, sol.checkRails, net.splits, secSplits, copt, netKey);
    else if (!tiled(b, 'track', routes, sol.checkRails, net.splits, copt)) {
      if (plan) throw PLANNED; // (built whole: nothing to share out)
      const kept = overWhole(routes), whole = cached(`net:${netKey}${kept.length ? JSON.stringify(kept) : ''}`, () => { const grips: [number, number][] = [], after: [number, number][] = []; return { body: seatRoom(b, networkBody(scad, routes, sol, copt, net.splits, grips, { cuts: grooveCuts, keeps: grooveKeeps, innerEnds: dropInner(routes), after, ...(kept.length > 0 && { bedAt: cutBeds(kept) }) }), routes, kept, after), grips, after }; }, true);
      overlay.grips.push(...whole.grips);
      if (layered) {
        // (prototype) in two layers: the lower one and the deck, each cut for the bed on its own
        const lids = net.splits.map((sp, n2) => ({ P: sp.frame, rects: lidRects(track, sol.splits[n2].routes.map((ri) => ({ ...routes[ri], start: toFrame(sp.frame, routes[ri].start) })), sp.set) }));
        const ls = cached(`lay:${netKey}`, () => layerSplit(scad, track, params, whole.body, lids, routePose(routes[0], 0)));
        addTrack(b, 'track', ls.lower, routes);
        // (each lid its own part)
        const lidParts = ls.deck.decompose().filter((m) => m.volume() > 20);
        lidParts.forEach((m, k) => add(b, `points${lidParts.length > 1 ? k + 1 : ''}-lid`, TRACK_COLOR, m, m));
      } else addTrack(b, 'track', whole.body, routes, undefined, sleepered ? (ls) => cached(`netcut:${netKey}:${JSON.stringify(ls)}`, () => networkBody(scad, routes, sol, copt, net.splits, [], { cuts: grooveCuts, keeps: grooveKeeps, innerEnds: dropInner(routes), bedAt: ls }), true) : undefined, whole.after);
    }
    if (opts.beds) throw BEDS_ONLY;
    if (plan) { boughtSwitches(b, bought, copt, gridPose); throw PLANNED; }
    // (each points set's moving parts baked, by what they're made from: an edit bakes only the ones it changes)
    for (const sp of net.splits) {
      const ms = cachedData(`mov:${sp.key}:${o.printBedX}x${o.printBedY}`, () => sp.moving.map((m) => {
        // (its break-out supports apart, as a switch's own parts': the sprung blades' spring pockets')
        const { positions, supports } = viewOf(w, m.world);
        // (its file turned to lie within the bed, a part that fits it only on the slant: long blades on a small bed)
        const turn = cut.turnOf(m.local);
        return { positions, supports, stl: stlBytes(printed(w, m.local).getMesh(), true, turn), volume: m.local.volume() + (supportsOf(m.local)?.volume() ?? 0), turn };
      }));
      sp.moving.forEach((m, k) => { b.pieces.push({ name: m.name, color: m.color, positions: ms[k].positions.slice(), stl: ms[k].stl.slice(), ...(ms[k].supports && { supports: ms[k].supports!.slice() }), ...(m.turn && { turn: m.turn }), ...(m.slide && { slide: m.slide }), ...(m.hinge && { hinge: m.hinge }), ...(ms[k].turn && { bedTurn: ms[k].turn }), set: keyOf(sp.toe) }); b.volume += ms[k].volume; });
    }
    pc = { switches: [], rest: [], warnings: [...net.warnings] };

  }
  if (restSol) {
    prog.step('Building the track');
    const restKey = JSON.stringify({ rest, copt, solverOpts, tw, gridPose });
    const whole = () => { const kept = overWhole(rest); return cached(`cx:${restKey}${kept.length ? JSON.stringify(kept) : ''}`, () => { const grips: [number, number][] = []; return { m: seatRoom(b, crossingPiece(scad, rest, copt, restSol, grips, { cuts: grooveCuts, keeps: grooveKeeps, innerEnds: dropInner(rest), gridPose, ...(kept.length > 0 && { bedAt: cutBeds(kept) }) }), rest, kept), grips }; }, true); };
    if (inLengths) sectioned(b, 'track', rest, restSol.checkRails, [], [], copt, restKey);
    else if (pc.rest.length > 1 && tiled(b, 'track', rest, restSol.checkRails, [], copt)) { /* built in tiles */ }
    else if (plan) throw PLANNED;
    // (cut at the baseplate edges: there, as addTrack cuts it, however long; the equal lengths below took no notice of them)
    else if (pc.rest.length > 1 || cut.bp || cut.fitsBed(whole().m)) {
      overlay.grips.push(...whole().grips);
      addTrack(b, 'track', whole().m, rest, sizeOf(rest), sleepered ? (ls) => cached(`cxcut:${restKey}:${JSON.stringify(ls)}`, () => crossingPiece(scad, rest, copt, restSol, [], { cuts: grooveCuts, keeps: grooveKeeps, innerEnds: dropInner(rest), bedAt: ls, gridPose }), true) : undefined);
    } else if (!opts.beds) {
      // A plain track longer than the bed: in equal lengths, joined like
      // LEGO track pieces (rail-end tongues, peg and clip), each fitting it.
      const rt = pc.rest[0], L = routeLength(rt);
      for (let n = 2; n <= 20; n++) {
        // (cut on whole studs from its start, each length's underside and studs on one grid, the design's: lengths of
        // L / n each were off it, their tubes beside the baseplate's studs)
        const at = (k: number) => (k === n ? L : Math.round((L * k) / n / 8) * 8);
        const subs = Array.from({ length: n }, (_, k) => subRoute(rt, at(k), at(k + 1)));
        // (lengths whose sleepers' ends alone are over the bed aren't built to find that out: on a bed narrower than
        // the track every count up to 20 was built in turn, 209 pieces for the 20 kept: a 64-stud straight on a 40 x 40
        // bed took 21 s)
        const over = (sub: Route) => {
          const Ls = routeLength(sub), hw = sleeperLenOf(sub, track.c.sleeperLen) / 2 - 0.5, pts: [number, number][] = [];
          for (let k = 0, m = Math.max(1, Math.ceil(Ls / 4)); k <= m; k++) for (const off of [-hw, hw]) pts.push(railPoint(sub, (Ls * k) / m, off));
          return !bedFit(pts, o.printBedX, o.printBedY).fits;
        };
        if (n < 20 && subs.some(over)) continue;
        // (expert: a length's gaps, frogs kept and check rails added by hand, as the whole track's; its key has them, by its route's hand edits)
        const mineOf = (ms: Man[], sub: Route) => { const bx = routesBox([sub], track.c.sleeperLen); return ms.filter((m) => { const bb = m.boundingBox(); return bb.max[0] >= bx[0] && bb.min[0] <= bx[2] && bb.max[1] >= bx[1] && bb.min[1] <= bx[3]; }); };
        const handOf = (sub: Route) => { const cs = mineOf(grooveCuts, sub), ks = mineOf(grooveKeeps, sub); return { ...(cs.length && { cuts: cs }), ...(ks.length && { keeps: ks }) }; };
        const solOf = (sub: Route) => (sub.hand?.checks?.length ? handChecks([sub], solve([sub], solverOpts), solverOpts.gauge / 2, solverOpts) : undefined);
        const bits = subs.map((sub) => cached(`cx1:${JSON.stringify({ sub, copt, gridPose })}`, () => crossingPiece(scad, [sub], copt, solOf(sub), undefined, { gridPose, ...(sub.hand && handOf(sub)) }), true));
        // (still over the bed in 20 lengths: it's the track's width that doesn't fit; said, not left to be found on the printer)
        if (n === 20 && !bits.every(cut.fitsBed)) bedWarnings.add(`the track doesn't fit the ${o.printBedX} x ${o.printBedY} print bed however short it's cut: the bed is narrower than the track`);
        if (bits.every(cut.fitsBed) || n === 20) { bits.forEach((m, k) => { const lm = labelled(b, m, [subs[k]], sizeOf([subs[k]]), `${k + 1}`); add(b, `track${k + 1}`, TRACK_COLOR, lm, lm); }); break; }
      }
    }
  }
  if (opts.beds) throw BEDS_ONLY;
  if (plan) { boughtSwitches(b, bought, copt, gridPose); throw PLANNED; }
  buildSwitches(b, pc.switches, routes, params, layered);
  boughtSwitches(b, bought, copt, gridPose);
  dropInBaseA(b, bought);
  twoEndedParts(b, bought);
  // (the cut paths that weren't made: said, with why and where; and listed for the plan, which draws them red)
  if (cutPaths && inLengths) {
    const WHY = { edge: 'it ends inside a part (carry it on to the edge of the part, or to another cut)', sliver: 'it leaves a sliver (move it 1 stud)', two: 'it leaves a part in two (the cut must run from edge to edge)' };
    const not = [...cutPaths.refused.map((r) => ({ id: r.id, at: r.at, why: r.why })),
      ...cutPaths.cut.flatMap((hp) => { const pd = b.pathsDone?.get(hp.id), mid = hp.pts[Math.floor((hp.pts.length - 1) / 2)]; return pd?.made ? [] : [{ id: hp.id, at: (pd?.at ?? mid).map((v) => v / 8) as [number, number], why: pd?.why ? WHY[pd.why] : 'it cuts no printed track (draw it across a part, from edge to edge)' }]; })];
    for (const n of not) bedWarnings.add(`the cut path at ${+n.at[0].toFixed(1)}, ${+n.at[1].toFixed(1)} (studs) isn't made: ${n.why.charAt(0).toLowerCase()}${n.why.slice(1)}`);
    if (not.length) overlay.pathsNot = not.map(({ id, why }) => ({ id, why }));
  }
  if (b.jointCuts) overlay.jointCuts = b.jointCuts.map((c) => ({ at: c.at, pts: c.pts, made: !!b.jointsDone?.get(c.id) }));
  const pieces = b.pieces;
  const all = pieces.flatMap((p) => [p.positions]);
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const ps of all) for (let i = 0; i < ps.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], ps[i + k]); mx[k] = Math.max(mx[k], ps[i + k]); }
  // (and every warning that says where, "at x, y (studs)", ringed there)
  for (const wn of [...forceWarnings, ...bankWarnings, ...pc.warnings, ...bedWarnings]) {
    const m = /at (-?\d+(?:\.\d+)?), (-?\d+(?:\.\d+)?) \(studs\)/.exec(wn);
    if (!m) continue;
    const at: [number, number] = [Number(m[1]) * 8, Number(m[2]) * 8];
    if (!overlay.issues.some((q) => Math.hypot(q.at[0] - at[0], q.at[1] - at[1]) < 64)) overlay.issues.push({ at, r: 48, text: wn });
  }
  const info = {
    ms: performance.now() - t0, volume: b.volume,
    size: [0, 1, 2].map((k) => mx[k] - mn[k]),
    crossings: sol.crossings.length, checkRails: sol.checkRails.length, splits: sol.splits.length,
    // (points sets, as the parts are: a three-way's one set is one switch, however many pairs of its routes part there)
    switches: network ? (net ? new Set(net.splits.map((sp) => sp.src)).size : sol.splits.length) : pc.switches.length, pieces: pieces.length,
    // (the printed parts that fit the bed only on the slant: their files are turned to lie so)
    turned: pieces.filter((p) => p.bedTurn && !p.lego).length, warnings: [...forceWarnings, ...bankWarnings, ...pc.warnings, ...bedWarnings],
  };
  return { overlay, pieces, info, met: design };
}

const num2 = (v: number) => String(Math.round(v * 100) / 100);
/** A plain piece's size, for its label (straight.scad's S16, curves.scad's R40 with its angle): a crossing's angle; else undefined. */
export function sizeOf(rts: Route[]): string | undefined {
  if (rts.length === 1) return rts[0].segments.map((sg) => (sg.kind === 'straight' ? `S${num2(sg.length / 8)}` : `R${num2(sg.radius / 8)} ${num2(Math.abs(sg.angle))}°`)).join(' ') || undefined;
  if (rts.length === 2 && rts.every((rt) => rt.segments.every((sg) => sg.kind === 'straight'))) {
    const a = (((rts[0].start[2] - rts[1].start[2]) % 180) + 180) % 180;
    return `X ${num2(Math.min(a, 180 - a))}°`;
  }
  return undefined;
}
/** A switch's size, for its label (switch.scad's "LEFT R40 22.5°"): its kind, the branch's radius and how far it turns off. */
export function switchSize(rts: Route[]): string | undefined {
  // (how far a route turns off: by where it ends; and one that ends the way it began, a branch that curves back to run beside
  // the straight (a yard's), the most it turned on the way. By its end alone no route turned there, the straight was taken
  // for the branch, and there's no curve in it to read a radius from: the build stopped)
  const turn = (rt: Route) => {
    const end = ((((routePose(rt, routeLength(rt))[2] - rt.start[2]) % 360) + 540) % 360) - 180;
    if (Math.abs(end) > 0.5) return end;
    let h = 0, most = 0;
    for (const sg of rt.segments) if (sg.kind === 'arc') { h += sg.angle; if (Math.abs(h) > Math.abs(most)) most = h; }
    return most;
  };
  const arcs = rts.map((rt) => rt.segments.find((sg) => sg.kind === 'arc')).filter((sg): sg is Extract<Route['segments'][number], { kind: 'arc' }> => !!sg);
  if (!arcs.length) return undefined;
  const ts = rts.map(turn), branch = rts[ts.reduce((bi, t, k) => (Math.abs(t) > Math.abs(ts[bi]) ? k : bi), 0)];
  const arc = branch.segments.find((sg) => sg.kind === 'arc') as Extract<Route['segments'][number], { kind: 'arc' }>, ang = Math.abs(turn(branch));
  const kind = rts.length > 2 ? '3-WAY' : ts.every((t) => Math.abs(t) > 0.5) && ts[0] * ts[1] < 0 ? 'WYE' : turn(branch) > 0 ? 'LEFT' : 'RIGHT';
  return `${kind} R${num2(arc.radius / 8)} ${num2(ang)}°`;
}
