// The track-only switch base (switch.scad's switch_base() with
// generate_ballast = false), ported module by module: stock and crossing
// rails with the frog's flangeways, check rails, the points bed with its
// pockets and blade slots, long turnout ties and each route's own sleepers,
// the end connectors, the throw arm with the lever's ears, the throw
// channel, the underside (a LEGO plate's: hollow, with anti-stud tubes) and the breakaway supports.
//
// Units: mm and degrees, switch.scad's frame (the routes start at the origin
// heading +y). Routes are right to left, as switch.scad's `routes`.
import { bodyCount } from '../geom/kernel';
import type { Pose, Pt, Route } from '../route/route';
import { poseToWorld, railOffsetOf, railPoint, routeLat, routeLength, routePose, routeSOf, segStarts, worldToPose } from '../route/route';
import { M, R, T, type CS, type Man, type Scad, type Vec2, type Vec3 } from '../geom/scad';
import { sweepRoute } from '../geom/sweep';
import { rectFits } from '../geom/bedfit';
import { ANTISTUD_FIT, BOTTOM_WALL, connectorKeep, connectorUnderside, type Grip, hollowGrid, TUBE_ID, TUBE_OD } from '../geom/underside';
import { DEFAULTS as TRACK_DEFAULTS, scadParity, PLATE_H, RAIL_PROFILE, STUD, tongueLeans, Track } from '../geom/track';
import { couplerSupports, trackSeat } from '../geom/extras';
import { StudPlaces } from '../geom/studs';
import { rowGaps, studGap } from '../geom/studpitch';
import { support } from '../geom/supports';
import { type P2, SNAP, snapGeo, type SnapGeo, snapHalf } from './snap';
import { BT_TAB, SPRUNG_SLIDER, type FdbBladeLayout, sprungLow, squareGrid, HEAD_HW, type Notch, pointsSet, type PointsSetValues, STAND, SWITCH_DEFAULTS, type SwitchParams, switchGlobals } from './context';

export interface BaseParams extends SwitchParams {
  flangeway: number;        // 3
  flangewayDepth: number;   // 3
  checkRailLen: number;     // 30
  checkRailW: number;       // 1
  checkRailFlare: number;   // 1.5
  printBedX: number;        // 256
  printBedY: number;        // 256
  /** Underside (switch.scad's stud_grip): 'edges' = hollow with anti-stud tubes, 'all' = a tube at every corner between four studs, 'cells' = a square cell for each stud, the rest solid (underside.ts cellGrid). */
  studGrip: Grip;
  /** (track alone) The underside lined up with the baseplate's stud grid (the switch's own frame), or with the track (its end connectors on their own ends' frames). */
  undersideGrid?: 'baseplate' | 'track';
  /**
   * The points as one part (both blades on a heel bar, one pivot: switch.scad's)
   * or two (each blade on its own pivot with its own spring, as the plate-style).
   */
  pointsPieces: 1 | 2;
  /** Which side every switch's lever goes: auto (the main route's side), or left / right. */
  throwSide?: 'auto' | 'left' | 'right';
}

/** switch.scad's defaults (its points on tines: the app's own defaults, design.ts OPTION_DEFAULTS, are the plate-style's). */
export const BASE_DEFAULTS: BaseParams = {
  ...SWITCH_DEFAULTS,
  flangeway: 3, flangewayDepth: 3, checkRailLen: 30, checkRailW: 1, checkRailFlare: 1.5,
  printBedX: 256, printBedY: 256, studGrip: 'edges', pointsPieces: 1,
};

/**
 * A points set: [right-hand route, left-hand route, toe (arc length), throw
 * side or undefined, and for a true three-way the straight route between
 * them]. A true three-way has one blade each side, both on the straight
 * route's rails, on one slider with three positions (the plate-style 2-04-043).
 * Then this set's own lever settings (moved by hand in the editor), over
 * the switch's. Last, for a three-way with a lever to each blade (as the
 * reference's, threeLevers): the one blade this set works (0: the left one,
 * its lever on the left; 1: the right one, on the right), on a slider of its
 * own with two positions; the three-way is then two such sets at one toe.
 */
export type SetSpec = [number, number, number, number?, number?, SetOver?, (0 | 1)?];
/** (expert, stage 5) Where blade b's heel is (mm along its route): its own, lengthened by hand (PointsSetValues.heels), else the set's. */
export const heelOf = (v: { sHeel: number; heels?: [number, number] }, b: number) => v.heels?.[b] ?? v.sHeel;
export interface SetOver { leverOffset?: number; springLength?: number; throwShift?: number; heelShift?: number; /** (expert, stage 5) each blade lengthened on its own (mm): SwitchParams.bladeHeel */ bladeHeel?: [number, number]; /** (blades on top) the lever in a housing at a corner, mm along the points (SwitchParams leverAt) */ leverAt?: number;
  /** (a single-point switch) which route's blade moves: the more curved one's (default), or the straighter one's, the curved route's rail fixed */
  single?: 'curved' | 'straight' }

// Two-piece points (and a three-way's): each blade's pivot level with its
// heel, so no part of the blade swings out past it into the stock rail, and
// far enough inside the rail line for its disc to clear the fixed rail's
// foot that carries on from the heel.
/** (mm3) A body of the base smaller than this, not one with the rest, is a loose bit: left out (base). */
const LOOSE_BIT = 600;
/** How far before the toe a blade's cut starts for a route that starts there, and after it for one that runs through (mech bladeRails, toeCut), mm. */
const TOE_BACK = 0.05;
export const DISC2_R = 4.5;
const pivotIn = (c: number) => 3.9 + c + DISC2_R + 0.2;

const rad = (d: number) => (d * Math.PI) / 180;
const sind = (d: number) => Math.sin(rad(d)), cosd = (d: number) => Math.cos(rad(d));
const sOf = (rt: Route, p: Pt) => routeSOf(rt, p, 0, -1, 26);
const norm = (v: Pt) => Math.hypot(v[0], v[1]);
const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
const mul = (a: Pt, k: number): Pt => [a[0] * k, a[1] * k];
const rotAbout = (pt: Pt, c: Pt, ang: number): Pt => [
  c[0] + (pt[0] - c[0]) * cosd(ang) - (pt[1] - c[1]) * sind(ang),
  c[1] + (pt[0] - c[0]) * sind(ang) + (pt[1] - c[1]) * cosd(ang),
];
/** rail_cross: where the rail at offset o crosses y = yc (bisection on arc length): [x, heading]. */
function railCross(rt: Route, o: number, yc: number): [number, number] {
  let lo = 0, hi = routeLength(rt);
  for (let n = 40; n > 0; n--) {
    const mid = (lo + hi) / 2;
    if (railPoint(rt, mid, o)[1] < yc) lo = mid; else hi = mid;
  }
  const mid = (lo + hi) / 2;
  return [railPoint(rt, mid, o)[0], routePose(rt, mid)[2]];
}
/** p in a pose's frame: [offset right of it, distance ahead of it] (local_of). */
const localOf = worldToPose;
/** OpenSCAD's round(): halves away from zero (Math.round takes -0.5 to 0). */
const roundScad = (x: number) => Math.sign(x) * Math.round(Math.abs(x));
/** OpenSCAD's fragment count for a radius with $fn = 0, $fa = 12, $fs = 2. */
const frags = (r: number) => Math.ceil(Math.max(Math.min(360 / 12, (r * 2 * Math.PI) / 2), 5));

// ---------- the plate-style blades: where their pins and posts go ----------
// (the plate's sizes; see switchGeometry's plate-style section)
const FDB = { plateT: 1.6, plateW: 10, pivotIn: 7, pinD: 4, discR: 5, postD: 2.2, rodW: 4 };
/** The slider's width (mm): its lever's as wide, with the clearance (network.ts: what a lever takes up). */
export const FDB_ROD_W = FDB.rodW;
/**
 * the sprung blades (bladeStyle 'sprung'): the plate 3 mm
 * thick with a flat, closed top, turning on a LEGO stud (a blind hole
 * underneath); the spring two beams in a pocket underneath, rooted at its heel
 * end, the slider's post between their free ends; either side of them solid
 * supports for the pocket's roof while printing, 0.2 under it and a slit off
 * the beams, broken out after. The pocket kept wall (1.2: three lines of a
 * 0.4 nozzle) in from the plate's edges, where it's cut clear of other track
 * too. (The plate's width counts from the blade's inner face: 15.9 in all, as theirs.) The bed is at the sleepers' top: on
 * ballast as always, on track alone lowered to it, the slider then in a
 * groove through the bed between the underside's stud rows (SPRUNG_SLIDER).
 */
const SPRUNG = { plateT: 3.0, plateW: 13.4, holeD: 4.85, holeDepth: 2.2, pocketH: 1.8, beamW: 1.2, beamH: 1.4, supportGap: 0.2, slit: 0.3, root: 34.5, past: 4, wall: 1.2 };
/**
 * (sprung blades) The lip that holds the plate's front down, as the
 * reference switch's: a wall across the track just past the plate's front
 * end, standing on the bed and leaning back over the plate at 45 degrees,
 * its underside pointClearance off the plate's front, which is bevelled to
 * match (45 degrees, from run back along the top down to end above its
 * bottom). Its top below the plate's top, under a wheel's flange. The blade
 * goes in tilted, its front under the lip, then down onto its stud.
 * (run and end: the bevel; thick: the wall along the track; below: its top under the plate's top)
 */
const LIP = { run: 2.4, end: 0.6, thick: 2.0, below: 0.2 };
/**
 * (sprung blades on track alone, at an angle to the stud grid: sprungThin) The slider can't lie between the
 * baseplate's stud rows there, so it's the shallow one over them (SHALLOW_SLIDER), the bed 3.9 up, 0.7 higher. The
 * plate is thinner by as much, 2.3, its top where the reference's is (3.1 under the rail's top, at the wheels'
 * flanges): its roof 1.0, the pocket 1.3 with beams 1.0 tall (the reference's 1.4: the spring softer by a third), its
 * stud's hole 1.5 deep on a stud 1.2 tall. Its front's bevel and lip to suit.
 */
const SPRUNG_THIN = { plateT: 2.3, holeDepth: 1.5, pocketH: 1.3, beamH: 1.0, studH: 1.2 }, LIP_THIN = { run: 1.7, end: 0.6, thick: 2.0, below: 0.2 };
/**
 * (sprung blades, bladeRelief) A relief for the wheels' flanges in the plate's top: LEGO's flanges hang 3.2 to 3.45 under
 * the rail's top (context.ts SHALLOW_SLIDER), and the plate's flat top is 3.1 under it, so a flange can rub it by up to
 * 0.35. A groove depth deep along where a flange runs over the plate with the blade closed (just inside the blade's own
 * rail; on a three-way the far branch's too, which crosses the plate), w wide from the rail's face (a flange's 1.5 and the
 * wheels' play), its floor 3.5 under the rail's top. Not where it would leave less than roof of plate over the spring's
 * pocket (the thinner plates' pocket: there the plate's top stays; the full plate's roof is 1.2, 0.8 left), or less than
 * cap over the stud's hole (a three-way's far branch's flange passes over it: 0.8 there, 0.4 left, two layers bridging
 * the hole's 4.85, with nothing on it: the plate lies on the bed round the stud).
 */
const RELIEF = { depth: 0.4, w: 2.4, roof: 0.8, cap: 0.4 };
type Sprungish = { bladeStyle?: string; generateBallast?: boolean; mechStyle?: string; sprungThin?: boolean };
/** The sprung blades' sizes: the reference's, or the thinner plate's. */
const sprungOf = (p: Sprungish) => (p.sprungThin ? { ...SPRUNG, ...SPRUNG_THIN } : { ...SPRUNG, studH: undefined as number | undefined });
/**
 * (rigid blades with the front lip, bladeLip 'front') The same lip over their
 * 1.6 plate. The front holds where the lip's underside reaches over the
 * bevel, in plan: run - below - c * sqrt 2 (the gap's c, across the 45 degree
 * faces), less up to 0.3 more where the lip clears the front as it swings
 * (its ends move along the track a little about the pin); that must be more
 * than the plate's play back along its pin (c), or the plate slides back from
 * under it. The sprung's sizes leave 1.78 (c 0.3). Here a run of 1.0 (end 0.6,
 * below 0.2) would leave 0.38, under the play once swung; so the bevel 1.4
 * back, its end 0.2 (one layer), the lip's top 0.1 under the plate's top (on
 * a 0.2 layer where the plate's top isn't): 0.88, 0.58 past the play, and
 * still 0.28 at the lip's ends. (No flange near it: wheels already pass over
 * the plate's top.) With it the pin is plain (a snap lip would catch as the
 * blade goes in tilted, as the sprung), 0.4 over the plate.
 * (Not on ballast with the simple blades: switchPlan's lipOff.)
 */
const LIP_RIGID = { run: 1.4, end: 0.2, thick: 2.0, below: 0.1 };
/** sprung blades. */
const fdbSprung = (p: { bladeStyle?: string; generateBallast?: boolean; mechStyle?: string }) => p.bladeStyle === 'sprung' && p.mechStyle === 'plates';
/** A lip over the blades' fronts: the sprung blades', or the rigid ones' with bladeLip 'front' (where other track leaves room: FdbBladeLayout's lip). */
const fdbLipOn = (p: { bladeStyle?: string; mechStyle?: string; bladeLip?: string }) => p.mechStyle === 'plates' && (p.bladeStyle === 'sprung' || p.bladeLip === 'front');
/** The lip's and the plate front's bevel's sizes, for the plate's thickness. */
const lipOf = (p: Sprungish) => (fdbSprung(p) ? (p.sprungThin ? LIP_THIN : LIP) : LIP_RIGID);
/** The plate's thickness. */
const fdbPlateT = (p: Sprungish) => (fdbSprung(p) ? sprungOf(p).plateT : FDB.plateT);
/** (sprung blades) The beams' gap (the post between them) and how far each side the pocket reaches from the post. */
const sprungGap = () => FDB.postD + 0.1;
const sprungHalf = (give: number) => sprungGap() / 2 + SPRUNG.beamW + give + 0.6;
/** (sprung blades) How far the pocket must reach at least each side of the post, out (toward the blade's rail) and in: the
 * beams, and room past them to give. The post stays where it is on the plate as it swings; closed, the slider goes on by
 * the preload, pressing the outer beam out by that. The inner beam only pushes the blade open, free: 0.6 past it. */
const sprungNeed = (pre: number) => ({ out: sprungHalf(pre), in: sprungHalf(0) });
/** (sprung blades) The spring's length, kept short of the stud's hole with 3 mm of plate between (a short blade's: a long one's doesn't come near it). */
const sprungRoot = (root: number, f: { pivot: Pt; post: Pt }) => Math.min(root, Math.hypot(f.pivot[0] - f.post[0], f.pivot[1] - f.post[1]) - SPRUNG.holeD / 2 - 3);
/** How much plate there must be round the pin's hole and round the post's (rigid blades) (mm). */
const FDB_RIM = 2;
/**
 * A dual-gauge route's third rail at s along it, if it runs there (extrarails.ts: marked clear there, clearDual): how far
 * to the right of the route's middle it is (mm). Undefined: no third rail there.
 */
export function thirdRailAt(rt: Route, s: number, gaugeStuds: number): number | undefined {
  const x = rt.extra;
  // (centred, the narrow gauge's two rails never run through points: extrarails.ts)
  if (!x?.dual || !(x.dualStuds < gaugeStuds) || !x.clearDual || x.dualShared === 'centre') return undefined;
  const dir = x.to >= x.from ? 1 : -1, d = x.from + dir * s;
  if (!x.clearDual.some(([a, b]) => a <= d && d <= b)) return undefined;
  return (x.dualShared === 'right' ? 1 : -1) * dir * (((gaugeStuds + 1) * STUD) / 2 - (x.dualStuds + 1) * STUD);
}
/** A true three-way's routes (straight, left, right) and half its one slider's travel; own: a lever to each blade instead (SetSpec's blade), each set one blade's. */
interface ThreeWay { S: Route; L: Route; R: Route; half: number; own?: boolean }
type SetLike = PointsSetValues & { three?: ThreeWay };
/**
 * (throwBt) Where BrickTracks' stand's eyes are, the slider at rest: each side's, in the sleeper end's middle row by the
 * stock rail, on the first stud column clear of the rail's foot (as their R104 base "A": the stand's first column of
 * studs over it, its two outer rows on the sleeper end's studs). A three-way's blade's, on a slider of its own: on its
 * blade's side only (the other side is the other blade's: a stand each side).
 */
function btEyes(v: SetLike, G: number): Pt[] {
  return ([-1, 1] as const).filter((d) => !v.three?.own || d === (v.fixed === 0 ? 1 : -1)).map((d) => {
    const rt = d > 0 ? v.ra : v.rb, x = railPoint(rt, routeSOf(rt, [0, v.throwY]), d * G)[0];
    return [d * (Math.ceil((d * x + 3.9 + 0.5 - 4) / STUD - 1e-6) * STUD + 4), v.throwY];
  });
}
/**
 * How far the slider goes on past where a closed blade's spring is pressed by the preload (mm): a three-way's on one slider,
 * as far as from its middle (both blades closed: the straight route) to an end (one open: its branch). The closed blade
 * stays shut, its spring taking that up. Else none.
 */
const goesOn = (v: { three?: { own?: boolean }; fdbTravel: number }) => (v.three && !v.three.own ? v.fdbTravel : 0);
/** A blade plate's width. */
const fdbPlateW = (p: BaseParams) => (fdbSprung(p) ? SPRUNG.plateW : FDB.plateW);
/** (rigid blades) The post's hole: how far the plate reaches round it, past the post's teardrop (1.2 of wall: three lines of a 0.4 nozzle). */
const rigidHole = (c: number) => (FDB.postD / 2) * Math.SQRT2 + c;
/** The rail's half-width (its section's widest) between heights z0 and z1. */
function railHalfW(z0: number, z1: number) {
  const P = RAIL_PROFILE.map(([x, y]) => [x, y + PLATE_H]);
  let m = 0;
  P.forEach(([ax, ay], i) => {
    const [bx, by] = P[(i + 1) % P.length], lo = Math.max(z0, Math.min(ay, by)), hi = Math.min(z1, Math.max(ay, by));
    if (lo > hi) return;
    const xAt = (z: number) => (ay === by ? Math.max(Math.abs(ax), Math.abs(bx)) : Math.abs(ax + ((bx - ax) * (z - ay)) / (by - ay)));
    m = Math.max(m, xAt(lo), xAt(hi));
  });
  return m;
}
const unit = (v: Pt): Pt => mul(v, 1 / norm(v));
/** Where each slider post is as modelled (blade 0 closed, pressed by the preload): the moving blades', or all: where both would be. */
function fdbPostsOf(v: SetLike, p: BaseParams, all = false): Pt[] {
  return v.fdb!.flatMap((f, b) => { const q = rotAbout(f.post, f.pivot, f.open); return all || b !== v.fixed ? [[q[0] - (b === 0 ? p.springPreload + goesOn(v) : 0), q[1]] as Pt] : []; });
}
/** (the slider in two parts) the pegs' size, how far the posts' piece reaches past a post, its least length, the pegs' offset across the bar (their teardrop's tip toward -y) */
const SPLIT = { pegD: 1.4, past: 0.4, minLen: 6, pegY: 0.2 };
/**
 * (blades on top, the throw arm under other track: network.ts moves a boxed-in
 * lever out past it) The slider in two parts, so nothing of it need pass under
 * that track but a plain bar in a closed tunnel. The bar, with the fork, goes in
 * first, from the lever's end as the whole slider does; its end under the posts
 * is a tongue half its height. Then a short piece carrying the posts drops in
 * from above at the points, through an opening there only, onto the tongue,
 * pegged down into it. Where they are, along the slider (x, the set's frame):
 * the piece [a, b]; the opening [o0, o1] (the piece over its travel, and the
 * clearance), its half-width hw; the posts.
 */
function fdbSplit(v: SetLike, p: BaseParams) {
  const c = p.pointClearance, rodW = sprungLow(p) ? SPRUNG_SLIDER.rodW : FDB.rodW, posts = fdbPostsOf(v, p);
  // (Peco's spring's post, between where both blades' would be, on it too)
  const oc = p.throwAction === 'overcentre' && !v.three && !v.stand && ocFits(p) ? fdbPostsOf(v, p, true) : [];
  // (and the snap clamp's)
  const xs = [...posts, ...(oc.length ? [[(oc[0][0] + oc[1][0]) / 2, 0] as Pt] : []), ...(v.snap ? [[v.snap.kx, 0] as Pt] : [])].map((q) => q[0]), r = FDB.postD / 2 + SPLIT.past;
  let a = Math.min(...xs) - r, b = Math.max(...xs) + r;
  // (long enough to handle; longer away from the lever, the stock rail being on its side)
  if (b - a < SPLIT.minLen) { if (v.throwDir > 0) a = b - SPLIT.minLen; else b = a + SPLIT.minLen; }
  return { a, b, o0: a - c, o1: b + v.leverTravel + c, hw: rodW / 2 + c, posts, rodW };
}
/**
 * Each of a set's plate-style blades laid out: its pin 7 in from its rail at the
 * heel, the slider's post halfway across its plate, unless another route's
 * rail (rails: [route, offset, from arc length]) runs between the set's stock
 * rails, through where the plate goes as it swings. Then the plate is cut
 * clear of that rail (its width at the plate, the clearance and the blade's
 * whole swing; switchGeometry does the cut), and the pin and the post moved
 * so there's still FDB_RIM of plate round the pin's hole and round the
 * post's hole (sprung blades: the spring's pocket, under the plate's closed
 * top, its wall to the cut edge, the beams and their room inside): the
 * post first toward the blade's rail (the hole stays clear of the rail on
 * the plate), then the pin toward the rail (as near as its snap lip clears the rail on the
 * plate), then along toward the toe (a shorter plate: the blade's heel end
 * swings out a little past it as the blade opens, clear of the stock rail).
 * Where the other rail crosses the blade's own rail (as it swings), or no
 * place for the pin and the post keeps the plate whole, it's blocked: left
 * as it was (and said).
 */
function fdbLayout(v: SetLike, p: BaseParams, rails: [Route, number, number][], plates: Pt[][] = []): FdbBladeLayout[] {
  const g = switchGlobals(p), G = g.G, c = p.pointClearance, pre = p.springPreload;
  const z0 = g.bedTop + c, z1 = z0 + fdbPlateT(p), railTop = PLATE_H + 6.4, sprung = fdbSprung(p);
  const hw = railHalfW(z0, z1) + c, hwBar = railHalfW(z1, railTop) + c;
  const own = v.three ? [v.three.S, v.three.L, v.three.R] : [v.ra, v.rb];
  // (the other rails near the points, as runs of points 0.5 apart; not where one runs along one of the set's own rails)
  const y0 = v.toeY - 12, y1 = v.pointsEndY + 12, keep: Pt[][] = [];
  for (const [rt, o, s0] of rails) {
    let run: Pt[] = [];
    const L = routeLength(rt), flush = () => { if (run.length > 1) keep.push(run); run = []; };
    // (how far the rail goes at most for each mm of its track's middle: further out on a curve. A point well outside the
    // points' room has none of the ones after it inside till the rail's gone that far: passed over, not worked out. A
    // yard's every rail was walked from end to end for each place its levers were tried)
    const gain = rt.segments.reduce((m, sg) => (sg.kind === 'arc' ? Math.max(m, 1 + Math.abs(o) / sg.radius) : m), 1);
    for (let s = Math.max(0, s0); s <= L + 1e-9; s += 0.5) {
      const q = railPoint(rt, s, o), out = Math.max(y0 - q[1], q[1] - y1, Math.abs(q[0]) - (3 * G + 40));
      if (out > 1) { flush(); for (let k = Math.floor(out / (0.5 * gain)) - 1; k > 0; k--) s += 0.5; continue; }
      if (q[1] < y0 || q[1] > y1 || Math.abs(q[0]) > 3 * G + 40 || own.some((r) => [-G, G].some((oo) => Math.abs(routeLat(r, q) - oo) < 0.6))) { flush(); continue; }
      run.push(q);
    }
    flush();
  }
  // (other points' blade plates beside these (a slip's, the next set's): where they may be, swept over their swing and the
  // room shared out between them (network.ts); the plate cut clear of it by the clearance as of a rail, its edges as points
  // 0.5 apart, each its own half-width: c)
  const pp = plates.flatMap((ring) => ring.flatMap((q, k) => { const e = ring[(k + 1) % ring.length], n = Math.max(1, Math.ceil(norm(sub(e, q)) / 0.5)); return Array.from({ length: n }, (_, j) => add(q, mul(sub(e, q), j / n)) as Pt); }));
  // (round the plates: outside it, in none of them)
  const pbb = plates.flat().reduce((m, q) => [Math.min(m[0], q[0]), Math.min(m[1], q[1]), Math.max(m[2], q[0]), Math.max(m[3], q[1])], [Infinity, Infinity, -Infinity, -Infinity]);
  const fromPlate = new Set(pp), hwOf = (q: Pt) => (fromPlate.has(q) ? c : hw), inPlates = (q: Pt) => plates.length > 0 && q[0] >= pbb[0] && q[0] <= pbb[2] && q[1] >= pbb[1] && q[1] <= pbb[3] && windingIn(plates, q);
  const pts = [...keep.flat(), ...pp], plateW = fdbPlateW(p), postIn0 = plateW / 2 + HEAD_HW;
  // (the points by where they are, in squares CELL across: what's near a place looked for only in the squares round it.
  // A double slip's search for a place for each pin and post asks a hundred thousand times, of over a thousand points)
  const CELL = 4, grid = new Map<number, Pt[]>(), cellOf = (x: number, y: number) => Math.floor(x / CELL) * 65536 + Math.floor(y / CELL);
  for (const q of pts) { const k = cellOf(q[0], q[1]), at = grid.get(k); if (at) at.push(q); else grid.set(k, [q]); }
  /** Whether ok holds for every point within r of q0. */
  const nearEvery = (q0: Pt, r: number, ok: (q: Pt) => boolean) => {
    for (let i = Math.floor((q0[0] - r) / CELL); i <= Math.floor((q0[0] + r) / CELL); i++)
      for (let j = Math.floor((q0[1] - r) / CELL); j <= Math.floor((q0[1] + r) / CELL); j++) {
        const at = grid.get(i * 65536 + j);
        if (at) for (const q of at) if (norm(sub(q, q0)) < r && !ok(q)) return false;
      }
    return true;
  };
  return [0, 1].map((b) => blade(b));
  function blade(b: number): FdbBladeLayout {
    const rt = v.three ? v.three.S : b === 0 ? v.ra : v.rb, o = b === 0 ? -G : +G, side = b === 0 ? 1 : -1;
    const stockRt = v.three ? (b === 0 ? v.three.L : v.three.R) : b === 0 ? v.rb : v.ra;
    // (turning + opens blade 0 (its toe moves in, to +x), - blade 1; it goes from closed (0) to open (ang))
    const dir = b === 0 ? 1 : -1;
    const tip = railPoint(rt, v.sToe, o), sPost = sOf(rt, [0, v.throwY]);
    // (each pin's place and each post's worked out once: the search below asks for the same ones over and over)
    const pivots = new Map<number, Pt>(), postsAt = new Map<number, Pt>();
    const pivotOf = (shift: number, pin: number) => { const k = shift * 4096 + Math.round(pin * 64); let q = pivots.get(k); if (!q) { q = railPoint(rt, heelOf(v, b) - 4 - shift, o + side * pin); pivots.set(k, q); } return q; };
    const postOf = (postIn: number) => { const k = Math.round(postIn * 4096); let q = postsAt.get(k); if (!q) { q = railPoint(rt, sPost, o + side * postIn); postsAt.set(k, q); } return q; };
    const make = (shift: number, pin: number, postIn: number) => {
      const pivot = pivotOf(shift, pin), post = postOf(postIn);
      // (as it was; moved, the slider's travel (less the preload) at the post sets how far it swings)
      const ang = shift === 0 && pin === FDB.pivotIn ? (p.pointThrow / norm(sub(tip, pivot))) * (180 / Math.PI)
        : ((v.fdbTravel - pre) / Math.max(1, Math.abs(pivot[1] - post[1]))) * (180 / Math.PI);
      return { pivot, tip, ang, post, open: b === 0 ? 0 : -ang, pivotIn: pin, postIn, shift, keep, hw, ...(notches.length && { notches }), ...(plates.length && { plates }) };
    };
    const notches = v.notches?.[b] ?? [];
    let rootNow = SPRUNG.root;
    const f0 = make(0, FDB.pivotIn, postIn0);
    if (!pts.length) return f0;
    const angles = (f: { ang: number }) => Array.from({ length: 9 }, (_, k) => (dir * f.ang * k) / 8);
    // (the stock rail it closes on (the other route's, at the same offset), on past the pin: the blade's heel end swings out toward it)
    const stockBehind = (f: { pivot: Pt }) => { const out: Pt[] = []; for (let s = sOf(stockRt, f.pivot); s <= heelOf(v, b) + 6; s += 0.5) out.push(railPoint(stockRt, s, o)); return out; };
    // the blade's own rail (on the plate, toe to heel) clear of them as it swings
    // (the points near enough the blade's rail to matter: the same for each place tried, but the stock rail's behind the pin)
    const nearBar = (q: Pt) => Math.abs(routeLat(rt, q) - o) < HEAD_HW + hwBar + 12;
    const barPts = pts.filter((q) => !notches.some((nt) => norm(sub(q, nt.at)) < nt.reach)).filter(nearBar);
    const barOk = (f: ReturnType<typeof make>) => {
      const cand = [...barPts, ...stockBehind(f).filter(nearBar)];
      return angles(f).every((a) => cand.every((q) => {
        const q2 = rotAbout(q, f.pivot, -a);
        if (Math.abs(routeLat(rt, q2) - o) >= HEAD_HW + (fromPlate.has(q) ? c : hwBar)) return true;
        const sq = sOf(rt, q2);
        return sq < v.sToe || sq > heelOf(v, b) - c;
      }));
    };
    if (!barOk(f0)) return { ...f0, blocked: 'it crosses the blade' };
    // the post's hole (or the spring's pocket), along u from the post toward the pin and across it: [a0, a1, c0, c1]
    const slotBox = (f: ReturnType<typeof make>): [number, number, number, number] => {
      // (sprung blades: the spring's pocket, from just past the post toward the toe back to the beams' roots; as wide as
      // the beams need: drawn wider, it's cut back to keep its wall (sprungUnderside))
      // (+ across: blade 0's inward)
      if (sprung) { const h = sprungNeed(pre); return [-SPRUNG.past, sprungRoot(rootNow, f), side > 0 ? -h.out : -h.in, side > 0 ? h.in : h.out]; }
      // (rigid: only the post's hole, with its rim)
      const w = rigidHole(c);
      return [-w, w, -w, w];
    };
    const boxDist = (q: Pt, at: Pt, u: Pt, bx: number[]) => {
      const d = sub(q, at), a = d[0] * u[0] + d[1] * u[1], cc = d[0] * u[1] - d[1] * u[0];
      return Math.hypot(Math.max(bx[0] - a, 0, a - bx[1]), Math.max(bx[2] - cc, 0, cc - bx[3]));
    };
    const pinR = (sprung ? SPRUNG.holeD : FDB.pinD) / 2 + c;
    // (only the points nearer than the most room any needs can be too near)
    const pinOk = (f: ReturnType<typeof make>) => !inPlates(f.pivot) && nearEvery(f.pivot, Math.min(30, pinR + FDB_RIM + Math.max(hw, c) + 1e-6), (q) => norm(sub(q, f.pivot)) >= pinR + FDB_RIM + hwOf(q));
    // (other track's rails: the plate's cut clear of each by hw (fdbKeep2d). Rigid blades' hole goes through the plate:
    // FDB_RIM of plate round it. Sprung blades' pocket is under the plate's closed top, the rail beside the plate, not
    // over it: only its wall to the cut edge (and a little for the swing's and the rail's steps))
    const rim = sprung ? SPRUNG.wall + 0.3 : FDB_RIM;
    const postOk = (f: ReturnType<typeof make>) => {
      const bx = slotBox(f);
      // (the slot clear of the blade's rail on the plate, and of the pin's hole)
      if (f.postIn - (side > 0 ? -bx[2] : bx[3]) < HEAD_HW + 0.5 || boxDist(f.pivot, f.post, unit(sub(f.pivot, f.post)), bx) < pinR + FDB_RIM) return false;
      // (the points within 45 of the post; of those, only the ones nearer the slot than its far corner and the most room
      // any point needs: the rest are clear of it however it's turned)
      const reach = Math.hypot(Math.max(Math.abs(bx[0]), Math.abs(bx[1])), Math.max(Math.abs(bx[2]), Math.abs(bx[3]))) + rim + Math.max(hw, c) + 1e-6;
      return angles(f).every((a) => {
        const P = rotAbout(f.post, f.pivot, a), U = unit(sub(f.pivot, P));
        return !inPlates(P) && nearEvery(P, reach, (q) => norm(sub(q, f.post)) >= 45 || boxDist(q, P, U, bx) >= rim + hwOf(q));
      });
    };
    // (the pin's snap lip clear of the blade's rail on the plate)
    const minPin = HEAD_HW + (sprung ? SPRUNG.holeD : FDB.pinD) / 2 + 2 * c + 0.15 + 0.2;
    // (the spring 34.5 long, as the reference's; where other track running past leaves no room for it, shorter (stiffer))
    // (a blade with no room at all tries every place, for each length of spring: thousands, and an X yard's levers ask
    // it of hundreds of layouts, most of the time its plan took. So each answer that doesn't depend on the spring's
    // length is worked out once (the pin's place, the blade's swing, the place itself), and the post's is asked first
    // with the shortest spring: a longer one's pocket is the same but longer, so where the shortest has no room none has)
    const ROOTS = sprung ? [SPRUNG.root, 28, 22] : [0], least = ROOTS[ROOTS.length - 1];
    const made = new Map<number, ReturnType<typeof make>>(), pinMemo = new Map<number, boolean>(), barMemo = new Map<number, boolean>(), postLeast = new Map<number, boolean>();
    const idOf = (shift: number, pin: number, pi: number) => (shift * 4096 + Math.round(pin * 4)) * 4096 + Math.round(pi * 4);
    const makeOnce = (shift: number, pin: number, pi: number) => { const k = idOf(shift, pin, pi); let f = made.get(k); if (!f) { f = make(shift, pin, pi); made.set(k, f); } return f; };
    const once = (memo: Map<number, boolean>, k: number, ask: () => boolean) => { let r = memo.get(k); if (r === undefined) { r = ask(); memo.set(k, r); } return r; };
    // (and a post with something too near it as the blade lies closed has no room wherever the pin is: its hole (or its
    // spring's pocket) has a circle of rIn round the post in it however it's turned, and what's too near that is too near
    // it. Asked once for each place across the plate, not for every place of the pin along and across with it)
    const need = sprung ? sprungNeed(pre) : undefined, rIn = need ? Math.min(SPRUNG.past, need.out, need.in) : rigidHole(c);
    const crowded = new Map<number, boolean>();
    const postCrowded = (pi: number) => once(crowded, Math.round(pi * 4), () => {
      const post = postOf(pi);
      return !nearEvery(post, rIn + rim + Math.max(hw, c), (q) => norm(sub(q, post)) - rIn >= rim + hwOf(q) + 1e-9);
    });
    for (const root of ROOTS) {
      rootNow = root;
      for (let shift = 0; shift <= 40; shift += 1) {
        for (let pin = FDB.pivotIn; pin >= minPin - 1e-9; pin -= 0.25) {
          if (!once(pinMemo, idOf(shift, pin, 0), () => pinOk(makeOnce(shift, pin, postIn0)))) continue;
          for (let pi = postIn0; pi >= HEAD_HW + 0.5 - 1e-9; pi -= 0.25) {
            // (the circle's in the pocket only if the pocket reaches that far toward the pin: a pin right by the post is asked in full)
            if (postCrowded(pi) && (!sprung || sprungRoot(least, { pivot: pivotOf(shift, pin), post: postOf(pi) }) >= rIn)) continue;
            const k = idOf(shift, pin, pi), f0b = makeOnce(shift, pin, pi);
            // (with the shortest spring first)
            if (sprung) { rootNow = least; const okLeast = once(postLeast, k, () => postOk(f0b)); rootNow = root; if (!okLeast) continue; }
            const f = { ...f0b, ...(sprung && root !== SPRUNG.root && { root }) };
            if ((sprung && root === least ? false : !postOk(f)) || ((shift || pin !== FDB.pivotIn || pi !== postIn0) && !once(barMemo, k, () => barOk(f)))) continue;
            return shift ? { ...f, stockKeep: stockBehind(f), stockHw: hw } : f;
          }
        }
        if (sOf(rt, railPoint(rt, heelOf(v, b) - 4 - shift, o)) - sPost < (sprung ? root : rigidHole(c)) + pinR + FDB_RIM) break;
      }
    }
    return { ...f0, blocked: "there's no room for plate round its pin and its post" };
  }
}

/** (sprung blades, or rigid ones with the front lip) Where a blade's plate front is, closed (y), and how far in its front edge reaches, closed or open (the plate tapering to its toe, as switchGeometry's fdbPlate2d). */
function sprungFront(v: SetLike, b: number, p: BaseParams, f: FdbBladeLayout) {
  const G = switchGlobals(p).G, c = p.pointClearance, yF = Math.max(v.toeY - 1, 8 + c);
  const rt = v.three ? v.three.S : b === 0 ? v.ra : v.rb, o = b === 0 ? -G : +G, side = b === 0 ? 1 : -1;
  const stockRt = v.three ? (b === 0 ? v.three.L : v.three.R) : b === 0 ? v.rb : v.ra;
  const s0 = v.sToe - 1, s1 = heelOf(v, b) - c, kFull = Math.max(1, Math.min(6, Math.floor(((sOf(rt, f.post) - 5 - s0) / (s1 - s0)) * 24)));
  const k = Math.max(0, ((sOf(rt, [railCross(rt, o, yF)[0], yF]) - s0) / (s1 - s0)) * 24);
  const inW = -HEAD_HW + (0.35 + 0.65 * Math.min(1, k / kFull)) * (2 * HEAD_HW + fdbPlateW(p));
  const sw = f.ang * side, inner: Pt = [railCross(rt, o + side * inW, yF)[0], yF];
  return { yF, side, xStock: railCross(stockRt, o, yF)[0], xIn: side > 0 ? Math.max(inner[0], rotAbout(inner, f.pivot, sw)[0]) : Math.min(inner[0], rotAbout(inner, f.pivot, sw)[0]) };
}
/**
 * (sprung blades, or rigid ones with the front lip) Whether the lip over a blade's front is clear of other track's rails (f.keep): its footprint, from the
 * stock rail in past the plate open, clear of each by its half-width and a blade's plate (such a rail may be a blade
 * itself, its plate beside it: a double slip's, the next set's). Not the track joined on at the switch's end: its rail
 * carrying on from the stock rail's.
 */
export function sprungLipFits(v: SetLike, b: number, p: BaseParams, f: FdbBladeLayout) {
  const c = p.pointClearance, { yF, side, xStock, xIn } = sprungFront(v, b, p, f), G = switchGlobals(p).G, L = lipOf(p);
  const stockRt = v.three ? (b === 0 ? v.three.L : v.three.R) : b === 0 ? v.rb : v.ra, [sx, sy, sh] = routePose(stockRt, 0);
  const x0 = Math.min(xStock, xIn + side), x1 = Math.max(xStock, xIn + side), y0 = yF - c - L.thick, y1 = yF + L.run;
  const m = f.hw + 2 * HEAD_HW + fdbPlateW(p) + 0.5;
  // (the stock rail's line on back past the route's start: across it, as railPoint's offsets, + right)
  const onStock = (q: Pt) => Math.abs((q[0] - sx) * cosd(sh) + (q[1] - sy) * sind(sh) - (b === 0 ? -G : +G)) < 1 && (q[0] - sx) * -sind(sh) + (q[1] - sy) * cosd(sh) < 0;
  if (!f.keep.flat().every((q) => onStock(q) || Math.hypot(Math.max(x0 - q[0], 0, q[0] - x1), Math.max(y0 - q[1], 0, q[1] - y1)) >= m)) return false;
  // (and clear of other points' blade plates beside it (f.plates): by the clearance, none of it in them)
  const pl = f.plates ?? [];
  return !pl.length || (pl.every((ring) => ring.every((q, k) => segBoxDist(q, ring[(k + 1) % ring.length], x0, x1, y0, y1) >= c))
    && !windingIn(pl, [(x0 + x1) / 2, (y0 + y1) / 2]));
}
/** (fdbLayout with other points' plates beside the set) Its layouts, by the keep-out they were worked out against. */
const fdbMemo = new WeakMap<object, Map<string, FdbBladeLayout[]>>();
/** (fdbLayout with other track near the set, no plates beside it) Its layouts, by the other track's routes they were worked out against. */
const fdbMemoNear = new WeakMap<object, Map<string, FdbBladeLayout[]>>();
/** Whether q is inside the region the rings make (non-zero winding: holes go the other way round). */
function windingIn(rings: Pt[][], q: Pt) {
  let w = 0;
  for (const r of rings) r.forEach((a, k) => {
    const b = r[(k + 1) % r.length], cr = (b[0] - a[0]) * (q[1] - a[1]) - (q[0] - a[0]) * (b[1] - a[1]);
    if (a[1] <= q[1]) { if (b[1] > q[1] && cr > 0) w++; } else if (b[1] <= q[1] && cr < 0) w--;
  });
  return w !== 0;
}
/** The least distance between the segment ab and the box [x0, x1] by [y0, y1] (0 where they meet). */
function segBoxDist(a: Pt, b: Pt, x0: number, x1: number, y0: number, y1: number) {
  const n = Math.max(1, Math.ceil(norm(sub(b, a)) / 0.25));
  return Math.min(...Array.from({ length: n + 1 }, (_, j) => { const q = add(a, mul(sub(b, a), j / n)); return Math.hypot(Math.max(x0 - q[0], 0, q[0] - x1), Math.max(y0 - q[1], 0, q[1] - y1)); }));
}
/**
 * (blades on plates, in networks) Where a set's moving blades' plates may be, in its frame: each plate's outline as drawn
 * (fdbPlate2d's, before any cut) and the disc round its pin, turned over its whole swing, closed to open; and the lip over
 * its front on the bed, where it has one. With each blade's rail (toe to heel), turned the same: the neighbouring
 * points share out the room between their plates by how near it is to each one's rails (network.ts).
 */
/**
 * The feet of a plan's blades' hold-down lips, in plan, in its frame [x0, x1, y0, y1]: as sprungLipFits' footprint, from
 * the stock rail in past the plate's front open; the wall's foot only (the lip's thick along the track). Where the toe
 * is at a part's end the end connector's row of studs stands 4 from the toe and the wall 6 to 8 from it: the two studs
 * 1.5 studs either side of the centre line stood 0.49 into the wall, stud and wall one shape, and no part could be
 * put on them for the lip. Those studs are left out (network.ts lipMeets, crossing.ts); the lip is whole.
 */
export function lipFeet(plan: SwitchPlan): [number, number, number, number][] {
  const p = plan.p;
  if (!fdbLipOn(p)) return [];
  return (plan.sets as SetLike[]).flatMap((v) => (v.fdb ?? []).flatMap((f, b) => {
    if (b === v.fixed || f.blocked || !f.lip) return [];
    const { yF, side, xStock, xIn } = sprungFront(v, b, p, f), c = p.pointClearance;
    return [[Math.min(xStock, xIn + side), Math.max(xStock, xIn + side), yF - c - lipOf(p).thick, yF - c] as [number, number, number, number]];
  }));
}
/** Where a plan's blades' plates start (y, its frame), and the lip over them where there's one: past the end connector where the toe's at a part's end, though the points' toe is before it (fdbBladePart's yFront). */
export function fdbFront(plan: SwitchPlan): number {
  const p = plan.p, c = p.pointClearance, yF = Math.max(plan.sets[0].toeY - 1, 8 + c);
  return fdbLipOn(p) ? yF - c - lipOf(p).thick : yF;
}
export function fdbFootprint(plan: SwitchPlan): { plates: Pt[][]; rails: Pt[][] } {
  return fdbFootprintOf(plan.sets[0] as SetLike, plan.p);
}
/** (fdbFootprint, of a set) of: each of its plates' rings' blade. */
function fdbFootprintOf(v: SetLike, p: BaseParams): { plates: Pt[][]; rails: Pt[][]; of: number[] } {
  const out = { plates: [] as Pt[][], rails: [] as Pt[][], of: [] as number[] };
  if (p.mechStyle !== 'plates' || !v.fdb) return out;
  const G = switchGlobals(p).G, c = p.pointClearance, L = lipOf(p);
  v.fdb.forEach((f, b) => {
    if (b === v.fixed) return;
    const rt = v.three ? v.three.S : b === 0 ? v.ra : v.rb, o = b === 0 ? -G : +G, side = b === 0 ? 1 : -1;
    const n = 24, s0 = v.sToe - 1, s1 = heelOf(v, b) - c, kFull = Math.max(1, Math.min(6, Math.floor(((sOf(rt, f.post) - 5 - s0) / (s1 - s0)) * n)));
    const outOff = p.bladeStyle === 'prototype' ? -HEAD_HW - 1.3 : -HEAD_HW, inOff = HEAD_HW + fdbPlateW(p);
    const ss = Array.from({ length: n + 1 }, (_, k) => s0 + ((s1 - s0) * k) / n);
    const outer = ss.map((sv) => railPoint(rt, sv, o + side * outOff));
    const inner = ss.map((sv, k) => { const e = outer[k], q = railPoint(rt, sv, o + side * inOff), t = 0.35 + 0.65 * Math.min(1, k / kFull); return add(e, mul(sub(q, e), t)) as Pt; });
    const plate: Pt[] = [...outer, ...inner.reverse()], disc = Array.from({ length: 24 }, (_, k) => add(f.pivot, [FDB.discR * Math.cos((k * Math.PI) / 12), FDB.discR * Math.sin((k * Math.PI) / 12)]) as Pt);
    const rail = ss.map((sv) => railPoint(rt, sv, o));
    const sw = f.ang * side, m = Math.max(2, Math.ceil(Math.abs(sw) / 0.5));
    for (let k = 0; k <= m; k++) {
      const a = (sw * k) / m, turn = (ring: Pt[]) => ring.map((q) => rotAbout(q, f.pivot, a));
      out.plates.push(turn(plate), turn(disc));
      out.of.push(b, b);
      out.rails.push(turn(rail));
    }
    if (f.lip) {
      const { yF, xStock, xIn } = sprungFront(v, b, p, f), x0 = Math.min(xStock, xIn + side), x1 = Math.max(xStock, xIn + side), y0 = yF - c - L.thick, y1 = yF + L.run;
      out.plates.push([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
      out.of.push(b);
    }
    // (joinedPoints: the other blade on this plate too, the plate across to it, turning on this blade's pin)
    if (v.joined) {
      const rt2 = b === 0 ? v.rb : v.ra, web: Pt[] = [...ss.map((sv) => railPoint(rt2, sv, -o + side * HEAD_HW)), ...ss.map((sv) => railPoint(rt, sv, o)).reverse()], rail2 = ss.map((sv) => railPoint(rt2, sv, -o));
      for (let k = 0; k <= m; k++) {
        const a = (sw * k) / m - side * f.ang;
        out.plates.push(web.map((q) => rotAbout(q, f.pivot, a)));
        out.of.push(b);
        out.rails.push(rail2.map((q) => rotAbout(q, f.pivot, a)));
      }
    }
  });
  return out;
}/**
 * Is there room between the rails for the over-centre spring (switchGeometry's ocSpring2d)? Not under 4 studs' gauge: both
 * blades' one plate lies right across where it would be (joinedPoints), and one blade's alone is over its middle (42 mm3 of
 * the spring was in the plate, and its post on the slider beside the blade's own).
 */
const ocFits = (p: { gaugeStuds: number }) => p.gaugeStuds >= 4;

/**
 * (throwAction 'snap') Where a set's snap clamp (switch/snap.ts) goes: in the bed between the blades, astride the
 * slider. It lies still while the blades swing, so it needs the room both blades' plates leave between them
 * wherever they are, closed to open (a single-point switch's fixed rail: its flangeway), clear of other track's
 * rails and other points' plates; along the track, on the points' bed. Its post on the slider, as modelled (the
 * slider goes on from there by its travel); undefined where there's no such room (sprung blades' plates are too
 * wide; a double slip's other rails).
 */
function snapPlace(v: SetLike, p: BaseParams): PointsSetValues['snap'] {
  const c = p.pointClearance, G = switchGlobals(p).G, q = snapGeo(v.leverTravel, c), m = c + 0.2;
  const y0 = v.throwY - q.along - m, y1 = v.throwY + q.along + m, within = (y: number) => y >= y0 && y <= y1;
  if (y0 < Math.max(v.toeY - 1, 8 + c) || y1 > v.pointsEndY - 1 || v.joined) return undefined; // (both blades on one plate: nothing between them)
  const fp = fdbFootprintOf(v, p), posts = fdbPostsOf(v, p, true), xm = (posts[0][0] + posts[1][0]) / 2;
  let lo = -Infinity, hi = Infinity;
  const along = (ring: Pt[], closed: boolean, each: (x: number) => void) => ring.forEach((a, k) => {
    if (!closed && k === ring.length - 1) return;
    const b = ring[(k + 1) % ring.length], n = Math.max(1, Math.ceil(norm(sub(b, a)) / 0.5));
    for (let j = 0; j <= n; j++) { const e = add(a, mul(sub(b, a), j / n)); if (within(e[1])) each(e[0]); }
  });
  // (the blades' plates, wherever they are: blade 0's on its left, blade 1's on its right)
  fp.plates.forEach((ring, k) => along(ring, true, (x) => { if (fp.of[k] === 0) lo = Math.max(lo, x + c); else hi = Math.min(hi, x - c); }));
  // (a fixed rail: clear of its flangeway)
  if (v.fixed !== undefined) {
    const rt = v.fixed === 0 ? v.ra : v.rb, o = v.fixed === 0 ? -G : G, run: Pt[] = [];
    for (let t = 0; t <= v.sHeel + 30; t += 0.5) run.push(railPoint(rt, t, o));
    along(run, false, (x) => { if (v.fixed === 0) lo = Math.max(lo, x + HEAD_HW + p.flangeway + c); else hi = Math.min(hi, x - HEAD_HW - p.flangeway - c); });
  }
  // (other track's rails and other points' plates: whichever side of the slider's middle they are)
  const f0 = v.fdb![0], side = (hw: number) => (x: number) => { if (x < xm) lo = Math.max(lo, x + hw + c); else hi = Math.min(hi, x - hw - c); };
  for (const run of f0.keep) along(run, false, side(f0.hw));
  for (const ring of f0.plates ?? []) along(ring, true, side(0));
  const need = q.back + q.front;
  if (!(hi - lo >= need) || xm < lo || xm > hi) return undefined;
  // (in the middle of the room: its post's travel's middle, then where the post is as modelled)
  return { kx: (lo + hi - need) / 2 + q.back - v.leverTravel / 2, on: 'bed' };
}
/**
 * (throwAction 'snap') The snap clamp on the lever's arm, where there's no room for it between the blades
 * (sprung blades): astride the slider between the stock rail's foot and the lever's opening, the arm wide enough
 * under all of it. Not with the lever on a bracket (it sits there), nor the arm under other track.
 */
function snapOnArm(v: SetLike, p: BaseParams): PointsSetValues['snap'] {
  const c = p.pointClearance, g = switchGlobals(p), q = snapGeo(v.leverTravel, c), d = v.throwDir;
  if (p.throwModule || v.under || v.nail || v.stand || q.along + c > g.armW / 2) return undefined;
  // (from the rail's foot out to the opening the slider's fork moves in, the clearance each end)
  const inner = d * v.throwFaceX + c, outer = Math.abs(v.leverX) - v.leverTravel / 2 - (g.leverTipD / 2 + c + g.forkWall) - c - 1 - c;
  const need = q.back + q.front;
  if (!(outer - inner >= need)) return undefined;
  const x0 = d > 0 ? (inner + outer - need) / 2 : -(inner + outer + need) / 2;
  return { kx: x0 + q.back - v.leverTravel / 2, on: 'arm' };
}

/**
 * A true three-way's machinery: two blades on the straight route's rails,
 * each closing on the outer route's stock rail on its side, each on its own
 * pivot and spring, both driven by one slider. Its values are a points set's
 * (switch/context.ts, for the right- and left-hand routes, which give the
 * slider, lever and arm), with the heel where both blades clear their stock
 * rails, and the slider's travel each way enough to open a blade.
 */
export function threeWaySet(routes: Route[], ps: SetSpec, p: BaseParams, defaultThrowDir = 1) {
  p = { ...p, ...ps[5] };
  const g = switchGlobals(p), G = g.G, c = p.pointClearance;
  const R = routes[ps[0]], L = routes[ps[1]], S = routes[ps[4]!], sToe = ps[2];
  const lenMin = Math.min(routeLength(S), routeLength(L), routeLength(R));
  const sepL = (sx: number) => Math.abs(routeLat(L, railPoint(S, sx, -G)) + G);
  const sepR = (sx: number) => Math.abs(routeLat(R, railPoint(S, sx, +G)) - G);
  const firstS = (sep: (sx: number) => number) => { let sx = sToe; while (!(sx > lenMin) && !(sep(sx) >= g.bladeNeed)) sx += 0.5; return sx; };
  const sHeel = Math.max(firstS(sepL), firstS(sepR), sToe + 20);
  // (a lever to each blade: this set's blade alone, its lever on its own side, its slider's travel a two-way's (closed to
  // open); the other blade is the other set's, left out of this one as a single-point switch's fixed side is)
  if (ps[6] !== undefined) {
    const v = pointsSet(routes, { ra: ps[0], rb: ps[1], sToe, tside: ps[6] === 0 ? -1 : 1 }, p, defaultThrowDir, { sHeel });
    return { ...v, fixed: (1 - ps[6]) as 0 | 1, sMate: sHeel, three: { S, L, R, half: v.leverTravel / 2, own: true } as ThreeWay };
  }
  const base = { ra: ps[0], rb: ps[1], sToe, tside: ps[3] };
  const v0 = pointsSet(routes, base, p, defaultThrowDir, { sHeel });
  // half the slider's travel: enough to swing either blade open by the throw,
  // plus the preload it starts with
  const toeY = railPoint(S, sToe, -G)[1];
  const half = Math.max(...[-G, +G].map((o) => {
    const pv = railPoint(S, sHeel - c, o + Math.sign(-o) * pivotIn(c));
    const tip = railPoint(S, routeSOf(S, [0, v0.yS + 2], 0, -1, 26), o + Math.sign(-o) * pivotIn(c));
    const arm = norm(sub(tip, pv)) - 3 / 2;
    return p.springPreload + arm * ((p.pointThrow / (pv[1] - toeY))) + 0.3;
  }));
  // (the plate-style blades: from the middle, both closed and pressed by the preload, each way as far as opens a blade from there)
  const travel = p.mechStyle === 'plates' ? 2 * v0.fdbTravel : 2 * half;
  const v = pointsSet(routes, base, p, defaultThrowDir, { sHeel, leverTravel: travel });
  return { ...v, three: { S, L, R, half: p.mechStyle === 'plates' ? travel / 2 : half } as ThreeWay };
}

/**
 * A single-point switch (pointBlades 1): the blade on the straighter route is
 * left out, its rail fixed from where it's a flangeway clear of its stock
 * rail; the other blade, moving, steers the wheels both ways. Set by hand
 * for a points set (SetOver.single 'straight'), the other way round.
 */
function singlePoint(v: PointsSetValues, G: number, flangeway: number, moves: 'curved' | 'straight' = 'curved', joined = false) {
  const turn = (rt: Route) => Math.abs(((routePose(rt, v.sHeel)[2] - routePose(rt, v.sToe)[2] + 540) % 360) - 180);
  // (moves 'straight': the other blade, as a slip's whose curved route's blade would lie where the other track crosses in)
  const curved = turn(v.ra) >= turn(v.rb) ? 0 : 1, fixed = (moves === 'straight' ? curved : 1 - curved) as 0 | 1;
  const [rt, o, stock] = fixed === 0 ? [v.ra, -G, v.rb] : [v.rb, +G, v.ra];
  let s = v.sToe;
  while (s < v.sHeel && Math.abs(routeLat(stock, railPoint(rt, s, o)) - o) < 2 * HEAD_HW + flangeway) s += 0.25;
  v.fixed = fixed; v.sMate = joined ? v.sHeel : s; v.joined = joined;
}
/**
 * Narrow gauge (rails under 4 studs apart), both blades moving: two plates, each on its own pin, don't fit side by
 * side between the rails (they lay over each other, and on each other's pins). As the reference's narrow-gauge
 * switches and wye: both blades on one plate between the stock rails, turning on one pin near the heels, moved by the
 * one post on the slider; one blade closes as the other opens. Planned as a single-point switch's one plate (its pin,
 * post, lip and slider: `fixed` is the blade with none of its own), the other blade's rail on that plate too instead
 * of fixed to the bed (switchGeometry's tongueHalf). Not a three-way's, nor with the points under the bed on tines.
 */
export const joinedPoints = (p: { gaugeStuds: number; pointBlades?: 1 | 2; mechStyle?: string }) => p.gaugeStuds < 4 && p.pointBlades !== 1 && p.mechStyle === 'plates';

/**
 * Other track's rails across a blade (on rt at o, toe to heel): near the heel,
 * in its last quarter, where it hardly moves, and steeply (20 degrees or more:
 * a double slip's obtuse crossing), they're notches (the blade cut for their
 * flanges, as a frog); anywhere else, shallower (a notch that long would cut
 * the blade through), or running past closer than it swings, it's blocked.
 */
const crossMemo = new WeakMap<object, Map<string, ReturnType<typeof bladeCrossings>>>();
function bladeCrossings(rt: Route, o: number, sToe: number, sHeel: number, rails: [Route, number, number][], throwMm: number) {
  const zone = sHeel - 0.25 * (sHeel - sToe), notches: Notch[] = [];
  let blocked = false;
  for (const [fr, fo, fs0] of rails) {
    let prev: number | undefined;
    for (let s = Math.max(0, fs0); s <= routeLength(fr); s += 0.5) {
      const q = railPoint(fr, s, fo), sq = sOf(rt, q);
      if (sq < sToe - 2 || sq > sHeel) { prev = undefined; continue; }
      const d = routeLat(rt, q) - o, room = 2 * HEAD_HW + throwMm * Math.max(0, (sHeel - sq) / (sHeel - sToe)) + 0.6;
      if (Math.abs(d) < room && sq < zone) blocked = true;
      if (prev !== undefined && Math.sign(d) !== Math.sign(prev) && sq >= zone) {
        // (as far along that rail as it's within the blade's width: further the shallower it crosses)
        const sinX = Math.abs(Math.sin(((routePose(fr, s)[2] - routePose(rt, sq)[2]) * Math.PI) / 180));
        if (sinX < Math.sin((20 * Math.PI) / 180)) blocked = true;
        else notches.push({ rt: fr, o: fo, s, at: q, reach: (HEAD_HW + 4) / sinX });
      }
      prev = d;
    }
  }
  return { notches, blocked };
}

/** Everything switch.scad works out before building: routes, sets, frogs, check rails, ties, cuts. */
/** foreign: other track running past, in this frame (a network's routes that aren't the switch's): the plate-style blade plates keep clear of its rails. */
export function switchPlan(routes: Route[], specs: SetSpec[], p: BaseParams = BASE_DEFAULTS, defaultThrowDir = 1, foreign: Route[] = [], keepOut: Pt[][] = []) {
  // (rigid blades (not the sprung ones): no spring, so nothing to preload: the post sits in its hole)
  if (p.mechStyle === 'plates' && !fdbSprung(p)) p = { ...p, springPreload: 0 };
  // (a three-way's slider goes twice as far: a longer lever driver keeps its
  // swing small enough, under 17 degrees, for the fork to hold the tip)
  for (const ps of specs)
    if (ps[4] !== undefined && ps[6] === undefined) {
      const half = threeWaySet(routes, ps, p, defaultThrowDir).three.half;
      p = { ...p, leverReach: Math.max(p.leverReach ?? 10, Math.ceil(half / Math.sin((17 * Math.PI) / 180))) };
    }
  const g = switchGlobals(p), G = g.G;
  const tc = new Track({} as Scad, { ...TRACK_DEFAULTS, gaugeStuds: p.gaugeStuds, studH: p.studH, studFit: p.studFit ?? TRACK_DEFAULTS.studFit, antistudFit: p.antistudFit }).c;
  const sleeperW = tc.sleeperW, sleeperLen = tc.sleeperLen;
  const nRoutes = routes.length;
  const sets = specs.map((ps) => (ps[4] === undefined
    ? pointsSet(routes, { ra: ps[0], rb: ps[1], sToe: ps[2], tside: ps[3] }, { ...p, ...ps[5] }, defaultThrowDir)
    : threeWaySet(routes, ps, p, defaultThrowDir)));
  if ((p.pointBlades === 1 || joinedPoints(p)) && p.mechStyle === 'plates') sets.forEach((v, k) => { if (!('three' in v)) singlePoint(v, G, p.flangeway, specs[k][5]?.single, p.pointBlades !== 1); });
  // (the cross-bar housing's far block: none where other track runs beside, outside its stock rail, within the block's
  // reach (a crossover's other track): only the lever's side then, as the arm)
  for (const v of sets) if (v.farRect) {
    const f = v.farRect, dir = -v.throwDir, uIn = Math.min(dir * f[0], dir * f[1]), uOut = Math.max(dir * f[0], dir * f[1]), m = g.sleeperLen / 2;
    if ([...routes, ...foreign].some((rt) => { const L = routeLength(rt); for (let k = 0; k <= 80; k++) { const q = routePose(rt, (L * k) / 80), u = dir * q[0]; if (Math.abs(q[1] - (f[2] + f[3]) / 2) < (f[3] - f[2]) / 2 + m && u > uIn + G && u < uOut + m) return true; } return false; })) v.farRect = undefined;
  }
  const set0 = sets[0];
  const others = (i: number) => routes.map((_, j) => j).filter((j) => j !== i);
  const latOthers = (i: number, q: Pt) => Math.min(...others(i).map((j) => Math.abs(routeLat(routes[j], q))));
  const isStock = (i: number, o: number) => (i === 0 && o > 0) || (i === nRoutes - 1 && o < 0);
  const railFixS = (i: number, o: number) => Math.max(0, ...specs.map((ps, k) => (ps[4] !== undefined
    ? ([ps[0], ps[1], ps[4]].includes(i) && !isStock(i, o) ? sets[k].sHeel : -Infinity)  // a three-way: every rail but the stock rails starts at the heels
    : (ps[0] === i && o < 0) || (ps[1] === i && o > 0) ? (sets[k].fixed === (o < 0 ? 0 : 1) ? sets[k].sMate! : heelOf(sets[k], o < 0 ? 0 : 1)) : -Infinity)));

  // Frogs: [i, j, s along i, point, s along j].
  const frogFn = (i: number, j: number, s: number) => routeLat(routes[j], railPoint(routes[i], s, -G)) - G;
  const frogBis = (i: number, j: number, lo: number, hi: number) => {
    for (let n = 40; n > 0; n--) {
      const mid = (lo + hi) / 2;
      if (frogFn(i, j, lo) * frogFn(i, j, mid) <= 0) hi = mid; else lo = mid;
    }
    return (lo + hi) / 2;
  };
  const frogs: { i: number; j: number; si: number; pt: Pt; sj: number }[] = [];
  for (let i = 0; i < nRoutes - 1; i++)
    for (let j = i + 1; j < nRoutes; j++) {
      const lo = Math.max(railFixS(i, -G), railFixS(j, +G)), hi = routeLength(routes[i]);
      if (nRoutes === 2 || frogFn(i, j, lo) * frogFn(i, j, hi) <= 0) {
        const sf = frogBis(i, j, lo, hi), pt = railPoint(routes[i], sf, -G);
        frogs.push({ i, j, si: sf, pt, sj: sOf(routes[j], pt) });
      }
    }
  // Check rails: [route, s mid, inner edge offset, away from the stock rail, frog y, s0, s1].
  type CR = [number, number, number, number, number, number, number];
  const raw = frogs.flatMap((f) => [
    [f.i, f.si, +G - HEAD_HW - p.flangeway - p.checkRailW, -1, f.pt[1]],
    [f.j, f.sj, -G + HEAD_HW + p.flangeway, +1, f.pt[1]],
  ] as [number, number, number, number, number][]);
  const crClear = (cr: number[], s: number) => {
    const p0 = railPoint(routes[cr[0]], s, cr[2] - 0.5), p1 = railPoint(routes[cr[0]], s, cr[2] + p.checkRailW + 0.5);
    return !others(cr[0]).some((j) => [-G, G].some((o) => [p0, p1].some((q) => Math.abs(routeLat(routes[j], q) - o) < HEAD_HW + 0.3)));
  };
  const crReach = (cr: number[], dir: number) => { let d = 0; while (!(d >= p.checkRailLen / 2 || !crClear(cr, cr[1] + dir * (d + 1)))) d++; return d; };
  const clip: CR[] = [];
  for (const cr of raw) {
    const a = nRoutes === 2 ? p.checkRailLen / 2 : crReach(cr, -1), b = nRoutes === 2 ? p.checkRailLen / 2 : crReach(cr, +1);
    if (a + b >= 12) clip.push([...cr, cr[1] - a, cr[1] + b]);
  }
  let checkList: CR[] = clip;
  if (nRoutes !== 2) {
    const acc: CR[] = [];
    for (const c of clip) {
      const k = acc.findIndex((m) => m[0] === c[0] && m[3] === c[3] && c[5] <= m[6] + 4 && c[6] >= m[5] - 4);
      if (k < 0) { acc.push(c); continue; }
      const m = acc[k], s0 = Math.min(m[5], c[5]), s1 = Math.max(m[6], c[6]);
      acc[k] = [m[0], (s0 + s1) / 2, m[2], m[3], m[4], s0, s1];
    }
    checkList = acc;
  }

  // What the ties and base outline need from each set (set_data).
  const setData = sets.map((v) => ({
    leverX: v.leverX, throwY: v.throwY, leverY: v.leverY, leverTravel: v.leverTravel, toeY: v.toeY, pointsEndY: v.pointsEndY,
    armX0: Math.min(v.throwStockX, v.leverX + v.throwDir * 10), armX1: Math.max(v.throwStockX, v.leverX + v.throwDir * 10),
    throwDir: v.throwDir, throwStockX: v.throwStockX, throwStockRt: v.throwStockRt, farRect: v.farRect, farStockRt: v.farStockRt,
    // (throw_ballast: the steps round the arm, their outer x and their y span: switch.scad's set_data[9..11])
    ...throwStepsData({ ...v, throwY: v.leverY }, g, !!p.throwBallast && g.ballast),
  }));
  const swTiePitch = sleeperW + 2 * STUD;
  const tieYs = (): number[] => {
    const yFirst = Math.ceil((set0.pointsEndY + sleeperW / 2 + 2) / STUD) * STUD;
    const yLast = Math.max(...routes.map((rt) => railPoint(rt, routeLength(rt), 0)[1])) - 8 - 2 * STUD - sleeperW / 2;
    const out: number[] = [];
    if (yLast >= yFirst - 1e-3)
      for (let y = yFirst; y <= yLast + 1e-3; y += swTiePitch) // (a little slack: the routes may come rounded)
        if (!setData.slice(1).some((d) => y + sleeperW / 2 + 2 > d.toeY - 2 && y - sleeperW / 2 - 2 < d.pointsEndY)) out.push(y);
    return out;
  };
  const baseHw = g.ballast ? (g.buddy ? g.ballastBottomW : g.ballastMidW) / 2 : sleeperLen / 2;
  const baseXRange = (y0: number, y1: number): [number, number] => {
    const xs: number[] = [];
    for (const rt of routes) for (let k = 0; k <= 40; k++) for (const o of [-baseHw, baseHw]) {
      const q = railPoint(rt, (routeLength(rt) * k) / 40, o);
      if (q[1] >= y0 && q[1] <= y1) xs.push(q[0]);
    }
    for (const d of setData) for (const y of new Set([d.throwY, d.leverY])) if (y + g.armW / 2 >= y0 && y - g.armW / 2 <= y1) xs.push(d.leverX + d.throwDir * 10, d.throwStockX);
    for (const d of setData) if (d.farRect && d.farRect[3] >= y0 && d.farRect[2] <= y1) xs.push(d.farRect[0], d.farRect[1]);
    for (const d of setData) if (d.steps && d.steps.ya - STUD <= y1 && d.steps.yb + STUD >= y0) xs.push(d.steps.xOuter);
    return [Math.min(...xs), Math.max(...xs)];
  };
  const baseY0 = -7;
  const baseY1 = Math.max(...routes.flatMap((rt) => [-baseHw, baseHw].map((o) => railPoint(rt, routeLength(rt), o)[1]))) + 8;
  const fits = (y0: number, y1: number) => {
    const xr = baseXRange(y0, y1), w = xr[1] - xr[0], h = y1 - y0;
    // (turned on the bed any way, as every part's fit is judged: geom/bedfit.ts)
    return rectFits(w, h, p.printBedX, p.printBedY);
  };
  // (and not by a shorter route's end: its end connector, its rails' tongues on past it, and the last of it before that,
  // which the long ties no longer reach under (longTieSpan): its half of the joint there stood on nothing)
  const throughEnd = (t: number) => routes.some((rt) => { const L = routeLength(rt), at = (s0: number) => [-sleeperLen / 2, sleeperLen / 2].map((o) => railPoint(rt, Math.max(0, s0), o)[1]); return t > railPoint(rt, Math.max(0, L - 8 - 2 * STUD - sleeperW / 2), 0)[1] && t < Math.max(...at(L)) + 8; });
  const cutTies = () => tieYs().filter((t) => Math.min(...frogs.map((f) => Math.abs(t - f.pt[1]))) > p.checkRailLen / 2 + 12 && t < baseY1 - 48 && (scadParity() || !throughEnd(t)));
  const cutsFor = (n: number) => {
    const ts = cutTies();
    if (n <= 1 || ts.length === 0) return [];
    // (each tie cut once: two of these nearest the same tie made it twice, and between the two a part that was nothing but
    // the joint's tongues and pegs, both ways round, in the parts either side of it)
    return [...new Set(Array.from({ length: n - 1 }, (_, k) => {
      const target = baseY0 + ((baseY1 - baseY0) * (k + 1)) / n, d = ts.map((t) => Math.abs(t - target));
      return ts[d.indexOf(Math.min(...d))];
    }))];
  };
  const planOk = (cs: number[]) => { const b = [baseY0, ...cs, baseY1]; return b.slice(0, -1).every((y, k) => fits(y - 4, b[k + 1] + 4)); };
  let baseCuts: number[] = [];
  for (let n = 1; ; n++) { if (n > 6) { baseCuts = cutsFor(6); break; } if (planOk(cutsFor(n))) { baseCuts = cutsFor(n); break; } }

  // Each route's own sleepers (arc lengths), counting back from its end.
  // (Ties past the frog: Square to each route) A route's own tie at s, cut short on the side (or sides) another route is
  // on: how far it reaches there from the route's centre line, whole studs back from the sleeper's end until its corners
  // are on its own side of the line midway to that route (so two routes' ties never overlap nor run under each other's
  // rails, and no stud on one is cut). undefined: none fits (before the frog, the other's rail still between its own;
  // or so near it that the tie would stop short of its own rail): the long ties carry on there.
  const perRoute = p.tiesPastFrog === 'route' && !scadParity();
  const innerOf = (i: number) => (i === 0 ? [-1] : i === nRoutes - 1 ? [+1] : [-1, +1]);
  const ownReach = (i: number, s: number): number | undefined => {
    const rt = routes[i];
    if (s < 0 || s > routeLength(rt) || latOthers(i, railPoint(rt, s, 0)) < 2 * G + 1) return undefined;
    for (let r = sleeperLen / 2; r >= G + 3.9; r -= STUD)
      if (innerOf(i).every((sd) => [-sleeperW / 2, sleeperW / 2].every((ds) => latOthers(i, railPoint(rt, s + ds, sd * r)) >= r + 0.5))) return r;
    return undefined;
  };
  /** (a route tie's reach across, lo to hi: the whole sleeper, or cut short towards the other routes) */
  const routeTieSpan = (i: number, s: number): [number, number] => {
    const r = perRoute ? ownReach(i, s) ?? sleeperLen / 2 : sleeperLen / 2, inner = innerOf(i);
    return [inner.includes(-1) ? -r : -sleeperLen / 2, inner.includes(1) ? r : sleeperLen / 2];
  };
  const routeTieSs = (i: number) => {
    const rt = routes[i], acc: number[] = [];
    const inner = innerOf(i);
    for (let k = 0; ; k++) {
      const s = routeLength(rt) - 8 - 2 * STUD - sleeperW / 2 - k * swTiePitch;
      const ends = inner.flatMap((sd) => [-sleeperW / 2, sleeperW / 2].map((ds) => railPoint(rt, s + ds, sd * (G + 3.9 + 1))));
      const clearOther = perRoute ? ownReach(i, s) !== undefined : Math.min(...ends.map((e) => latOthers(i, e))) >= sleeperLen / 2 + 1;
      if (s < set0.sHeel || !clearOther) return acc;
      acc.push(s);
    }
  };
  const clearOfCuts = (rt: Route, ss: number[]) => ss.filter((s) => Math.min(1e9, ...baseCuts.map((c) => Math.abs(railPoint(rt, s, 0)[1] - c))) >= sleeperW + 2 * STUD);
  const tieCornersY = (i: number, s: number) => [-sleeperW / 2, sleeperW / 2].flatMap((ds) => routeTieSpan(i, s).map((o) => railPoint(routes[i], s + ds, o)[1]));
  /**
   * Is a long tie at y all past route i's end, its end connector's far corner too? By where the route's nearest to (0, y) a
   * branch turned well away looked still under way there: an R104 branch of 33.75 degrees, its end 42 mm before the tie,
   * had the tie made long enough to reach under it, out into the track beside (481 mm3 of it in the next switch's part).
   */
  const endTopY = routes.map((rt) => Math.max(...[-sleeperLen / 2, 0, sleeperLen / 2].map((o) => railPoint(rt, routeLength(rt), o)[1])));
  const pastEnd = (i: number, y: number) => !scadParity() && y - sleeperW / 2 > endTopY[i];
  /** (a long tie's reach at y under every route that hasn't come to its end connector there: longTieSpan's, with each route's own ties cut short) */
  const longSpanOf = (y: number): [number, number] | undefined => {
    const open = routes.map((_, i) => i).filter((i) => !pastEnd(i, y) && sOf(routes[i], [0, y]) <= routeLength(routes[i]) - 8 - 2 * STUD - sleeperW / 2);
    if (!open.length) return undefined;
    const dys = [-sleeperW / 2, sleeperW / 2];
    return [Math.min(...open.flatMap((i) => dys.map((dy) => railCross(routes[i], -G, y + dy)[0]))) - 12, Math.max(...open.flatMap((i) => dys.map((dy) => railCross(routes[i], +G, y + dy)[0]))) + 12];
  };
  let routeTieList = routes.map((rt, i) => clearOfCuts(rt, routeTieSs(i)));
  let longTieYs: number[];
  if (scadParity()) {
    // (switch.scad's: the long ties stop short of the first route's own sleeper, whichever route that is)
    const firstRouteY = Math.min(1e9, ...routeTieList.flatMap((ss, i) => ss.flatMap((s) => tieCornersY(i, s))));
    longTieYs = tieYs().filter((y) => y + sleeperW / 2 + 2 * STUD <= firstRouteY + 0.01 || baseCuts.some((c) => Math.abs(c - y) < 0.01));
  } else if (perRoute) {
    // (the long ties only as far as a route can't have a tie of its own yet, cut short: to the frog and a little past
    // it, where the rails are still too close. Each route's own start as soon after the last of those as they clear it
    // (half a stud, at the corner nearest it: square to a route that has turned, they can't keep the full gap), and
    // keep clear of a long tie kept further on at a cut)
    longTieYs = tieYs().filter((y) => baseCuts.some((c) => Math.abs(c - y) < 0.01) || routes.some((rt, i) => !pastEnd(i, y) && ownReach(i, sOf(rt, [0, y])) === undefined && sOf(rt, [0, y]) <= routeLength(rt) - 8 - 2 * STUD - sleeperW / 2));
    // (clear of each long tie as it lies, by half a stud: the tie's outline and the long tie's corners, each off the other)
    const gap = STUD / 2 - 0.01, spans = longTieYs.map((y) => [y, ...(longSpanOf(y) ?? [0, 0])]);
    const clearOfLong = (i: number, s: number) => {
      const P = routePose(routes[i], s), [lo, hi] = routeTieSpan(i, s), hw = sleeperW / 2;
      const edge: Pt[] = [];
      for (let o = lo; o <= hi + 1e-6; o += 4) for (const dy of [-hw, hw]) edge.push(poseToWorld(P, [o, dy]) as Pt);
      return spans.every(([y, xl, xr]) => xr <= xl || (edge.every((q) => q[0] < xl - gap || q[0] > xr + gap || Math.abs(q[1] - y) > hw + gap)
        && [xl, xr].every((x0) => [-hw, hw].every((dy) => { const l = worldToPose(P, [x0, y + dy]); return l[0] < lo - gap || l[0] > hi + gap || Math.abs(l[1]) > hw + gap; }))));
    };
    routeTieList = routeTieList.map((ss, i) => ss.filter((s) => clearOfLong(i, s)));
  } else {
    // (the long ties carry on as long as any route can't have sleepers of its own yet (still too near another), as a
    // real turnout's do; the routes' own sleepers start after them: stopping them at the first route's own sleeper
    // left the other route bare there, a gap of several sleepers)
    const ownOk = (i: number, y: number) => {
      if (pastEnd(i, y)) return true;
      const rt = routes[i], sp = sOf(rt, [0, y]), inner = i === 0 ? [-1] : i === nRoutes - 1 ? [+1] : [-1, +1];
      const ends = inner.flatMap((sd) => [-sleeperW / 2, sleeperW / 2].map((ds) => railPoint(rt, sp + ds, sd * (G + 3.9 + 1))));
      return Math.min(...ends.map((e) => latOthers(i, e))) >= sleeperLen / 2 + 1;
    };
    longTieYs = tieYs().filter((y) => baseCuts.some((c) => Math.abs(c - y) < 0.01) || routes.some((_, i) => !ownOk(i, y)));
    const lastLong = Math.max(-1e9, ...longTieYs);
    routeTieList = routeTieList.map((ss, i) => ss.filter((s) => Math.min(...tieCornersY(i, s)) >= lastLong + sleeperW / 2 + 2 * STUD - 0.01));
  }
  const routeServed = (i: number, y: number) => {
    const rt = routes[i], sp = sOf(rt, [0, y]), L = routeLength(rt);
    // (each route's own ties cut short: they come nearer the long ties, which still reach under every route)
    return pastEnd(i, y) || sp > L - 8 - 2 * STUD - sleeperW / 2 || (!perRoute && routeTieList[i].some((s) => Math.abs(sp - s) < sleeperW + 2 * STUD));
  };
  const longTieSpan = (y: number): [number, number] | undefined => {
    const open = routes.map((_, i) => i).filter((i) => !routeServed(i, y));
    if (!open.length) return undefined;
    const dys = [-sleeperW / 2, sleeperW / 2];
    return [Math.min(...open.flatMap((i) => dys.map((dy) => railCross(routes[i], -G, y + dy)[0]))) - 12,
      Math.max(...open.flatMap((i) => dys.map((dy) => railCross(routes[i], +G, y + dy)[0]))) + 12];
  };
  const endPoses = routes.map((rt) => routePose(rt, routeLength(rt)));
  const inEndKeepout = (q: Pt) => {
    const m = TRACK_DEFAULTS.studD / 2;
    return endPoses.some((e) => { const l = localOf(e, q); return l[1] > -(8 + 2 * STUD) - m && Math.abs(l[0]) < sleeperLen / 2 + 4 + m; });
  };
  const nearCheckRail = (q: Pt, lats: number[], r: number) => checkList.some((cr) => {
    if (!(Math.abs(q[1] - cr[4]) <= (nRoutes === 2 ? p.checkRailLen + 10 : cr[6] - cr[5] + 20))) return false;
    const sp = sOf(routes[cr[0]], q);
    const hl = nRoutes === 2 ? p.checkRailLen / 2 : (cr[6] - cr[5]) / 2;
    const d = Math.abs(sp - (nRoutes === 2 ? cr[1] : (cr[5] + cr[6]) / 2));
    const cw = p.checkRailW / 2 + r + (d > hl - 4 - r ? p.checkRailFlare : 0);
    return d <= hl + r && Math.abs(lats[cr[0]] - (cr[2] + p.checkRailW / 2)) < cw;
  });
  // Points sets too close: one set's points reach into the next one's (a
  // three-way at a large radius). switch.scad builds them anyway, clashing.
  const warnings = sets.flatMap((v) => v.warnings);
  // Notes on the options chosen (not problems with the switch's layout, as the warnings are, which make a
  // switch a network piece): the throw's actions, the stand and the prototype blades are built on the plate-style points
  const notes: string[] = [];
  if (p.mechStyle !== 'plates' && ((p.throwAction ?? 'detent') !== 'detent' || p.throwStand || p.bladeStyle === 'prototype'))
    notes.push("the over-centre spring, the switch stand and the prototype blades are only built with blades on top: left out");
  else if (p.mechStyle === 'plates') {
    const one3 = (sets as SetLike[]).some((v) => v.three && !v.three.own), own3 = (sets as SetLike[]).some((v) => v.three?.own);
    if (p.throwAction === 'overcentre' && one3)
      notes.push("a three-way's points have three positions: the over-centre spring has two, so it's left out (they click on the lever instead)");
    if ((p.throwAction === 'overcentre' || p.throwAction === 'snap') && own3)
      notes.push("a three-way's blades with a lever each click on their levers: the over-centre spring and the snap clamp are left out");
    if (p.throwAction === 'overcentre' && p.throwStand)
      notes.push("a switch stand locks the points at each end, so a train can't push them over: the over-centre spring is left out");
    if (!ocFits(p) && (sets as SetLike[]).some((v) => !v.three)) {
      if (p.throwNail) { if (!p.throwBt && !p.nailNoSpring) notes.push("narrow-gauge points have no room for the over-centre spring between their rails: it's left out, and the nail switch stays set by friction"); }
      else if (p.throwAction === 'overcentre' && !p.throwStand) notes.push("narrow-gauge points have no room for the over-centre spring between their rails: it's left out (they click on the lever instead)");
    }
    if (p.throwStand && one3)
      notes.push("a switch stand locks at its two ends: a three-way's middle (straight) position is with the handle upright, not locked");
    if (p.throwAction === 'snap' && one3)
      notes.push("a three-way's points have three positions: the snap clamp has two, so it's left out (they click on the lever instead)");
    if (p.throwAction === 'snap' && p.throwStand)
      notes.push("a switch stand locks the points at each end, so a train can't push them over: the snap clamp is left out");
  }
  if (p.pointBlades === 1 && p.mechStyle === 'plates' && sets.some((v) => 'three' in v)) notes.push("a three-way's points keep both blades: one blade can't steer three ways");
  if (!planOk(baseCuts)) warnings.push(`the switch doesn't fit the ${p.printBedX} x ${p.printBedY} print bed even when split across: it may be too wide`);
  const bySetY = [...sets].sort((a, b) => a.toeY - b.toeY);
  for (let k = 0; k + 1 < bySetY.length; k++)
    if (bySetY[k + 1].toeY - 2 < bySetY[k].pointsEndY && !((bySetY[k] as SetLike).three?.own && (bySetY[k + 1] as SetLike).three?.own && bySetY[k].sToe === bySetY[k + 1].sToe))
      warnings.push(`two points sets overlap (one's points end at y ${bySetY[k].pointsEndY.toFixed(1)}, the next one's start at ${bySetY[k + 1].toeY.toFixed(1)}): move the second set further along`);
  // (the plate-style blades lie on plates on the bed, reaching in to the slider's posts: another route's rail between a set's
  // stock rails, toe to heels (a tandem's first branch through its second points), runs through them. Each plate is cut
  // clear of it, its pin and post moved to keep it strong (fdbLayout); where that can't be done, say so)
  // (the other rails near each set's points: the rest of the switch's routes', and other track's)
  const railsNear = (v: SetLike) => {
    const own = v.three ? [v.three.S, v.three.L, v.three.R] : [v.ra, v.rb];
    const rails: [Route, number, number][] = [];
    routes.forEach((rt, i) => { if (!own.includes(rt)) for (const o of [-G, G]) rails.push([rt, o, isStock(i, o) ? 0 : railFixS(i, o) + p.pointClearance]); });
    // (other track's rails at its own gauge, mixed gauges)
    for (const rt of foreign) for (const o of [-railOffsetOf(rt, G), railOffsetOf(rt, G)]) rails.push([rt, o, 0]);
    // (a dual-gauge route's third rail between the points' own rails (extrarails.ts: it runs on through points whose branch
    // leaves on its side): the blades' plates are kept clear of it, as of any other rail there)
    for (const rt of own) { const o = thirdRailAt(rt, v.sHeel, p.gaugeStuds); if (o !== undefined) rails.push([rt, o, 0]); }
    return rails;
  };
  // (other track across the blades: notched near the heels, as a double slip's; else blocked)
  for (const v of sets as SetLike[]) if (!v.three) {
    // (beside other track, the same blades against the same rails asked again for each place a lever's tried in
    // (network.ts), every half mm along every rail of track that runs the length of a yard: worked out once, by the
    // other track near the points (the same list each try), as the plates' layout below is)
    const rails = railsNear(v), memo = foreign.length ? crossMemo.get(foreign) ?? new Map<string, ReturnType<typeof bladeCrossings>>() : undefined;
    if (memo) crossMemo.set(foreign, memo);
    const cr = [[v.ra, -G], [v.rb, +G]].map(([rt, o], b) => {
      const ask = () => bladeCrossings(rt as Route, o as number, v.sToe, heelOf(v, b), rails, p.pointThrow);
      if (!memo) return ask();
      const key = JSON.stringify([o, v.sToe, heelOf(v, b), p.pointThrow, (rt as Route).start, (rt as Route).segments, rails.map(([r, ro, s0]) => [foreign.indexOf(r) >= 0 ? foreign.indexOf(r) : [r.start, r.segments], ro, s0])]);
      let got = memo.get(key);
      if (!got) { got = ask(); memo.set(key, got); }
      // (its notches a list of this plan's own)
      return { blocked: got.blocked, notches: got.notches.map((n) => ({ ...n })) };
    });
    v.notches = cr.map((x) => x.notches); v.crossBlocked = cr.some((x) => x.blocked);
  }
  if (p.mechStyle === 'plates') {
    // (a lip over the blades' fronts: rigid ones (simple, not prototype) have none, on ballast or (the bed 3.9 up,
    // SHALLOW_SLIDER) on track alone: the bed's top is below the stock rail's foot's top, and their plates are kept off the
    // stock rail's foot at the front (fdbBladePart's flare), down to a sliver there with nothing for it to hold)
    const lipOff = fdbLipOn(p) && !fdbSprung(p) && p.bladeStyle !== 'prototype' && g.bedTop + p.pointClearance < PLATE_H + 2.0, lipOn = fdbLipOn(p) && !lipOff;
    (sets as SetLike[]).forEach((v) => {
      const rails = railsNear(v);
      // (with other points' plates beside them, the same layout asked for again and again as network.ts tries the lever's
      // places (its offset changes nothing here): worked out once)
      // (and so without them, by the other track near the points (foreign: the same list for each try): a double slip's
      // and an X yard's levers are tried in a few hundred places, each the same layout, and that took minutes)
      const memos = keepOut.length ? fdbMemo : fdbMemoNear, by = keepOut.length ? keepOut : foreign.length ? foreign : undefined;
      if (by) {
        const memo = memos.get(by) ?? new Map<string, FdbBladeLayout[]>(), key = JSON.stringify([v.sToe, v.sHeel, v.heels, v.throwY, v.fdbTravel, v.toeY, v.pointsEndY, v.fixed, v.notches, p, routes.map((r) => [r.start, r.segments, r.extra?.dual ? [r.extra.dualShared, r.extra.dualStuds, r.extra.from, r.extra.to] : 0])]);
        if (!memo.has(key)) memo.set(key, fdbLayout(v, p, rails, keepOut));
        memos.set(by, memo);
        v.fdb = memo.get(key)!.map((f) => ({ ...f }));
      } else v.fdb = fdbLayout(v, p, rails, keepOut);
      const why = v.fdb.find((f, b) => f.blocked && b !== v.fixed)?.blocked;
      // (a network's piece says it in its own words, where the points are)
      if (why && !foreign.length) warnings.push(`another route's rail runs between a set of points' stock rails (a tandem's first branch through its second points), and ${why}: move the second points further along, or use 'tines' points`);
      // (sprung blades, or rigid ones with bladeLip 'front': the lip over each moving plate's front, unless other track's rail runs too near it)
      if (lipOn) v.fdb.forEach((f, b) => { if (b !== v.fixed && !f.blocked) f.lip = sprungLipFits(v, b, p, f); });
    });
    if (lipOff) notes.push("rigid blades have no lip over the front (rigid, realistic ones do): their plates are kept off the stock rail's foot, too narrow at the front to hold (their pins keep the snap lip)");
    if (sets.some((v) => v.fdb!.some((f) => f.lip === false)))
      notes.push(fdbSprung(p) ? "a sprung blade's front has no lip to hold it down: another track's rail runs too near it"
        : "a blade's front has no lip to hold it down: another track's rail runs too near it (its pin keeps its snap lip)");
  }
  // (a set's arm under other track, past its stock rail (network.ts moves a boxed-in lever out past it): the slider
  // goes under that track in a closed tunnel, the bed's top no higher than its sleepers'; with blades on top in two
  // parts (fdbSplit), the posts' opening clear of every rail. Else it can't: its tunnel or groove would cut the rails)
  const footHw = 3.9 + p.pointClearance;
  const railIn = (rails: [Route, number, number][], x0: number, x1: number, y0: number, y1: number) => rails.some(([rt, o, s0]) => {
    for (let t = Math.max(0, s0), L = routeLength(rt); t <= L; t += 0.5) {
      const q = railPoint(rt, t, o);
      if (Math.hypot(Math.max(x0 - q[0], 0, q[0] - x1), Math.max(y0 - q[1], 0, q[1] - y1)) < footHw) return true;
    }
    return false;
  });
  const fRails: [Route, number, number][] = foreign.flatMap((rt) => [[rt, -railOffsetOf(rt, G), 0], [rt, railOffsetOf(rt, G), 0]] as [Route, number, number][]);
  // (the snap clamp's place between the blades, before the slider's worked out: its post is on it)
  const clampAsked = p.mechStyle === 'plates' && p.throwAction === 'snap';
  if (clampAsked) for (const v of sets as SetLike[]) if (!v.three) v.snap = snapPlace(v, p);
  for (const v of sets as SetLike[]) {
    // (BrickTracks' stand: a nail switch's slider, no spring, run out both sides to the stand's eyes)
    if (p.throwBt && p.mechStyle === 'plates' && (!v.three || v.three.own)) { v.nail = true; v.bt = true; v.stand = false; continue; }
    if (p.throwNail && p.mechStyle === 'plates' && (!v.three || v.three.own)) { v.nail = true; v.stand = false; continue; }
    const xIn = v.throwStockX + v.throwDir * 2 * 3.9, xOut = v.leverX + v.throwDir * 10;
    v.under = fRails.length > 0 && railIn(fRails, Math.min(xIn, xOut), Math.max(xIn, xOut), v.throwY - 3, v.throwY + 3);
    // (blades on top, no room for a throw: its arm under other track, or its lever on other track's sleepers, where that
    // track's trains run over it (a double slip's, in its middle): a nail switch instead, unless asked for the slider)
    // (the lever on other track's sleepers, or its arm across that track's four-foot, between or over its rails)
    const lat = (q: Pt) => Math.min(...foreign.map((rt) => Math.abs(routeLat(rt, q))));
    let onOther = foreign.length > 0 && Math.min(lat([v.leverX, v.throwY]), lat([v.leverX, v.leverY])) < sleeperLen / 2 + 2;
    for (let x = xIn; foreign.length && !onOther && v.throwDir * (x - v.leverX) <= 0; x += v.throwDir * 2) if (lat([x, v.throwY]) < G + HEAD_HW + 1) onOther = true;
    if ((p.throwNail || ((v.under || onOther) && (p.boxedThrow ?? 'slider') === 'nail')) && p.mechStyle === 'plates' && !v.three) { v.nail = true; v.under = false; v.stand = false; continue; }
    if (!v.under) continue;
    const roof = g.bedTop <= PLATE_H + 1e-6 && g.cavityTop <= g.bedTop - 0.3;
    if (p.mechStyle !== 'plates' || !roof) { v.underOk = roof; continue; }
    const sp = fdbSplit(v, p), own = v.three ? [v.three.S, v.three.L, v.three.R] : [v.ra, v.rb];
    // (the stock rails, a single-point switch's fixed rail, and the rest)
    const rails: [Route, number, number][] = [...own.flatMap((rt) => [[rt, -G, v.sHeel], [rt, G, v.sHeel]] as [Route, number, number][]),
      [v.three ? v.three.L : v.rb, -G, 0], [v.three ? v.three.R : v.ra, G, 0],
      ...(v.fixed !== undefined ? [[v.fixed === 0 ? v.ra : v.rb, v.fixed === 0 ? -G : G, v.sMate!] as [Route, number, number]] : []), ...railsNear(v)];
    v.underOk = !railIn(rails, sp.o0, sp.o1, v.throwY - sp.hw, v.throwY + sp.hw);
  }
  // (not with a switch stand (said above). No room between the blades (sprung ones' plates; other track): on the
  // lever's arm, if there's room there. Else the lever clicks, as without it, and it's said; a nail switch keeps the
  // over-centre spring.)
  if (clampAsked) {
    for (const v of sets as SetLike[]) {
      if (v.three || v.stand) v.snap = undefined;
      else if (!v.snap) v.snap = snapOnArm(v, p);
    }
    if ((sets as SetLike[]).some((v) => !v.three && !v.stand && !v.snap)) notes.push(
      "there's no room for a set of points' snap clamp, between its blades (sprung blades' plates, or other track, too near) or on its lever's arm (a bracket, ballast's narrower arm, or the lever too near the track): its lever clicks instead (a nail switch keeps the over-centre spring)");
  }
  // (a nail switch: no arm out to a lever, no steps round it)
  sets.forEach((v, k) => { if ((v as SetLike).nail) { v.corner = false; v.leverY = v.throwY; Object.assign(setData[k], { armX0: v.throwStockX, armX1: v.throwStockX, leverY: v.throwY, ...throwStepsData(v, g, false) }); } });
  return {
    warnings, notes,
    p, g, G, tc, sleeperW, sleeperLen, routes, nRoutes, specs, sets, others, latOthers, isStock, railFixS, frogs, checkList,
    setData, tieYs, baseXRange, baseY0, baseY1, baseCuts, routeTieList, longTieYs, longTieSpan, routeServed, perRoute, routeTieSpan, endPoses,
    inEndKeepout, nearCheckRail, railCross,
  };
}
export type SwitchPlan = ReturnType<typeof switchPlan>;

/**
 * (throw_ballast) The ballast's steps round a set's lever arm, on the stud
 * grid, a stud wider each step down: step_rect(k) for the mid step (k = 0)
 * and the buddy (k = 1), as [x0, x1, y0, y1] in the switch's frame, and the
 * outermost x (set_data[9]). Undefined when they're off.
 */
function throwStepsData(v: { throwY: number; leverX: number; throwDir: number; throwStockX: number }, g: ReturnType<typeof switchGlobals>, on: boolean) {
  if (!on) return { steps: undefined };
  const ya = Math.max(0, Math.floor((v.throwY - g.armW / 2) / STUD) * STUD - STUD), yb = Math.ceil((v.throwY + g.armW / 2) / STUD) * STUD + STUD;
  const xo = v.throwDir * (Math.ceil((v.throwDir * (v.leverX + v.throwDir * 10)) / STUD) * STUD + STUD);
  const rect = (k: number): [number, number, number, number] => {
    const x = xo + v.throwDir * k * STUD;
    return [Math.min(v.throwStockX, x), Math.max(v.throwStockX, x), Math.max(0, ya - k * STUD), yb + k * STUD];
  };
  return { steps: { ya, yb, xOuter: xo + (g.buddy ? v.throwDir * STUD : 0), rect, buddy: g.buddy } };
}

/** dedupe(pts, acc): add the points of pts not within a stud (+0.5) of one already taken (gap: or this, studpitch.ts). */
function dedupe(pts: Pt[], acc: Pt[] = [], gap = TRACK_DEFAULTS.studD + 0.5): Pt[] {
  const out = [...acc];
  for (const q of pts) if (Math.min(1e9, ...out.map((a) => norm(sub(a, q)))) >= gap) out.push(q);
  return out;
}

/** The track-only switch base, as switch_base() with part = "all" (unsplit). */
/** The track-only switch base, as switch_base() with part = "all" (unsplit). parts, if given, gets the main parts by name (for checks). */
export function switchBase(s: Scad, plan: SwitchPlan, parts?: Record<string, Man>): Man {
  return switchGeometry(s, plan).base(parts);
}

/** OpenSCAD's sphere(r, $fn) as a solid: the hull of its rings of points (it's convex). */
function sphereScad(s: Scad, r: number, fn: number, scaleZ = 1): Man {
  const rings = Math.floor((fn + 1) / 2), pts: Vec3[] = [];
  for (let i = 0; i < rings; i++) {
    const phi = (180 * (i + 0.5)) / rings;
    for (let j = 0; j < fn; j++) pts.push([r * sind(phi) * cosd((360 * j) / fn), r * sind(phi) * sind((360 * j) / fn), scaleZ * r * cosd(phi)]);
  }
  return s.w.Manifold.hull(pts);
}

/** Everything switch.scad builds for a switch: the base and each set's moving parts. */
/** extraCuts: cut from the base too (in its frame: hand-widened flangeways). */
export function switchGeometry(s: Scad, plan: SwitchPlan, extraCuts: Man[] = []) {
  const { p, g, G, routes, nRoutes, sets, sleeperW, sleeperLen } = plan;
  const t = new Track(s, { ...TRACK_DEFAULTS, gaugeStuds: p.gaugeStuds, studH: p.studH, studFit: p.studFit ?? TRACK_DEFAULTS.studFit, antistudFit: p.antistudFit });
  const tc = t.c, c = p.pointClearance;
  const railTop = PLATE_H + 6.4, endTrim = 4, stemHw = 2.5;
  const pieceBottomZ = g.pieceBottomZ, bedTop = g.bedTop, partZ0 = g.layerZ0;
  // (where the pockets stop: on the floor under the moving parts, or through to the bottom as switch.scad's)
  const floorZ = p.mechFloor !== undefined ? g.layerZ0 - p.pointClearance : pieceBottomZ - 1;
  const W = s.w;
  /** A section swept up at 45 degrees toward side dir (+1/-1 in x), h high: it and all it passes over (each edge's sweep, exact). */
  const shadow45 = (cs: CS, dir: number, h: number): CS => {
    const v: Vec2 = [dir * h, h];
    return W.CrossSection.union([cs, ...(cs.toPolygons() as Vec2[][]).flatMap((pg) => pg.map((q, k) => {
      const r = pg[(k + 1) % pg.length];
      return W.CrossSection.hull([[q, r, [q[0] + v[0], q[1] + v[1]], [r[0] + v[0], r[1] + v[1]]]]);
    }))]);
  };
  const sq = (size: Vec2, at: Vec2 = [0, 0]) => s.square(size).translate(at);
  const sweep = (cs: CS, rt: Route, s0 = 0, s1 = Infinity) => sweepRoute(s, cs, rt, s0, s1);
  const atPose = (m: Man, ps: Pose) => T(R(m, [0, 0, ps[2]]), [ps[0], ps[1], 0]);
  const cube = (size: Vec3, at: Vec3) => T(s.cube(size), at);
  const circle = (r: number, fn: number, at: Pt = [0, 0]) => W.CrossSection.circle(r, fn).translate(at);
  const rot2 = (cs: CS, cpt: Pt, a: number) => cs.translate([-cpt[0], -cpt[1]]).rotate(a).translate(cpt);
  const rot3 = (m: Man, cpt: Pt, a: number) => T(R(T(m, [-cpt[0], -cpt[1], 0]), [0, 0, a]), [cpt[0], cpt[1], 0]);

  // ---------- cross-sections ----------
  const rail2d = (o: number) => s.polygon(RAIL_PROFILE.map(([x, y]) => [x + o, y + PLATE_H] as Vec2));
  const blade2d = (o: number) => {
    // (no wider than its stem: on ballast the rail's foot is above the bed, and it would catch going in through the slot)
    let cs = rail2d(o).intersect(scadParity() ? sq([10, 10], [o - 5, bedTop]) : sq([2 * stemHw, 10], [o - stemHw, bedTop]));
    // (switch.scad's flange over the slot is wider than the slot: the points couldn't go in from below past it)
    if (bedTop > PLATE_H && scadParity()) cs = cs.add(sq([6.2, 0.6], [o - 3.1, bedTop]));
    return cs;
  };
  const flangeBand2d = (o: number, side: number) => {
    const x0 = o + side * HEAD_HW;
    return sq([p.flangeway, p.flangewayDepth + 5], [Math.min(x0, x0 + side * p.flangeway), railTop - p.flangewayDepth]);
  };

  // ---------- a points set's machinery, in plan ----------
  type SetV = PointsSetValues & { three?: ThreeWay };
  // a blade's route (its rail is the blade) and the route whose stock rail it lies against
  const bRt = (v: SetV, b: number) => (v.three ? v.three.S : b === 0 ? v.ra : v.rb);
  const bOther = (v: SetV, b: number) => (v.three ? (b === 0 ? v.three.L : v.three.R) : b === 0 ? v.rb : v.ra);
  const bO = (b: number) => (b === 0 ? -G : +G);
  const bSide = (b: number) => (b === 0 ? +1 : -1);
  const bHeel = (v: SetV, b: number): Pt => (b === 0 ? railPoint(v.ra, v.sBpiv, -G) : rotAbout(railPoint(v.rb, v.sBpiv, +G), v.pivotPt, -v.throwAng));
  const fdb = p.mechStyle === 'plates';
  /** The blades that move (a single-point switch's one; else both). */
  const blades = (v: SetV) => [0, 1].filter((b) => b !== v.fixed);
  /** the sprung blades (SPRUNG): no bracket to hold them down; they sit on studs. */
  const sprung = fdbSprung(p);
  /** a lip over the blades' fronts (sprung, or bladeLip 'front'), and its sizes (LIP, LIP_RIGID) */
  const lipOn = fdbLipOn(p), LP = lipOf(p);
  /** The slider bar's width: with sprung blades on track alone narrower, to pass between the underside's stud rows (SPRUNG_SLIDER). */
  const rodW = sprungLow(p) ? SPRUNG_SLIDER.rodW : FDB.rodW;
  /** The blade plates' thickness; where the slider's posts reach up to (into the post's hole, or the sprung blades' spring pocket). */
  const SP = sprungOf(p), plateT = fdbPlateT(p), postTop = bedTop + c + (sprung ? SP.pocketH - 0.3 : FDB.plateT - 0.2);
  const stockFootCut = (v: SetV) => fdb ? s.union([]) : s.union([0, 1].map((b) => {
    const side = bSide(b), face = bO(b) + side * HEAD_HW;
    return sweep(sq([10, bedTop + 3 - floorZ], [side > 0 ? face : face - 10, floorZ]), bOther(v, b), v.sToe - 2, v.sHeel + g.discR);
  }));
  const bladeStem = (v: SetV, rt: Route, o: number, other: Route, oStock: number) => {
    const side = oStock < 0 ? 1 : -1, face = oStock + side * (HEAD_HW + c);
    return s.intersection(
      sweep(sq([2 * stemHw, bedTop - partZ0], [o - stemHw, partZ0]), rt, v.sToe, v.sHeel - c),
      sweep(sq([30, 20], [side > 0 ? face : face - 30, partZ0 - 1]), other, 0, v.sHeel + 5));
  };
  const tines2d = (v: SetV) => {
    const d = sub(v.tineTip, v.pivotPt), u = mul(d, 1 / norm(d)), n: Pt = [u[1], -u[0]];
    return W.CrossSection.union([-1, 1].map((k) => {
      const off = mul(n, (k * (g.tineGap + p.springThickness)) / 2);
      const a = add(add(v.pivotPt, mul(u, g.discR * 0.5)), off), tt = add(v.tineTip, off);
      return W.CrossSection.hull([circle(p.springThickness / 2, 12, a), circle(p.springThickness / 2, 12, tt)]);
    }));
  };
  const heelBar2d = (v: SetV) => W.CrossSection.hull([0, 1].map((b) => {
    const h = bHeel(v, b), d = sub(v.pivotPt, h);
    return circle(g.heelBarW / 2, 24, add(h, mul(d, (g.heelBarW / 2 - HEAD_HW) / norm(d))));
  }));
  const offR = (cs: CS, r: number) => cs.offset(r, 'Round', 2, frags(r));

  // The points' moving parts ("units"), modelled as assembled for the
  // right-hand route; each turns about its pivot from 0 (right-hand route)
  // to swing (left-hand route). One piece: both blades on a heel bar.
  // Two pieces: each blade on its own pivot, inward of its rail line, with
  // its own disc, tines and slider post.
  interface Unit {
    pivot: Pt; swing: number; discR: number;
    /** blades on it: [blade, its angle as modelled] */
    blades: [number, number][];
    heelBar: boolean; tineTip: Pt; postX: number;
  }
  // (two-piece: each blade's pivot level with its heel, so no part of the
  // blade swings out past it into the stock rail, and far enough inside the
  // rail line for its disc to clear the fixed rail's foot that carries on
  // from the heel)
  const PIVOT_IN = pivotIn(c);
  const unitsCache = new Map<SetV, Unit[]>();
  const units = (v: SetV): Unit[] => {
    let us = unitsCache.get(v);
    if (us) return us;
    if (p.pointsPieces === 1 && !v.three)
      us = [{ pivot: v.pivotPt, swing: v.throwAng, discR: g.discR, blades: [[0, 0], [1, -v.throwAng]], heelBar: true, tineTip: v.tineTip, postX: v.postX[0] }];
    else {
      // (a three-way's slider goes half its travel each way from the middle,
      // straight, where both blades are closed; the closed blade's spring
      // takes the extra travel, the plate-style way)
      const L = v.three ? v.three.half : v.leverTravel, pre = p.springPreload;
      us = [0, 1].map((b): Unit => {
        const rt = bRt(v, b), o = bO(b), inward = bSide(b) * PIVOT_IN;
        const sp = v.sHeel - c;
        const pivot = railPoint(rt, sp, o + inward);
        const tipY = v.yS + 2, tip = railPoint(rt, routeSOf(rt, [0, tipY], 0, -1, 26), o + inward);
        const arm = norm(sub(tip, pivot)) - postL / 2;
        // open: the tines unloaded, centred on the post; closed: the post
        // presses them by the preload. So the swing takes the slider's
        // travel less the preload.
        const swing = ((L - pre) / arm) * (180 / Math.PI);
        const open = b === 0 ? 0 : -swing; // modelled as for the right-hand route: blade 0 closed, blade 1 open
        const tineTip = rotAbout([tip[0], tipY], pivot, open);
        return { pivot, swing, discR: DISC2_R, blades: [[b, open]], heelBar: false, tineTip, postX: tineTip[0] - (b === 0 ? pre + (v.three ? v.three.half : 0) : 0) };
      });
    }
    unitsCache.set(v, us);
    return us;
  };
  const unitTines2d = (u: Unit) => {
    const d = sub(u.tineTip, u.pivot), uu = mul(d, 1 / norm(d)), n: Pt = [uu[1], -uu[0]];
    return W.CrossSection.union([-1, 1].map((k) => {
      const off = mul(n, (k * (g.tineGap + p.springThickness)) / 2);
      const a = add(add(u.pivot, mul(uu, u.discR * 0.5)), off), tt = add(u.tineTip, off);
      return W.CrossSection.hull([circle(p.springThickness / 2, 12, a), circle(p.springThickness / 2, 12, tt)]);
    }));
  };
  const bladePlan = (v: SetV, b: number, at: number, pivot: Pt): CS => (b === 0
    ? rot3(bladeStem(v, bRt(v, 0), -G, bOther(v, 0), -G), pivot, at)
    : rot3(bladeStem(v, bRt(v, 1), +G, bOther(v, 1), +G), pivot, at)).project();
  // (a blade on its own: an arm from its heel in to its pivot's disc, as the heel bar is for both; without it the blade
  // and its disc and tines were two loose bits)
  const unitArm2d = (v: SetV, u: Unit) => {
    const [b, at] = u.blades[0], h = rotAbout(railPoint(bRt(v, b), v.sHeel - c, bO(b)), u.pivot, at), d = sub(u.pivot, h);
    return W.CrossSection.hull([circle(g.heelBarW / 2, 24, add(h, mul(d, (g.heelBarW / 2 - HEAD_HW) / norm(d)))), circle(g.heelBarW / 2, 24, u.pivot)]);
  };
  const pointsSweep2d = (v: SetV, m: number) => fdb ? fdbSlot2d(v, m) : W.CrossSection.union(units(v).flatMap((u) => {
    const rng = [0, u.swing];
    return [
      ...(u.heelBar ? [W.CrossSection.hull(rng.map((a) => rot2(offR(heelBar2d(v), m), u.pivot, a)))] : []),
      ...(u.heelBar ? [] : [W.CrossSection.hull(rng.map((a) => rot2(offR(unitArm2d(v, u), m), u.pivot, a)))]),
      circle(u.discR + m, 48, u.pivot),
      // (a three-way's closed blade's tines bend the extra half travel)
      W.CrossSection.hull(rng.map((a) => rot2(offR(u.heelBar ? tines2d(v) : unitTines2d(u), p.springPreload + (v.three ? v.three.half : 0) + m + 0.5), u.pivot, a))),
    ];
  }));
  const bladeSlots2d = (v: SetV, m: number) => {
    if (fdb) return W.CrossSection.union([]);
    const n = 8, parts: CS[] = [];
    for (const u of units(v))
      for (const [b, at] of u.blades) {
        const plan2 = bladePlan(v, b, at, u.pivot).offset(m, 'Miter', 1000);
        for (let k = 0; k <= n; k++) parts.push(rot2(plan2, u.pivot, (u.swing * k) / n));
      }
    return W.CrossSection.union(parts);
  };
  const pointsPockets = (v: SetV) => {
    if (fdb) return fdbPockets(v);
    const slots = bladeSlots2d(v, c);
    return s.union([
      T(s.extrude(W.CrossSection.union([pointsSweep2d(v, c), slots]), g.cavityTop - floorZ), [0, 0, floorZ]),
      T(s.extrude(slots, bedTop + 2 - floorZ), [0, 0, floorZ]),
      ...units(v).map((u) => T(s.cylinder(g.pivotPinUp + c + 0.01, (g.pivotPinD + 2 * c) / 2, (g.pivotPinD + 2 * c) / 2, 32), [u.pivot[0], u.pivot[1], g.cavityTop - 0.01])),
    ]);
  };
  const pointsBed = (v: SetV) => {
    const ov = sleeperLen / 2 - G;
    // (blades with a lip over the front: on under their lips, past the plates' fronts)
    const lipY = fdb && v.fdb!.some((f) => f.lip) ? Math.max(v.toeY - 1, 8 + c) - c - LP.thick - 0.5 : Infinity;
    const y0 = Math.min(lipY, v.toeY > 20 ? v.toeY - 2 : Math.min(v.toeY - 2, 7.9)), y1 = v.pointsEndY;
    // (each edge's strip inside its edge: drawn from the edge on in +x, the right one stood 0.01 past the sleepers'
    // ends (32.01 for 32), in the sleepers' ends of a track 8 studs beside the points. As it was when matching the OpenSCAD output)
    const thin = (x: number) => sq([0.01, bedTop], [x > 0 && !scadParity() ? x - 0.01 : x, 0]);
    return s.intersection(
      cube([400, y1 - y0, bedTop], [-200, y0, 0]),
      W.Manifold.hull([
        sweep(thin(-G - ov), v.ra, 0, v.sHeel + 10), sweep(thin(+G + ov), v.rb, 0, v.sHeel + 10),
        sweep(thin(+G + ov), v.ra, 0, v.sHeel + 10), sweep(thin(-G - ov), v.rb, 0, v.sHeel + 10),
      ]));
  };

  // ---------- rails ----------
  // (a rail ending on a curve: cut square to the track's end, as the track's own rails are (crossing.ts endBoxes). Swept
  // to endTrim short of the end along the curve, its end was square to the curve there, not to the end: at R40 the inner
  // rail stopped 3.75 mm from the end and the outer 4.25, 0.25 mm into the next part's rail-end tongue (a straight on
  // the branch end of LEGO's R40 switch: 2.61 mm3). On a straight, as it was)
  const curvedAt = (rt: Route, sAt: number) => {
    let a = 0;
    for (const sg of rt.segments) { const len = sg.kind === 'straight' ? sg.length : (Math.abs(sg.angle) * Math.PI * sg.radius) / 180; if (sAt >= a - 1e-9 && sAt <= a + len + 1e-9) return sg.kind !== 'straight'; a += len; }
    return false;
  };
  const railOf = (cs: CS, rt: Route, s0: number, fromStart: boolean) => {
    const L = routeLength(rt), c0 = fromStart && curvedAt(rt, 1e-6), c1 = curvedAt(rt, L - 1e-6);
    if ((!c0 && !c1) || scadParity()) return sweep(cs, rt, s0, L - endTrim); // (matching switch.scad: as it was)
    const bw = sleeperLen + 2 * STUD, box = (y: number, P: Pose) => atPose(cube([bw, endTrim + 1, 40], [-bw / 2, y, -10]), P);
    return s.difference(sweep(cs, rt, c0 ? 0 : s0, c1 ? L : L - endTrim), [...(c0 ? [box(-1, routePose(rt, 0))] : []), ...(c1 ? [box(-endTrim, routePose(rt, L))] : [])]);
  };
  const stockRails = () => s.difference(s.union([
    railOf(rail2d(+G), routes[0], endTrim, true),
    railOf(rail2d(-G), routes[nRoutes - 1], endTrim, true),
  ]), [...sets.map(stockFootCut), ...(fdb ? sets.map(pointsPockets) : [])]); // (the plate-style: the slider's groove runs on under the stock rail)
  const crossingRails = () => {
    const out: Man[] = [];
    for (let i = 0; i < nRoutes; i++)
      for (const o of [-G, G]) {
        if (plan.isStock(i, o)) continue;
        const cuts: Man[] = [];
        for (const j of plan.others(i)) for (const o2 of [-G, G]) if (!plan.isStock(j, o2)) {
          cuts.push(sweep(flangeBand2d(o2, -Math.sign(o2)), routes[j]));
          if (protoOn) cuts.push(...wingFlares(i, o, j, o2));
        }
        for (const v of sets.slice(1)) cuts.push(stockFootCut(v));
        // Every set's pockets (heel bar, disc, tines, blade slots, pivot pin):
        // on a three-way the first set's rails run on through the second
        // set's points, and their feet would block its heel bar and tines
        // (switch.scad doesn't cut them: 107 mm3 of clash at R40).
        for (const v of sets) cuts.push(pointsPockets(v));
        out.push(s.difference(railOf(rail2d(o), routes[i], plan.railFixS(i, o) + c, false), cuts));
      }
    return s.union(out);
  };
  // (prototype blades: the wing rails flared at the frog's throat as a real frog's are, and the flangeways'
  // other ends opened out the same: each groove through a rail widened at its mouths, away from the rail
  // it guides, by the check rails' flare, over twice its length)
  /** Where route j's flangeway (beside its rail at o2) crosses route i's rail at o: a wedge widening it at each end. */
  const wingFlares = (i: number, o: number, j: number, o2: number): Man[] => {
    const side = -Math.sign(o2), rj = routes[j], ri = routes[i], L = routeLength(rj), mid = o2 + side * (HEAD_HW + p.flangeway / 2);
    const inRail = (sj: number) => Math.abs(routeLat(ri, railPoint(rj, sj, mid)) - o) < HEAD_HW + p.flangeway / 2;
    const ends: [number, number][] = [];
    let prev = inRail(0);
    for (let sj = 0.5; sj <= L; sj += 0.5) { const now = inRail(sj); if (now !== prev) ends.push([sj, now ? +1 : -1]); prev = now; }
    const fl = 2 * p.checkRailFlare + 2, wide = (w: number) => {
      const x0 = o2 + side * HEAD_HW;
      return sq([p.flangeway + w, p.flangewayDepth + 5], [Math.min(x0, x0 + side * (p.flangeway + w)), railTop - p.flangewayDepth]);
    };
    // (at a mouth, as wide as the flare; fl into the rail, the groove's own width)
    return ends.map(([sj, into]) => W.Manifold.hull([sweep(wide(p.checkRailFlare), rj, sj - into * 2 - 0.05, sj - into * 2 + 0.05), sweep(wide(0), rj, sj + into * fl - 0.05, sj + into * fl + 0.05)]));
  };
  const checkRails = () => {
    const check2d = (x0: number) => sq([p.checkRailW, railTop - 0.4], [x0, 0]);
    return s.union(plan.checkList.map((cr) => {
      const rt = routes[cr[0]], x0 = cr[2], away = cr[3];
      const s0 = cr[5], s1 = cr[6]; // (cr[1] -/+ half the length with two routes; set by hand edits too)
      const fl = 4, stock = -away * G;
      return s.union([
        sweep(check2d(x0), rt, s0 + fl, s1 - fl),
        sweep(sq([Math.abs(stock - x0) + (away < 0 ? 0 : p.checkRailW), railTop - p.flangewayDepth - PLATE_H + 0.01], [Math.min(x0, stock), PLATE_H - 0.01]), rt, s0 + fl, s1 - fl),
        ...[[s0, s0 + fl], [s1, s1 - fl]].map(([e0, e1]) => W.Manifold.hull([
          sweep(check2d(x0), rt, e1 - 0.05, e1 + 0.05), sweep(check2d(x0 + away * p.checkRailFlare), rt, e0 - 0.05, e0 + 0.05)])),
      ]);
    }));
  };

  // ---------- ties ----------
  // (the underside's stud grid: the design's (p.grid) or the switch's own frame; a point on it at a stud's place, 4 + 8k)
  const GR: Pose = !scadParity() && p.grid ? p.grid : [0, 0, 0];
  const onStud = (q: Pt) => worldToPose(GR, q).every((v) => { const e = (((v - 4) % STUD) + STUD) % STUD; return Math.min(e, STUD - e) < 1e-6; });
  // (the ties solid underneath here: the underside hollows them, as the rest)
  const endKeepout = () => s.union(plan.endPoses.map((e) => atPose(cube([sleeperLen + 8, 8 + 2 * STUD + 20, 100], [-(sleeperLen / 2 + 4), -(8 + 2 * STUD), -50]), e)));
  const offs = [-1, 1].map((k) => k * (sleeperLen / 2 - 4)).concat(tc.betweenRailsRaw);
  // Studs never overlap or touch (geom/studs.ts): each takes its place, and none stands closer than studApart to one of
  // another kind there already. First the end connectors' rows, the start's whole, each end's that don't run into the ones
  // before it (two ends side by side at an angle, on a short switch); then the ties' studs, in the order they're built.
  // (Each kind keeps its own from one build to the next: built again, a tie isn't in its own studs' way. Not when
  // matching the OpenSCAD output.)
  const studsTaken = new StudPlaces(), studsApart = studGap(TRACK_DEFAULTS.studD, p.studsFullPitch);
  const claimStud = (q: Pt, src: string, d = studsApart) => { if (scadParity()) return true; if (studsTaken.near(q, d, src)) return false; if (!studsTaken.near(q, 0.01)) studsTaken.add(q, src); return true; };
  let connPosts: { start: number[]; ends: number[][] } | undefined;
  // (an end's stud clear of the other routes' rails, as the bed's studs are (crossing.ts):
  // a branch's end beside the straight, in a short coupon, had a stud standing against the straight's rail)
  const railFree = (q: Pt, own?: number) => scadParity() || routes.every((rt, i) => {
    if (i === own) return true;
    const sq = routeSOf(rt, q);
    if (sq < 0 || sq > routeLength(rt)) return true;
    return Math.abs(Math.abs(routeLat(rt, q)) - G) >= tc.postD / 2 + HEAD_HW + 0.6;
  });
  // (the moving blades' plates, swept over their swing: fdbFootprint; and whether a point is in one or near its edge)
  let bladePlatesK: Pt[][] | undefined;
  const bladePlates = () => (bladePlatesK ??= p.mechStyle === 'plates' ? fdbFootprint(plan).plates : []);
  const nearRing = (ring: Pt[], q: Pt, d: number) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xa, ya] = ring[i], [xb, yb] = ring[j];
      if ((ya > q[1]) !== (yb > q[1]) && q[0] < xa + ((q[1] - ya) * (xb - xa)) / (yb - ya)) inside = !inside;
      const dx = xb - xa, dy = yb - ya, l2 = dx * dx + dy * dy || 1, u = Math.max(0, Math.min(1, ((q[0] - xa) * dx + (q[1] - ya) * dy) / l2));
      if (Math.hypot(xa + u * dx - q[0], ya + u * dy - q[1]) < d) return true;
    }
    return inside;
  };
  const connStuds = () => (connPosts ??= { start: t.endpointPosts().filter((px) => railFree([px, 4]) && claimStud([px, 4], 'start')), ends: plan.endPoses.map((e, k) => t.endpointPosts().filter((px) => { const q = poseToWorld(e, [-px, -4]) as Pt; return railFree(q, k) && !bladePlates().some((ring) => nearRing(ring, q, TRACK_DEFAULTS.studD / 2 + c + 0.3)) && claimStud(q, `end${k}`, tc.postD); })) });
  const turnoutTies = () => {
    connStuds();
    const railClear = 3.9 + TRACK_DEFAULTS.studD / 2 + 0.3, out: Man[] = [];
    for (const y of plan.longTieYs) {
      const sv = routes.map((_, i) => plan.routeServed(i, y));
      const span = plan.longTieSpan(y);
      const xl = span ? span[0] : 0, xr = span ? span[1] : 0;
      if (!sv.some((v) => !v)) continue;
      const postOk = (q: Pt) => {
        // (not under a moving blade's plate, wherever it swings: a blade made longer by hand (heelOf) reaches over long ties' studs)
        if (bladePlates().some((ring) => nearRing(ring, q, TRACK_DEFAULTS.studD / 2 + c + 0.3))) return false;
        const lats = routes.map((rt) => routeLat(rt, q));
        return q[0] - TRACK_DEFAULTS.studD / 2 > xl + 0.5 && q[0] + TRACK_DEFAULTS.studD / 2 < xr - 0.5
          && Math.min(...lats.flatMap((l) => [-G, G].map((o) => Math.abs(l - o)))) >= railClear
          && !plan.nearCheckRail(q, lats, TRACK_DEFAULTS.studD / 2 + 0.3) && !plan.inEndKeepout(q)
          && (!g.ballast || Math.min(...lats.map((l) => Math.abs(l))) <= g.ballastTopW / 2 - TRACK_DEFAULTS.studD / 2 - 0.3);
      };
      const grid: Pt[] = [];
      for (const dy of [-4, 4]) for (let x = Math.ceil((xl + 0.5) / 8) * 8 - 4; x <= xr - 0.5 + 1e-9; x += STUD) {
        const q: Pt = [x + (x % 8 === 0 ? 4 : 0), y + dy];
        if (postOk(q)) grid.push(q);
      }
      const fill: Pt[] = [];
      for (const rt of routes) for (const o of offs) for (const dy of [-4, 4]) {
        const q: Pt = [plan.railCross(rt, o, y + dy)[0], y + dy];
        if (postOk(q)) fill.push(q);
      }
      // (on the stud grid only: switch.scad adds studs by each route's rails too, off the grid, a jumble on the long sleepers)
      const spots = scadParity() ? dedupe(fill, grid) : grid;
      // (with ballast, kept within its top layer: the ends don't stick out over the step below)
      const tie = cube([xr - xl, sleeperW, PLATE_H], [xl, y - sleeperW / 2, 0]);
      // (but the ballast printed apart: its seat is for the track as printed on its own, its ties whole)
      out.push(s.difference(g.ballast && p.ballastOnly === undefined ? s.intersection(tie, s.union(routes.map((rt) => sweep(sq([g.ballastTopW, PLATE_H + 2], [-g.ballastTopW / 2, -1]), rt)))) : tie,
        [endKeepout()]));
      for (const q of spots) if (claimStud(q, 'turnout')) out.push(T(t.stud(tc.postD, tc.postH), [q[0], q[1], PLATE_H - 0.2]));
    }
    return s.union(out);
  };
  const routeTies = () => {
    connStuds();
    const out: Man[] = [];
    routes.forEach((rt, i) => {
      for (const st of plan.routeTieList[i]) {
        const ps = routePose(rt, st);
        const keep: Pt[] = [];
        for (const o of offs) for (const dy of [-4, 4])
          if (plan.latOthers(i, railPoint(rt, st + dy, o)) > sleeperLen / 2 + 1 + TRACK_DEFAULTS.studD / 2 + 0.3) keep.push([o, dy]);
        const span = plan.routeTieSpan(i, st);
        // (Ties past the frog: Square to each route: cut short of the other routes already, in whole studs: nothing more to take off it; its studs whole on it and clear of their rails)
        if (plan.perRoute) {
          out.push(atPose(cube([span[1] - span[0], sleeperW, PLATE_H], [span[0], -sleeperW / 2, 0]), ps));
          keep.length = 0;
          for (const o of offs) for (const dy of [-4, 4]) {
            const q = railPoint(rt, st + dy, o), r = TRACK_DEFAULTS.studD / 2 + 0.3;
            if (o - r >= span[0] - 1e-6 && o + r <= span[1] + 1e-6 && plan.others(i).every((j) => [-G, G].every((g2) => Math.abs(routeLat(routes[j], q) - g2) >= 3.9 + r)) && !plan.nearCheckRail(q, routes.map((r2) => routeLat(r2, q)), r)) keep.push([o, dy]);
          }
        } else {
          out.push(s.difference(atPose(cube([sleeperLen, sleeperW, PLATE_H], [-sleeperLen / 2, -sleeperW / 2, 0]), ps), [
            ...plan.others(i).map((j) => sweep(sq([sleeperLen + 2, PLATE_H + 10], [-sleeperLen / 2 - 1, -1]), routes[j])),
          ]));
        }
        for (const k of keep) if (!bladePlates().some((ring) => nearRing(ring, poseToWorld(ps, k) as Pt, TRACK_DEFAULTS.studD / 2 + c + 0.3)) && claimStud(poseToWorld(ps, k) as Pt, `tie${i}`)) out.push(atPose(T(t.stud(tc.postD, tc.postH), [k[0], k[1], PLATE_H - 0.2]), ps));
      }
    });
    return s.union(out);
  };
  // Ties on the lead-in before the points, when the points start further on
  // than the start connector (a branch drawn off along a track): every
  // route runs together there, so one row, square to it, on the grid.
  const leadTiePoses = (): Pose[] => {
    const toeS = Math.min(...sets.map((v) => v.sToe)), out: Pose[] = [];
    for (let st = 8 + 2 * STUD + sleeperW / 2; st + sleeperW / 2 + 2 <= toeS - 2 - 8; st += sleeperW + 2 * STUD) out.push(routePose(routes[0], st));
    return out;
  };
  const leadTies = () => {
    const out: Man[] = [];
    for (const ps of leadTiePoses()) {
      out.push(atPose(cube([sleeperLen, sleeperW, PLATE_H], [-sleeperLen / 2, -sleeperW / 2, 0]), ps));
      for (const o of offs) for (const dy of [-4, 4]) if (!bladePlates().some((ring) => nearRing(ring, poseToWorld(ps, [o, dy]) as Pt, TRACK_DEFAULTS.studD / 2 + c + 0.3)) && claimStud(poseToWorld(ps, [o, dy]) as Pt, 'lead')) out.push(atPose(T(t.stud(tc.postD, tc.postH), [o, dy, PLATE_H - 0.2]), ps));
    }
    return s.union(out);
  };
  // (on ballast the peg and clip only with pegOnBallast, held up by breakaway supports; the ballast alone has them for its seat, see base())
  // (solid underneath here: the underside's cut under them, connUnder)
  const connectors = (peg = !g.ballast || !!p.pegOnBallast) => s.union([
    T(t.fullEndpoint(peg, [], undefined, connStuds().start), [0, 4, 0]),
    ...plan.endPoses.map((e, k) => atPose(T(R(t.fullEndpoint(peg, [], undefined, connStuds().ends[k]), [0, 0, 180]), [0, -4, 0]), e)),
  ]);
  // (track alone: each end connector hollow underneath as a 1 x N plate (underside.ts), where it's on the stud grid
  // (the start always), or everywhere with the underside lined up with the track; elsewhere hollow inside its wall as the rest, solid only
  // round its peg and clip: underside())
  const allConnFrames = (): Pose[] => (g.ballast ? [] : [[0, 4, 0] as Pose, ...plan.endPoses.map((e): Pose => [e[0] + 4 * sind(e[2]), e[1] - 4 * cosd(e[2]), e[2] + 180])]);
  const connFrames = (): Pose[] => allConnFrames()
    .filter((P) => (p.undersideGrid === 'track' && !p.grid) || [4, 12].every((lx) => onStud(poseToWorld(P, [lx, 0]))));
  const inConn = (q: Pt) => connFrames().some((P) => { const l = localOf(P, q); return Math.abs(l[0]) <= sleeperLen / 2 && Math.abs(l[1]) <= STUD / 2; });
  const connUnder = () => {
    const fr = connFrames(), cs = connectorUnderside(s, t);
    return fr.length ? T(s.extrude(W.CrossSection.union(fr.map((P) => cs.rotate(P[2]).translate([P[0], P[1]]))), p.studH + 0.21), [0, 0, -0.01]) : undefined;
  };
  const pegSupports = () => {
    const cs = g.ballast && p.pegOnBallast && p.endSupports !== false && p.ballastOnly === undefined ? couplerSupports(t, pieceBottomZ - 0.02) : undefined;
    return cs && s.union([T(cs, [0, 4, 0]), ...plan.endPoses.map((e) => atPose(T(R(cs, [0, 0, 180]), [0, -4, 0]), e))]);
  };

  // ---------- the throw ----------
  /**
   * The lever's ears (one with its pivot hole and the detent dimples, the other with the snap dome), standing on z0.
   * (the switch stand's: lower, at its hub, one each side of its handle and eccentric, no dimples)
   */
  const ears = (v: SetV, z0: number) => {
    const out: Man[] = [];
    const cylY = (d: number, h: number, fn: number, at: Vec3) => T(R(T(s.cylinder(h, d / 2, d / 2, fn), [0, 0, -h / 2]), [90, 0, 0]), at);
    const pz = v.stand ? v.standZ : g.leverPz;
    for (const sg of [-1, 1]) {
      const ey = v.stand ? v.throwY + (sg > 0 ? standY(v)[2] + c : standY(v)[0] - c) + sg * g.leverEarT / 2
        : v.leverY + sg * (leverT() / 2 + c + g.leverEarT / 2);
      let ear = W.Manifold.hull([
        cube([8, g.leverEarT, 0.01], [v.leverX - 4, ey - g.leverEarT / 2, z0 - 0.01]),
        cylY(7, g.leverEarT, 32, [v.leverX, ey, pz]),
        ...(v.stand ? [] : [cylY(2 * g.leverBumpR * sind(v.leverAng) + 3.4, g.leverEarT, 32, [v.leverX, ey, g.leverPz + g.leverBumpR])]),
      ]);
      // (the detent dimples' holes: where they run into each other (a short lever travel: a slip's short blades, its throw
      // bar near their pivot), the point left between them at the top would start in mid air, so the top's flat across
      // them (the waist below, that the lever's bump clicks past, kept))
      const dents = !leverDetent(v) ? [] : v.three && !v.three.own ? [-v.leverAng, 0, v.leverAng] : [-v.leverAng, v.leverAng];
      const dx = g.leverBumpR * sind(v.leverAng), dz = g.leverPz + g.leverBumpR * cosd(v.leverAng);
      if (sg > 0)
        ear = s.difference(ear, [
          cylY(2.4 + 2 * c, 10, 24, [v.leverX, ey, pz]),
          ...dents.map((a) => cylY(1.4, 10, 12, [v.leverX + g.leverBumpR * sind(a), ey, g.leverPz + g.leverBumpR * cosd(a)])),
          ...(dents.length && (dents.length > 2 ? dx : 2 * dx) < 1.4 ? [cube([2 * dx, 10, 0.7], [v.leverX - dx, ey - 5, dz])] : []),
        ]);
      out.push(ear);
      if (sg < 0) {
        // snap dome: OpenSCAD's sphere(d = 2.4, $fn = 24), squashed to 0.7, turned to point +y
        const pts: Vec3[] = [], rings = 12, r = 1.2;
        for (let i = 0; i < rings; i++) {
          const phi = (180 * (i + 0.5)) / rings;
          for (let j = 0; j < 24; j++) {
            const th = (360 * j) / 24;
            const x = r * sind(phi) * cosd(th), y = r * sind(phi) * sind(th), z = 0.7 * r * cosd(phi);
            // rotate([-90, 0, 0]): (x, y, z) -> (x, z, -y)
            pts.push([v.leverX + x, ey + g.leverEarT / 2 + z, pz - y]);
          }
        }
        const base = [[0, 0, 0], [1.2, 0, 0], [0, g.leverEarT / 2, 0], [1.2, g.leverEarT / 2, 0], [0, 0, 0.01], [1.2, 0, 0.01], [0, g.leverEarT / 2, 0.01], [1.2, g.leverEarT / 2, 0.01]]
          .map(([x, y, z]) => [v.leverX - 0.6 + x, ey + y, pz - 1.2 - 0.84 - 0.5 + z] as Vec3);
        out.push(W.Manifold.hull([...pts, ...base]));
      }
    }
    return out;
  };
  /** (the plate-style throw) the studs on the arm the bracket sits on: two rows of three round the lever, clear of its slot. */
  const bracketStuds = (v: SetV) => [-1, 0, 1].flatMap((i) => [-1, 1].map((j): [number, number] => [v.leverX + i * STUD, v.throwY + j * STUD]));
  const throwArm = (v: SetV) => {
    // (a nail switch: no arm, no lever. BrickTracks' stand's: the two studs either side of each eye the stand sits on)
    if (v.bt) return s.union(btEyes(v, G).flatMap((e) => [-STUD, STUD].map((dy) => T(t.stud(), [e[0], e[1] + dy, bedTop - 0.01]))));
    if (v.nail) return s.union([]);
    // (the arm's end out to the next stud line, so it sits square on the studs)
    const xIn = v.throwStockX, xEnd = v.leverX + v.throwDir * 10, parts: Man[] = [];
    const xOut = scadParity() ? xEnd : v.throwDir * Math.ceil((v.throwDir * xEnd) / STUD - 1e-6) * STUD;
    // (the lever's housing at a corner: cornerRects, the run up over the tie-rod)
    if (v.corner) {
      const rs = cornerRects(v);
      rs.forEach((a, k) => parts.push(cube([a[1] - a[0], a[3] - a[2], (k === 2 ? rodTop() : bedTop) - pieceBottomZ], [a[0], a[2], pieceBottomZ])));
    } else parts.push(cube([Math.abs(xOut - xIn), g.armW, bedTop - pieceBottomZ], [Math.min(xIn, xOut), v.throwY - g.armW / 2, pieceBottomZ]));
    // (the cross-bar housing's other half, the far side's block)
    if (v.farRect) parts.push(cube([v.farRect[1] - v.farRect[0], v.farRect[3] - v.farRect[2], bedTop - pieceBottomZ], [v.farRect[0], v.farRect[2], pieceBottomZ]));
    // (its studs, track only (on ballast: the ballast's, topStudPts): three rows on the stud grid, all along it but by
    // any track's rails, the lever's ears and fork, and the slider's channel in the middle row on the lever's side; on
    // the far block's middle row too where another set's lever is that side (a three-way's two levers))
    if (v.farRect && !g.ballast) {
      const r = TRACK_DEFAULTS.studD / 2 + 0.3, f = v.farRect, x0 = Math.min(xIn, xOut, f[0]), x1 = Math.max(xIn, xOut, f[1]);
      // (or it's one blade's set of a three-way with a lever to each (three.own), built on its own in a bigger piece: the
      // other blade's set, with its lever that side, is another of the piece's, and its slider's channel went through
      // this one's middle row there, leaving an eighth of each stud, its two edges)
      const otherLever = sets.some((u) => u !== v && !(u as SetLike).nail && u.throwDir === -v.throwDir) || !!v.three?.own;
      for (let x = Math.floor(x0 / STUD) * STUD + 4; x <= x1 + 1e-9; x += STUD) for (const dy of [-STUD, 0, STUD]) {
        const q: Pt = [x, v.throwY + dy];
        // (and off the toe's end row: its studs at 4 in, the bar's lowest row too close to them where the throw's near the toe, a wye's)
        if (q[1] <= 8 + r || x - r < x0 || x + r > x1 || routes.some((rt) => Math.abs(routeLat(rt, q)) < G + 3.9 + r) || nearLever(q, r)) continue;
        if (dy === 0 && (v.throwDir * (x - xIn) > 0 || otherLever)) continue;
        parts.push(T(t.stud(), [x, q[1], bedTop - 0.01]));
      }
    }
    if (p.throwModule) parts.push(...bracketStuds(v).map(([x, y]) => T(t.stud(), [x, y, bedTop - 0.01])));
    // (raised with the lever at a corner, standing in the run under its top: on ballast its bed is lower, the run's top under PLATE_H + the raise)
    else parts.push(...ears(v, v.corner && g.ballast ? Math.min(PLATE_H, rodTop() - cornerDz(v) - 0.2) : PLATE_H).map((m) => T(m, [0, 0, cornerDz(v)])));
    return s.union(parts);
  };
  /** (the plate-style throw) the bracket: a 3 x 3 stud plate on the arm's studs, slotted for the lever, with the ears on it. */
  const bracketPart = (v: SetV) => {
    const z0 = bedTop, plate = cube([3 * STUD - 0.2, 3 * STUD - 0.2, PLATE_H], [v.leverX - 1.5 * STUD + 0.1, v.throwY - 1.5 * STUD + 0.1, z0]);
    const wf = leverT() + 2 * c, f0 = Math.min(v.forkX - forkHw, v.forkX + v.leverTravel + forkHw) - c - 1, f1 = Math.max(v.forkX - forkHw, v.forkX + v.leverTravel + forkHw) + c + 1;
    // (underneath as a 3 x 3 plate: hollow inside its wall, a tube at each corner between four studs that the lever's slot leaves whole)
    const fitA = p.antistudFit ?? ANTISTUD_FIT, hh = 1.5 * STUD - BOTTOM_WALL;
    const slot2d = sq([f1 - f0, wf], [f0, v.throwY - wf / 2]);
    const rings = [-4, 4].flatMap((dx) => [-4, 4].map((dy) => circle((TUBE_OD - fitA) / 2, 24, [v.leverX + dx, v.throwY + dy]).subtract(circle((TUBE_ID + fitA) / 2, 24, [v.leverX + dx, v.throwY + dy]))))
      .filter((r) => r.intersect(slot2d).area() < 0.01);
    const hollow = T(s.extrude(sq([2 * hh, 2 * hh], [v.leverX - hh, v.throwY - hh]).subtract(W.CrossSection.union(rings)), t.o.studH + 0.2), [0, 0, z0 - 0.01]);
    const slot = cube([f1 - f0, wf, 30], [f0, v.throwY - wf / 2, z0 - 1]);
    return s.union([s.difference(plate, [hollow, slot]), ...ears(v, z0 + PLATE_H)]);
  };
  // (the switch stand's yoke holds its eccentric, wider than the lever's tip)
  const forkHw = (p.throwStand && fdb ? STAND.eccD / 2 : g.leverTipD / 2) + c + g.forkWall;
  /**
   * How thick the lever is, along its pivot: as wide as the opening it swings in (wide enough for its tip, and
   * the plate-style slider, to go down through), the ears standing either side of it, so its snap domes and its
   * detent bump reach into them. (switch.scad's lever is 3 thick, its opening as wide plus the clearance.)
   */
  const leverT = () => (scadParity() ? g.leverBossLen : Math.max(g.leverBossLen, g.leverTipD, ...(fdb ? [FDB.rodW + 2 * c] : [])));
  /** The lever clicks into dimples in its ear (not with Peco's spring: that holds the points instead). */
  const leverDetent = (v: SetV) => !v.stand && !(fdb && !v.three && ((p.throwAction === 'overcentre' && ocFits(p)) || snapOn(v)));
  const throwChannel = (v: SetV) => {
    if (fdb) return fdbChannel(v);
    const w = g.throwRodW + 1 + 2 * c;
    const ends = [...units(v).map((u) => u.postX).flatMap((x) => [x - 1.5, x + v.leverTravel + 1.5]), v.forkX - forkHw, v.forkX + v.leverTravel + forkHw];
    const x0 = Math.min(...ends) - c - 1, x1 = Math.max(...ends) + c + 1;
    // (wide enough for the lever's tip to go down through it)
    const wf = leverT() + 2 * c;
    const f0 = Math.min(v.forkX - forkHw, v.forkX + v.leverTravel + forkHw) - c - 1, f1 = Math.max(v.forkX - forkHw, v.forkX + v.leverTravel + forkHw) + c + 1;
    return s.union([
      cube([x1 - x0, w, g.layerTop + c - floorZ], [x0, v.throwY - w / 2, floorZ]),
      cube([f1 - f0, wf, 30], [f0, v.throwY - wf / 2, floorZ]),
    ]);
  };

  // ---------- underside ----------
  /**
   * The track-only base's underside, as a LEGO plate's on the stud grid (the design's, or the switch's own frame):
   * hollow inside a wall wherever there's floor over it (the ties, the points' bed, the throw arms: floor, what the
   * base has just above the hollow's height, less the pockets and the channel that come down into it), with anti-stud
   * tubes (underside.ts). The end connectors on the grid have their own (connUnder); one that isn't is hollow as the
   * rest, solid round its peg and clip. No socket for a stud of its own anywhere.
   */
  const underside = (floor: CS, foot: CS) => {
    const cs = connFrames(), half = sleeperLen / 2;
    let cav = floor.offset(-BOTTOM_WALL, 'Miter', 1000);
    // (each end connector's strip out of it, and a wall on to the bed's side: on the grid, connUnder's channel and pins; off
    // it, a channel along it the same, without the pins (its studs aren't the grid's), solid round its peg and clip)
    const strip = (P: Pose, r: CS) => r.rotate(P[2]).translate([P[0], P[1]]);
    cav = cav.subtract(W.CrossSection.union(allConnFrames().map((P) => strip(P, sq([2 * half + 2, 9 + BOTTOM_WALL], [-half - 1, -5])))));
    const keep = connectorKeep(s, t), off = allConnFrames().filter((P) => !cs.some((Q) => Q[0] === P[0] && Q[1] === P[1]));
    const chan = sq([2 * (half - BOTTOM_WALL), STUD - 2 * BOTTOM_WALL], [-(half - BOTTOM_WALL), -(STUD / 2 - BOTTOM_WALL)]);
    const offCS = off.map((P) => strip(P, keep.length ? chan.subtract(W.CrossSection.union(keep)) : chan));
    if (off.length) cav = W.CrossSection.union([cav, ...offCS]);
    if (cav.isEmpty()) return { cut: undefined, grips: [] as [number, number][] };
    // (no tube on a tie the base is cut through for the print bed: the cut and its pegs would leave half rings)
    const ok = (cs: CS) => { const b = cs.bounds(), cy = (b.min[1] + b.max[1]) / 2; return !plan.baseCuts.some((yc) => Math.abs(cy - yc) < 6); };
    const bb = cav.bounds(), box = [[bb.min[0], bb.min[1]], [bb.max[0], bb.min[1]], [bb.min[0], bb.max[1]], [bb.max[0], bb.max[1]]].map((q) => worldToPose(GR, q as Pt).map((v) => v / 8));
    const hg = hollowGrid(s, t, cav, (lx, ly) => poseToWorld(GR, [lx, ly]), Math.floor(Math.min(...box.map((q) => q[0]))) - 2, Math.ceil(Math.max(...box.map((q) => q[0]))) + 1,
      Math.floor(Math.min(...box.map((q) => q[1]))) - 2, Math.ceil(Math.max(...box.map((q) => q[1]))) + 1, p.studGrip, { foot, skip: inConn, ok, ...(p.studGrip === 'cells' && offCS.length && { open: W.CrossSection.union(offCS), ...(keep.length && { keep: W.CrossSection.union(off.flatMap((P) => keep.map((k) => strip(P, k)))) }) }) });
    return { cut: T(s.extrude(hg.tubes ? hg.cut.subtract(hg.tubes) : hg.cut, p.studH + 0.21), [0, 0, -0.01]), grips: hg.grips };
  };

  // ---------- the plate-style points (mechStyle 'plates') ----------
  // Each blade on its own plate lying on top of the bed, turning on a pin
  // at its heel; the slider's post, a bar in a slot through the bed under
  // the plates that the lever drives, goes up into each plate: sprung blades have
  // leaf springs under it (they take the preload), or a plain hole (rigid).
  // Everything goes in from above.
  // Fitted to the routes as drawn: each blade is its route's rail.
  // (FDB: the plate's sizes, at the top of the file, with fdbLayout, which places each blade's pin and post)
  // (Peco's spring: each half's reach along the track to its pin, the meander's legs (amplitude across, beam
  // width and how many), its height, its rings' walls, the pins; squeezed by the preload at each end)
  const OC = { D: 12, amp: 3, t: 0.8, legs: 4, h: 2.4, ringW: 0.9, pinD: 4, preload: 0.35 };
  /** Each blade's pivot, toe, the angle it swings, where the slider's post meets it, and its angle as modelled (for the right-hand route): the plan's (fdbLayout). */
  const fdbBlades = (v: SetV) => v.fdb!;
  /** What a blade's plate keeps clear of, in plan, closed: the other routes' rails running past (and with its pin moved
   * toward the toe, the stock rail past it), wherever they are to the plate as it swings from closed to open. */
  const fdbKeep2d = (v: SetV, b: number): CS | undefined => {
    const f = fdbBlades(v)[b];
    if (f.blocked || (!f.keep.length && !f.stockKeep && !f.plates)) return undefined;
    const strip = (run: Pt[], hw: number) => {
      const nrm = run.map((q, k) => { const d = unit(sub(run[Math.min(run.length - 1, k + 1)], run[Math.max(0, k - 1)])); return [-d[1], d[0]] as Pt; });
      return s.polygon([...run.map((q, k) => add(q, mul(nrm[k], hw)) as Vec2), ...run.map((q, k) => sub(q, mul(nrm[k], hw)) as Vec2).reverse()]);
    };
    const dir = b === 0 ? 1 : -1, sw = f.ang, n = Math.max(2, Math.ceil(sw / 0.4));
    const runs = f.keep.map((r) => strip(r, f.hw + 0.05)), stock = f.stockKeep && strip(f.stockKeep, f.stockHw! + 0.05), parts: CS[] = [];
    // (other points' blade plates beside it: by the clearance)
    if (f.plates) runs.push(s.polygon(f.plates as Vec2[][]).offset(c + 0.05, 'Round', 2, 24));
    // (the plate turned by a is clear of K where the plate is clear of K turned back by a)
    for (let k = 0; k <= n; k++) {
      const a = (-dir * sw * k) / n;
      parts.push(...runs.map((r) => rot2(r, f.pivot, a)));
      if (stock && k > 0) parts.push(rot2(stock, f.pivot, a));
    }
    return W.CrossSection.union(parts);
  };
  /** A blade's plate in plan, closed: from the toe to the heel along its rail, inward of it, round the pivot; with the post's hole. */
  const fdbPlate2d = (v: SetV, b: number) => {
    const rt = bRt(v, b), o = bO(b), side = bSide(b), fb = fdbBlades(v)[b];
    // (on to where the blade's rail ends at the heel: under all of it)
    // (from just before the toe: the rail's point on plate to its end, nothing of it out over nothing as printed)
    const n = 24, s0 = v.sToe - 1, s1 = heelOf(v, b) - c;
    const edge = (off: number) => Array.from({ length: n + 1 }, (_, k) => railPoint(rt, s0 + ((s1 - s0) * k) / n, o + side * off) as Vec2);
    // (from the blade bar's inner face inward; tapering to the toe)
    // (tapering toward the toe, to full width before the slider's post: its hole in the full plate)
    const sPost = sOf(rt, fb.post), kFull = Math.max(1, Math.min(6, Math.floor(((sPost - 5 - s0) / (s1 - s0)) * n)));
    // (the plate under the whole of the blade's rail, so the rail stands on it as printed: out to the rail's
    // outer face, and with prototype blades on in under the stock rail's undercut head)
    const wAt = () => fdbPlateW(p);
    const innerEdge = Array.from({ length: n + 1 }, (_, k) => railPoint(rt, s0 + ((s1 - s0) * k) / n, o + side * (HEAD_HW + wAt())) as Vec2);
    const outer = edge(protoOn ? -HEAD_HW - PROTO.cut - 0.5 : -HEAD_HW), inner = innerEdge.map((q, k) => { const t = Math.min(1, k / kFull); const e = outer[k]; return [e[0] + (q[0] - e[0]) * (0.35 + 0.65 * t), e[1] + (q[1] - e[1]) * (0.35 + 0.65 * t)] as Vec2; });
    let plate = W.CrossSection.union([s.polygon([...outer, ...inner.reverse()]), circle(FDB.discR, 40, fb.pivot)]);
    // (rigid: the post in a plain hole, no spring: its teardrop wherever it is to the plate as the blade swings, the
    // plate's full width round it (FDB_RIM's wall); sprung blades: the top flat and closed, the spring and the stud's hole
    // underneath: fdbBladePart)
    if (!sprung) {
      const sw = fb.ang * (b === 0 ? 1 : -1), hole = W.CrossSection.union(Array.from({ length: 5 }, (_, k) => fdbPost2d([0, 0], c + 0.1).rotate(-fb.open - (sw * k) / 4).translate(fb.post as Vec2)));
      plate = plate.subtract(hole).subtract(circle((FDB.pinD + 2 * c) / 2, 24, fb.pivot));
    }
    // (clear of other track running past: what's left of it on the blade's side, where the blade's rail and the pin are)
    const keep = fdbKeep2d(v, b);
    if (keep) {
      const spine = W.CrossSection.union([s.polygon([...edge(-HEAD_HW), ...edge(HEAD_HW).reverse()]), circle(FDB.pinD / 2 + c + 0.5, 24, fb.pivot)]);
      plate = W.CrossSection.union(plate.subtract(keep).decompose().filter((q) => q.intersect(spine).area() > 0.5));
    }
    return plate;
  };
  /** A blade part, as assembled for the right-hand route: its plate on the bed, its rail on the plate. */
  /** (a nail switch) a moving blade's plate notched across its top over its post, for a fingernail to push it over by. */
  const nailed = (v: SetV, b: number, m: Man) => {
    if (!v.nail || b === v.fixed) return m;
    const fb = fdbBlades(v)[b], z1 = bedTop + c + plateT;
    return s.difference(m, [cube([1.4, 7, 1.2], [fb.post[0] - 0.7, fb.post[1] - 3.5, z1 - 1.2])]);
  };
  /**
   * (joinedPoints: narrow gauge, both blades on one plate) The blade without a pin of its own, with the plate that
   * carries it: from its rail across to the moving blade's rail, both as they lie closed. Then turned about the
   * moving blade's pin to where it lies with that blade as modelled (one closed, the other open), kept off the
   * moving blade's stock rail as its own plate is, and out of that plate's outline (rooted a hair into its edge):
   * its holes, its spring's pocket and its lip stay as they are. Starts behind the lip over the moving plate's
   * front (yFront), as that blade's rail does.
   */
  const tongueHalf = (v: SetV, m: number, mainPlate2d: CS, yFront: number, keepOff: (h: Man) => Man): Man => {
    const b = 1 - m, fm = fdbBlades(v)[m], n = 24, s0 = v.sToe - 1, s1 = v.sHeel - c;
    const line = (rt: Route, o: number) => Array.from({ length: n + 1 }, (_, k) => railPoint(rt, s0 + ((s1 - s0) * k) / n, o) as Vec2);
    const web2d = s.polygon([...line(bRt(v, b), bO(b) - bSide(b) * HEAD_HW), ...line(bRt(v, m), bO(m)).reverse()]);
    // (+ opens blade 0, - blade 1: the moving blade 0 is modelled closed, so the other is open; blade 1 open (turned
    // with its part after this), so the other closed then)
    const h = rot3(fdbBladePart(v, b, { plate2d: web2d, yFront }), fm.pivot, (m === 0 ? -1 : 1) * fm.ang);
    const outline = s.polygon(mainPlate2d.toPolygons().filter((ring) => ring.reduce((a, q, k) => { const e = ring[(k + 1) % ring.length]; return a + q[0] * e[1] - e[0] * q[1]; }, 0) > 0) as Vec2[][]);
    return s.difference(keepOff(h), [T(s.extrude(outline.offset(-0.05, 'Miter', 1000), 60), [0, 0, -20])]);
  };
  const fdbBladePart = (v: SetV, b: number, half?: { plate2d: CS; yFront: number }): Man => {
    const fb = fdbBlades(v)[b], z0 = bedTop + c, z1 = z0 + plateT;
    const rt = bRt(v, b), o = bO(b), oStock = bO(b), sideS = oStock < 0 ? 1 : -1, face = oStock + sideS * (HEAD_HW + c);
    // (prototype blades: tight against the stock rail, tucked under its undercut head, from where the point's wide enough to print)
    const keep = protoOn ? sweep(protoKeep2d(oStock, sideS, PROTO.fit, z0 - 1, railTop + 1), bOther(v, b), 0, heelOf(v, b) + 5) : undefined;
    // (both the rail and its plate kept off the stock rail it closes on, and clear of the end connector)
    // (with ballast the stock rail's foot flares out above the bed, and the plate is kept off it: there the
    // rail's lower outer corner is bevelled at 45 degrees, from the plate's edge up, so it prints)
    // (how far the stock rail reaches out over the plate's height, past its head)
    // (sprung blades: the rail all on its plate, and the plate cut round the stock rail's foot as it is (a little bridge over
    // it), not bevelled off it: their 3 mm plate is up the foot's height, and the bevel left the rail over nothing)
    const flareW = !sprung && z0 < PLATE_H + 2.0 ? rail2d(0).intersect(sq([20, z1 - z0], [-10, z0])).bounds().max[0] - HEAD_HW : 0;
    const bevel = (q: Vec2[]) => s.polygon(sideS > 0 ? q : q.map(([x, y]) => [2 * face - x, y] as Vec2).reverse());
    const offStock = keep ?? sweep(flareW ? bevel([[face + flareW, z0 - 1], [face + flareW, z1], [face, z1 + flareW], [face, z1 + 40], [face + 30, z1 + 40], [face + 30, z0 - 1]])
      : sq([30, 40], [sideS > 0 ? face : face - 30, z0 - 1]), bOther(v, b), 0, heelOf(v, b) + 5);
    const bar0 = s.intersection(sweep(sq([2 * HEAD_HW, railTop - z1 + 0.01], [o - HEAD_HW, z1 - 0.01]), rt, protoOn ? protoTip(v, b) : v.sToe, heelOf(v, b) - c), offStock);
    // (a rail crossing it near the heel: notched for that rail's flanges, closed and open)
    const turns = [0, (b === 0 ? 1 : -1) * fb.ang];
    const bar = notched(bar0, v, b, fb.pivot, turns);
    const y0 = Math.max(v.toeY - 1, 8 + c);
    // (the plate a little further off the stock rail than the rail is: clear of its foot's flare, where that's
    // above the bed (with ballast); without, only the head's above the bed, and the plate runs under all the rail)
    // (a straight edge, as far out as the foot reaches over the plate's height: following the foot's shape, its edge would overhang)
    // (prototype blades: tucked under the undercut head as far as the undercut goes; past its end, where the blade has
    // turned away, with ballast kept off the rail as the simple blades' plates are: its foot's flare is above the bed there)
    const offEdge = (s0: number) => sweep(sq([30, 40], [sideS > 0 ? face + flareW : face - 30 - flareW, z0 - 1]), bOther(v, b), s0, heelOf(v, b) + 5);
    // (the keep less the stock rail's side of that edge, past the undercut's end: one cut, no seam where the two meet)
    const plateOff = protoOn ? (flareW ? s.difference(keep!, [sweep(sq([30, 40], [sideS > 0 ? face + flareW - 30 : face - flareW, z0 - 1]), bOther(v, b), protoPlaneEnd(v, b), heelOf(v, b) + 5)]) : keep!) : offEdge(0);
    // (and clear of the stock rail's actual shape, foot and all; the prototype's undercut: the keep above. Sprung blades'
    // plate, cut round the foot: its 45-degree shadow up toward the rail too, so the plate's edge doesn't overhang it as printed)
    const stock2d = rail2d(oStock).offset(c, 'Miter', 1000);
    const stock = protoOn ? s.union([]) : sweep(sprung ? shadow45(stock2d, -sideS, 3) : stock2d, bOther(v, b), 0, heelOf(v, b) + 10);
    const plate2d = half?.plate2d ?? fdbPlate2d(v, b);
    let plate = s.difference(s.intersection(s.intersection(T(s.extrude(plate2d, plateT), [0, 0, z0]), plateOff), cube([400, 400, 50], [-200, half?.yFront ?? y0, z0 - 10])), [stock]);
    // (the other blade of a joined pair: its rail on its plain plate, as it lies closed)
    if (half) return s.union([plate, s.intersection(bar, cube([400, 400, 50], [-200, half.yFront, z0 - 10]))]);
    if (sprung) plate = sprungUnderside(v, b, plate, plate2d, z0, (m) => s.difference(s.intersection(m, plateOff), [stock]));
    // (sprung blades, lip or not, and rigid ones with a lip: the front bevelled at 45 degrees for the lip over it (LIP,
    // LIP_RIGID), as the reference's; the rail starting where the bevel does)
    const bev = sprung || (lipOn && !!fb.lip), yF = bev ? lipFront(v, b, plate2d).yF : y0;
    if (bev) plate = s.difference(plate, [W.Manifold.hull([-200, 200].flatMap((x) => [[x, yF - 5, z0 + LP.end - 5], [x, yF + LP.run, z1], [x, yF + LP.run, z1 + 5], [x, yF - 5, z1 + 5]] as Vec3[]))]);
    // (the rail no further toward the toe than its plate goes: clear of the end connector, as the plate is)
    const own = [plate, s.intersection(bar, cube([400, 400, 50], [-200, bev ? yF + LP.run : y0, z0 - 10]))];
    // (narrow gauge, both blades on this plate: the other one with it)
    if (v.joined && b !== v.fixed) own.push(tongueHalf(v, b, plate2d, bev ? yF + LP.run + c : y0, (h) => s.difference(s.intersection(h, plateOff), [stock])));
    // (prototype blades: each tucked under its stock rail's head closed, so the pair goes on with the points half way over,
    // the slider with them: what of either would still be under a head there is off it, 0.1 to 0.2 mm where they part)
    if (v.joined && protoOn) {
      const half2 = (b === 0 ? 1 : -1) * fb.ang / 2, clearOf = [0, 1].map((k) => {
        const oS = bO(k), sd = oS < 0 ? 1 : -1, x = oS + sd * (HEAD_HW + PROTO.fit / 2);
        return sweep(sq([60, 40], [sd > 0 ? x : x - 60, z0 - 1]), bOther(v, k), 0, heelOf(v, k) + 5);
      });
      return rot3(s.intersection(s.intersection(rot3(s.union(own), fb.pivot, half2), clearOf[0]), clearOf[1]), fb.pivot, fb.open - half2);
    }
    return rot3(s.union(own), fb.pivot, fb.open);
  };
  /**
   * (bladeRelief) Where a wheel's flange runs over blade b's plate with the blade closed, in plan (RELIEF): inside the
   * blade's own rail, and on a three-way inside the far branch's rail on that side, which parts from the blade's across
   * its plate (the near branch's is the stock rail: its flange runs behind the open blade, off the plate).
   */
  // (all: every route of the set's, the stock rail's too: for the lip on the bed, which lies under each of them)
  const relief2d = (v: SetV, b: number, all = false): CS => {
    const o = bO(b), side = bSide(b), n = 32, s0 = Math.max(0, v.sToe - 4), s1 = heelOf(v, b) + 2;
    const paths = all ? (v.three ? [v.three.S, v.three.L, v.three.R] : [v.ra, v.rb]) : v.three ? [v.three.S, b === 0 ? v.three.R : v.three.L] : [bRt(v, b)];
    return W.CrossSection.union(paths.map((rt) => {
      const edge = (off: number) => Array.from({ length: n + 1 }, (_, k) => railPoint(rt, s0 + ((s1 - s0) * k) / n, o + side * off) as P2);
      return poly([...edge(HEAD_HW), ...edge(HEAD_HW + RELIEF.w).reverse()]);
    }));
  };
  /**
   * (sprung blades) Under the plate: the stud's blind hole at the pin, and the
   * spring's pocket round the post with its two beams (rooted at the pocket's
   * heel end, free just past the post, the post between them) and the
   * supports for its roof (0.2 under it, a slit off the beams and in off the
   * pocket's sides, to break out after printing).
   */
  const sprungUnderside = (v: SetV, b: number, plate: Man, plate2d: CS, z0: number, clip: (m: Man) => Man): Man => {
    const fb = fdbBlades(v)[b], d = sub(fb.pivot, fb.post), u = mul(d, 1 / norm(d)), nn: Pt = [u[1], -u[0]];
    const at = (a: number, c2: number): Vec2 => add(add(fb.post, mul(u, a)), mul(nn, c2)) as Vec2;
    const box = (a0: number, a1: number, c0: number, c1: number) => s.polygon([at(a0, c0), at(a1, c0), at(a1, c1), at(a0, c1)]);
    const give = rad(fb.ang) * norm(d) + p.springPreload * (goesOn(v) ? 2 : 1), h = sprungHalf(give), g2 = sprungGap() / 2;
    // (the pocket inside the plate, its wall all round: also where the plate's cut clear of other track (fdbLayout keeps
    // the beams and their room inside that))
    const root = sprungRoot(fb.root ?? SPRUNG.root, fb), pocket = box(-SPRUNG.past, root, -h, h).intersect(plate2d.offset(-SPRUNG.wall, 'Miter', 1000));
    // (rooted in the pocket's heel-end wall: on into it, so each is one with the plate)
    const beams = W.CrossSection.union([box(-SPRUNG.past + 1, root + 0.8, g2, g2 + SPRUNG.beamW), box(-SPRUNG.past + 1, root + 0.8, -g2 - SPRUNG.beamW, -g2)]).intersect(plate2d.offset(-SPRUNG.wall, 'Miter', 1000));
    const supports = pocket.offset(-0.9, 'Miter', 1000).subtract(W.CrossSection.union([beams, box(-SPRUNG.past, root, -g2, g2)]).offset(SPRUNG.slit, 'Miter', 1000));
    const hole = T(s.cylinder(SP.holeDepth + 1, SPRUNG.holeD / 2, SPRUNG.holeD / 2, 40), [fb.pivot[0], fb.pivot[1], z0 - 1]);
    // (bladeRelief: the flanges' groove in the top, but where too little plate would be left over the pocket or the stud's hole)
    const thin = [...(plateT - SP.pocketH - RELIEF.depth < RELIEF.roof - 1e-9 ? [pocket.offset(0.4, 'Round', 2, 16)] : []),
      ...(plateT - SP.holeDepth - RELIEF.depth < RELIEF.cap - 1e-9 ? [circle(SPRUNG.holeD / 2 + 0.4, 40, fb.pivot)] : [])];
    const relief = p.bladeRelief ? relief2d(v, b).subtract(W.CrossSection.union(thin)) : undefined;
    return s.union([
      s.difference(plate, [T(s.extrude(pocket, SP.pocketH + 1), [0, 0, z0 - 1]), hole, ...(relief && relief.area() > 0.01 ? [T(s.extrude(relief, RELIEF.depth + 1), [0, 0, z0 + plateT - RELIEF.depth])] : [])]),
      clip(T(s.extrude(beams, SP.beamH), [0, 0, z0])),
      ...(supports.area() > 1 ? [support(s, clip(T(s.extrude(supports, SP.pocketH - SPRUNG.supportGap), [0, 0, z0])))] : []),
    ]);
  };

  // ---------- prototype blades (bladeStyle 'prototype') ----------
  // As a real switch's points: each switch rail planed down to a point that
  // lies tight against the stock rail's gauge face, its foot and the lower
  // part of its head tucked in under the stock rail's head, which is
  // undercut along the points for it (so a wheel's flange can't catch the
  // point, and the stock rail's head holds the blade down, as Peco's tabs
  // under the stock rails do). The point is cut off where it's still wide
  // enough to print (a real point is blunted too, to about 6 mm). It turns
  // at the heel on its pin, as before (a loose heel); the slider is its tie
  // bar, moved up to the points (see pointsSet's throwY).
  const protoOn = fdb && p.bladeStyle === 'prototype';
  /** The undercut: how deep into the stock rail's gauge face, the lip of head left over it, how tight the blade fits, its point's least width. */
  const PROTO = { cut: 0.8, lip: 1.0, fit: 0.15, tipW: 0.6 };
  /** Where a blade may be, in the stock rail's section (it at offset oS, its gauge side toward sideS): off the head, in under the undercut, with a fit's clearance. */
  const protoKeep2d = (oS: number, sideS: number, fit: number, zlo: number, ztop: number): CS => {
    const fx = oS + sideS * HEAD_HW, zU = railTop - PROTO.lip, u = PROTO.cut;
    const lat = (d: number) => fx + sideS * d;
    const pts: Vec2[] = [[lat(fit - u), zlo], [lat(fit - u), zU - u], [lat(fit), zU], [lat(fit), ztop], [lat(30), ztop], [lat(30), zlo]];
    return s.polygon(sideS > 0 ? pts : [...pts].reverse());
  };
  /** The undercut cut from the stock rails (and their flares, with ballast): the gauge side under the lip, chamfered up to it so it prints. */
  // (both of a joined pair's: narrow gauge's other blade, on the moving one's plate, closes on its stock rail as tight. That
  // rail had no undercut, and the blade stood in it, 55 to 93 mm3; on ballast, its foot in the plate too, up to 143)
  const protoUndercut = (v: SetV) => s.union((v.joined ? [0, 1] : blades(v)).map((b) => {
    const oS = bO(b), sideS = oS < 0 ? 1 : -1, fx = oS + sideS * HEAD_HW, zU = railTop - PROTO.lip, u = PROTO.cut;
    const lat = (d: number) => fx + sideS * d;
    const pts: Vec2[] = [[lat(-u), bedTop - 0.01], [lat(-u), zU - u], [lat(0), zU], [lat(3), zU], [lat(3), bedTop - 0.01]];
    return sweep(s.polygon(sideS > 0 ? pts : [...pts].reverse()), bOther(v, b), Math.max(0, v.sToe - 2), protoPlaneEnd(v, b));
  }));
  /** Where the blade's top is wide enough to print, from its toe: its point. */
  const protoTip = (v: SetV, b: number) => {
    const rt = bRt(v, b), o = bO(b), sideS = o < 0 ? 1 : -1, st = bOther(v, b);
    for (let sb = v.sToe; sb < heelOf(v, b); sb += 0.25) {
      const lat = routeLat(st, railPoint(rt, sb, o));
      if (Math.min(2 * HEAD_HW, sideS * (lat - o) - PROTO.fit) >= PROTO.tipW) return sb;
    }
    return v.sToe;
  };
  /** How far along the stock rail the undercut runs: until the blade (open or closed) is well clear of it. */
  const protoPlaneEnd = (v: SetV, b: number) => {
    const rt = bRt(v, b), o = bO(b), sideS = o < 0 ? 1 : -1, st = bOther(v, b);
    for (let sb = v.sToe; sb < heelOf(v, b); sb += 0.5) if (sideS * (routeLat(st, railPoint(rt, sb, o)) - o) > 2 * HEAD_HW + PROTO.cut + 1) return sOf(st, railPoint(rt, sb, o)) + 1;
    return heelOf(v, b);
  };
  // The slider goes in from the top: down through the lever's opening in
  // the arm, then (bending a little) along its tunnel under the bed's top,
  // its posts along their groove (under the stock rail too); the blades go
  // on after it. Its tunnel has a floor: nothing open underneath, and the
  // opening stops short of the arm's end. Printed on its side, so its posts
  // and the fork's prongs lie along the layers: hence the posts' teardrop,
  // pointed down as printed (at -y as assembled).
  /** A post's section at q (with m round it): a teardrop pointed to -y. */
  const fdbPost2d = (q: Pt, m: number) => W.CrossSection.hull([circle(FDB.postD / 2 + m, 24, q), circle(0.05 + m, 8, [q[0], q[1] - (FDB.postD / 2) * Math.SQRT2])]);
  /** Where each post is as modelled (blade 0 closed, pressed by the preload): the moving blades', or all: where both would be. */
  const fdbPostAt = (v: SetV, all = false) => fdbPostsOf(v, p, all);
  /** The slider in two parts (fdbSplit): where its arm runs under other track, and it can. */
  const split = (v: SetV) => fdb && v.under && v.underOk;
  /** (the slider in two parts) a peg's section at q (with m round it): a teardrop pointed to -y, as the posts'. */
  const peg2d = (q: Pt, m: number) => W.CrossSection.hull([circle(SPLIT.pegD / 2 + m, 20, q), circle(0.05 + m, 8, [q[0], q[1] - (SPLIT.pegD / 2) * Math.SQRT2 - m * (Math.SQRT2 - 1)])]);
  /** The lever's opening through the arm, in x: over the fork's travel, and on toward the arm's end, short of it. */
  const fdbMouth = (v: SetV, at = fx(v)) => {
    const f0 = Math.min(at - forkHw, at + v.leverTravel + forkHw) - c - 1, f1 = Math.max(at - forkHw, at + v.leverTravel + forkHw) + c + 1;
    // (the lever's housing at a corner: at the throw bar only the tab's travel, the run's walls round it)
    if (v.corner) return [f0, f1];
    const xOut = v.throwDir * Math.ceil((v.throwDir * (v.leverX + v.throwDir * 10)) / STUD - 1e-6) * STUD, wall = xOut - v.throwDir * 2.4;
    return v.throwDir > 0 ? [f0, Math.max(f1, wall)] : [Math.min(f0, wall), f1];
  };
  const fdbFloor = () => g.layerZ0 - c;
  /** The slider's footprint: its travel, from the far post out to the lever's opening. */
  const fdbSlot2d = (v: SetV, m: number) => {
    // (a nail switch: under the points only, its posts' and the over-centre spring's post's travel)
    if (v.nail) {
      const xn = nailXs(v), lo = Math.min(...xn) - v.leverTravel - 4, hi = Math.max(...xn) + v.leverTravel + 4;
      // (BrickTracks' stand's: out to each eye, its travel either way and its ring round it)
      if (v.bt) return W.CrossSection.union([sq([hi - lo, rodW + 2 * (c + m)], [lo, v.throwY - rodW / 2 - c - m]), ...btEyes(v, G).map((e) => btEyeRoom(v, e, m))]);
      return sq([hi - lo, rodW + 2 * (c + m)], [lo, v.throwY - rodW / 2 - c - m]);
    }
    const xs = [...fdbPostAt(v).map((q) => q[0]), ...snapXs(v), ...(ocOn(v) ? [ocGeo(v).P[0]] : []), fx(v), ...fdbMouth(v), ...(split(v) ? [fdbSplit(v, p).a, fdbSplit(v, p).b] : [])];
    const x0 = Math.min(...xs) - v.leverTravel - 4, x1 = Math.max(...xs) + v.leverTravel + 4;
    const [m0, m1] = fdbMouth(v), a = Math.max(x0, Math.min(x1, v.throwDir > 0 ? m1 : m0));
    const lo = v.throwDir > 0 ? x0 : a, hi = v.throwDir > 0 ? a : x1;
    return sq([hi - lo, rodW + 2 * (c + m)], [lo, v.throwY - rodW / 2 - c - m]);
  };
  /** (throwBt) Room for an eye and the bar to it: from the slider's posts' side out past the eye's travel either way (a little off the far end's). */
  // (the slider slides in along it from one end, its far eye first: as wide as an eye all along)
  const btEyeRoom = (v: SetV, e: Pt, m: number) => {
    // (a three-way's, one side only: from its own post's far side, not the middle, where the other blade's slider may be)
    const d = Math.sign(e[0]), xn = nailXs(v), from = !v.three ? 0 : d > 0 ? Math.min(...xn) - v.leverTravel - 4 : Math.max(...xn) + v.leverTravel + 4;
    const r = BT_TAB.eyeD / 2 + c + m, T2 = v.leverTravel + 1, x0 = Math.min(from, e[0] - BT_TAB.eyeX - c - m - T2), x1 = Math.max(from, e[0] + BT_TAB.eyeX + c + m + T2);
    return sq([x1 - x0, 2 * r], [x0, v.throwY - r]);
  };
  /** (throwBt) The stand's way down to each eye: open from above over its travel, out through the bed's side. */
  const btNotch = (v: SetV) => s.union(btEyes(v, G).map((e) => {
    const r = BT_TAB.eyeD / 2 + c, T2 = v.leverTravel + 1, d = Math.sign(e[0]), x0 = e[0] - d * (r + T2), x1 = e[0] + d * 40;
    return cube([Math.abs(x1 - x0), 2 * r, 30], [Math.min(x0, x1), v.throwY - r, g.layerTop - 0.01]);
  }));
  /** The posts' groove up through the bed's top, from their travel out to the lever's opening. */
  const fdbGroove = (v: SetV) => {
    // (the slider in two parts: open only where the posts' piece goes in, at the points, as wide as the bar; up past the posts' tops)
    if (split(v)) { const sp = fdbSplit(v, p); return cube([sp.o1 - sp.o0, 2 * sp.hw, postTop + 0.4 - g.layerTop + 0.01], [sp.o0, v.throwY - sp.hw, g.layerTop - 0.01]); }
    // (and the snap clamp's post)
    const qs = [...fdbPostAt(v), ...snapXs(v).map((x): Pt => [x, v.throwY])], T2 = v.leverTravel + 1, [m0, m1] = v.nail ? [0, 0] : fdbMouth(v);
    // (a nail switch: from post to post, each's travel either way)
    // (BrickTracks' stand's: on out to an eye, whose notch is open on out: the slider goes in along it, posts and all)
    const eye = v.bt ? btEyes(v, G).find((e) => e[0] * v.throwDir > 0) ?? btEyes(v, G)[0] : undefined;
    const mouth = eye ? eye[0] : v.nail ? qs.reduce((a, q) => (v.throwDir * q[0] > v.throwDir * a[0] ? q : a))[0] + v.throwDir * T2 : (m0 + m1) / 2;
    // (wide enough for the posts wherever they are as the blades swing: their y moves a little)
    const dy = Math.max(0, ...fdbBlades(v).filter((_, b) => b !== v.fixed).flatMap((f) => [f.open, f.open === 0 ? f.ang : 0].map((a) => Math.abs(rotAbout(f.post, f.pivot, a)[1] - v.throwY)))) + 0.2;
    const far = qs.reduce((a, q) => (v.throwDir * q[0] < v.throwDir * a[0] ? q : a));
    const groove = W.CrossSection.hull([fdbPost2d([far[0] - v.throwDir * T2, v.throwY - dy], c), fdbPost2d([far[0] - v.throwDir * T2, v.throwY + dy], c),
      fdbPost2d([mouth, v.throwY - dy], c), fdbPost2d([mouth, v.throwY + dy], c)]);
    // (up past the posts' tops: through the stock rail's foot too, where they pass under it going in)
    const top = postTop + 0.4;
    return T(s.extrude(groove, top - g.layerTop + 0.01), [0, 0, g.layerTop - 0.01]);
  };
  /** Cut from the bed: the slider's tunnel (floored) and its posts' groove. */
  // (undercut false: without the prototype blades' undercut, for the lips over their fronts: in front of the plates, where no blade goes)
  const fdbPockets = (v: SetV, undercut = true) => s.union([T(s.extrude(fdbSlot2d(v, 0), g.layerTop + c - fdbFloor()), [0, 0, fdbFloor()]), fdbGroove(v),
    ...(ocOn(v) ? [ocPocket(v)] : []), ...(snapOn(v) ? [snapPocket(v)] : []), ...(protoOn && undercut ? [protoUndercut(v)] : []), ...(v.bt ? [btNotch(v)] : [])]);
  /** The slider bar: posts up into the blades, the fork for the lever's tip at its end. */
  const fdbSlider = (v: SetV) => {
    const z0 = g.layerZ0, z1 = g.layerTop;
    if (v.nail) {
      // (a nail switch: the bar under the points only, its posts and the over-centre spring's post on it; no fork)
      const xn = nailXs(v), band = sq([1000, rodW], [-500, v.throwY - rodW / 2]);
      const posts = fdbPostAt(v).map((q) => T(s.extrude(fdbPost2d(q, 0).intersect(band), postTop - z1 + 0.01), [0, 0, z1 - 0.01]));
      // (BrickTracks' stand's: the bar on out to each eye, as wide as the eyes all along (it prints on its side: an eye
      // wider than the bar left the bar hanging between them), each eye's hole upright for the stand's peg, a square
      // on its corner round the peg (printed on its side, a round hole's top hangs; a diamond's faces are at 45))
      if (v.bt) {
        const eyes = btEyes(v, G), hole = (p.btEyeHole ?? BT_TAB.hole) / 2 * Math.SQRT2, hw = BT_TAB.eyeD / 2;
        const wide = sq([1000, 2 * hw], [-500, v.throwY - hw]), postsW = fdbPostAt(v).map((q) => T(s.extrude(fdbPost2d(q, 0).intersect(wide), postTop - z1 + 0.01), [0, 0, z1 - 0.01]));
        // (from eye to eye; a three-way's, from its eye to past its post)
        const ends = [...eyes.flatMap((e) => [e[0] - BT_TAB.eyeX, e[0] + BT_TAB.eyeX]), ...xn.flatMap((x) => [x - 3, x + 3])], b0 = Math.min(...ends), b1 = Math.max(...ends);
        const bar = s.union([cube([b1 - b0, 2 * hw, z1 - z0], [b0, v.throwY - hw, z0]), ...postsW]);
        return s.difference(bar, eyes.map((e) => T(s.extrude(new W.CrossSection([[[e[0] - hole, e[1]], [e[0], e[1] - hole], [e[0] + hole, e[1]], [e[0], e[1] + hole]]]), z1 - z0 + 2), [0, 0, z0 - 1])));
      }
      return s.union([cube([Math.max(...xn) - Math.min(...xn) + 6, rodW, z1 - z0], [Math.min(...xn) - 3, v.throwY - rodW / 2, z0]), ...posts, ...fdbSliderExtra(v)]);
    }
    // (the bar as far as the over-centre spring's post, or the snap clamp's: with one moving blade it's past that blade's)
    const xs = [...fdbPostAt(v).map((q) => q[0]), ...snapXs(v), ...(ocOn(v) ? [ocGeo(v).P[0]] : []), fx(v)], x0 = Math.min(...xs) - 3;
    // (a switch stand's lever on the left: the bar's far end is past the far post, not the yoke: 3 past it as its other
    // end is, not the yoke's half-width (5), which ran 1 mm into the tunnel's end at the travel's end)
    const x1 = Math.max(...xs) + (p.throwStand && v.throwDir < 0 ? 3 : v.corner ? ROD.tabW / 2 + 1 : forkHw);
    const slotW = g.leverTipD + 2 * c, m = v.forkMouthHw;
    // (the posts up into the blades, to just under the plates' tops; no wider than the bar, which prints on its side:
    // a teardrop's tip past a narrow bar's side (the sprung blades' on track alone) would leave the bar hanging over the bed)
    const band = sq([1000, rodW], [-500, v.throwY - rodW / 2]);
    const posts = fdbPostAt(v).map((q) => T(s.extrude(fdbPost2d(q, 0).intersect(band), postTop - z1 + 0.01), [0, 0, z1 - 0.01]));
    // (the lever's housing at a corner: no fork, a tab up into the tie-rod's hole instead)
    const fork = v.corner ? cube([ROD.tabW, rodW, rodZ(v)[1] - 0.2 - z0], [fx(v) - ROD.tabW / 2, v.throwY - rodW / 2, z0])
      : cube([2 * forkHw, rodW, v.forkTop - z0], [v.forkX - forkHw, v.throwY - rodW / 2, z0]);
    let body: Man;
    if (split(v)) {
      // (in two parts: the bar, its end under the posts' piece a tongue half its height, with a hole for each peg)
      const sp = fdbSplit(v, p), zm = (z0 + z1) / 2, k = v.throwDir > 0 ? sp.b + c : sp.a - c;
      const [f0, f1] = v.throwDir > 0 ? [k, x1] : [x0, k], [t0, t1] = v.throwDir > 0 ? [Math.min(x0, sp.a), k + 0.01] : [k - 0.01, Math.max(x1, sp.b)];
      const holes = sp.posts.map((q) => T(s.extrude(peg2d([q[0], v.throwY + SPLIT.pegY], c), zm - z0 + 0.02), [0, 0, z0 - 0.01]));
      body = s.difference(s.union([cube([f1 - f0, rodW, z1 - z0], [f0, v.throwY - rodW / 2, z0]), cube([t1 - t0, rodW, zm - z0], [t0, v.throwY - rodW / 2, z0]), fork]), holes);
    } else body = s.union([cube([x1 - x0, rodW, z1 - z0], [x0, v.throwY - rodW / 2, z0]), ...posts, ...fdbSliderExtra(v), fork]);
    if (v.stand) {
      // (the stand's yoke: a slot as wide as its eccentric, open at the top for it to go in, down past where it's lowest)
      const sw2 = STAND.eccD / 2 + c, bot = v.standZ - v.standE * sind(STAND.overDeg) - STAND.eccD / 2 - c;
      return s.difference(body, [cube([2 * sw2, 2 * rodW, v.forkTop - bot + 1], [v.forkX - sw2, v.throwY - rodW, bot])]);
    }
    if (v.corner) return body;
    const slot2d = W.CrossSection.union([
      sq([slotW, Math.max(0.1, v.leverTipZ - z0 - 0.6)], [-slotW / 2, z0 + 0.6]),
      W.CrossSection.hull([circle(slotW / 2, 32, [0, v.leverTipZ]), circle(slotW / 2, 32, [0, g.leverTipLow])]),
      sq([2 * m, v.forkTop - v.leverTipZ + 0.01], [-m, v.leverTipZ]),
    ]);
    return s.difference(body, [T(R(T(s.extrude(slot2d, 2 * rodW), [0, 0, -rodW]), [90, 0, 0]), [v.forkX, v.throwY, 0])]);
  };
  /** (the slider in two parts) The piece with the posts: the bar's upper half over the tongue, a peg down into it under each post. */
  const fdbPostPiece = (v: SetV) => {
    const sp = fdbSplit(v, p), z0 = g.layerZ0, z1 = g.layerTop, zm = (z0 + z1) / 2;
    const band = sq([1000, rodW], [-500, v.throwY - rodW / 2]);
    const posts = sp.posts.map((q) => T(s.extrude(fdbPost2d(q, 0).intersect(band), postTop - z1 + 0.01), [0, 0, z1 - 0.01]));
    const pegs = sp.posts.map((q) => T(s.extrude(peg2d([q[0], v.throwY + SPLIT.pegY], 0), zm - z0 - 0.2 + 0.01), [0, 0, z0 + 0.2]));
    return s.union([cube([sp.b - sp.a, rodW, z1 - zm], [sp.a, v.throwY - rodW / 2, zm]), ...posts, ...pegs, ...fdbSliderExtra(v)]);
  };
  /** More on the slider: (Peco's spring) the post its spring's end goes on. */
  const fdbSliderExtra = (v: SetV): Man[] => (ocOn(v) ? [ocPost(v)] : snapOn(v) ? [snapPost(v)] : []);
  // The lever's housing at a corner (leverAt; Aaron's reference double slip's, its four levers at its four outer
  // corners): the slider's end, out past the sleepers' ends, has a tab standing up in place of its fork. A tie-rod, flat,
  // runs along the track from there to the lever: a long leg, inside the lever's ears, with a hole the tab's in; at the
  // lever a short leg across, between the ears (as the slider's bar beside a throw bar), ending in the slider's fork for
  // the lever's tip. The lever moves the rod across, the rod the slider. The rod lies in a groove open at the top in a run
  // raised along outside the sleepers' ends from the throw bar to the lever's housing; it goes in after the slider, from
  // above, its hole over the tab; the lever last. Printed flat: the fork's prongs stand up (the slider's, beside a throw
  // bar, print on its side for its posts: the rod has none), nothing hangs under it.
  /** the rod's thickness, its long leg's width (x), its wall past the tab's hole, the slider's tab's width (x) */
  const ROD = { t: 2.5, legW: 4, wall: 1.2, tabW: 3 };
  /** The rod's bottom and top: on the slider's bar's top, by the clearance. */
  const rodZ = (_v: SetV): [number, number] => [g.layerTop + c, g.layerTop + c + ROD.t];
  /** (the lever's housing at a corner) how much higher the lever is than beside a throw bar: its fork is on the rod, not the slider. */
  const cornerDz = (v: SetV) => (v.corner ? g.layerTop + c - g.layerZ0 : 0);
  /** The run's top, over the rod's. */
  const rodTop = () => g.layerTop + c + ROD.t + 0.2;
  /** The rod's long leg's middle (x): on the track's side of the lever's ears (4 each side of it), clear of them all its travel (+x). */
  const rodX = (v: SetV) => v.leverX - v.throwDir * (4 + 2 * c + ROD.legW / 2) - (v.throwDir > 0 ? v.leverTravel : 0);
  /** Where the slider's end is, for its tab and the opening the tab's in (fdbMouth): beside a throw bar, its fork, for the lever's tip. */
  const fx = (v: SetV) => (v.corner ? rodX(v) : v.forkX);
  /** The rod's long leg's ends (y): at the lever, the short leg's far side; at the throw bar, its wall past the tab's hole. */
  const rodYs = (v: SetV): [number, number] => {
    const s0 = Math.sign(v.throwY - v.leverY), a = v.leverY - s0 * (rodW / 2), b = v.throwY + s0 * (rodW / 2 + c + ROD.wall);
    return [Math.min(a, b), Math.max(a, b)];
  };
  /** The rod's grooves (each its travel, +x, and the clearance) and the run round them, a wall each side, out to the arm's end. */
  const rodRun = (v: SetV) => {
    const [y0, y1] = rodYs(v), xr = rodX(v), a = xr - ROD.legW / 2 - c, b = xr + ROD.legW / 2 + c + v.leverTravel, [m0, m1] = fdbMouth(v);
    // (the short leg and the fork: from the long leg to the fork's far side)
    const sa = Math.min(xr - ROD.legW / 2, v.forkX - forkHw) - c, sb = Math.max(xr + ROD.legW / 2, v.forkX + forkHw) + c + v.leverTravel;
    const xOut = v.throwDir * Math.ceil((v.throwDir * (v.leverX + v.throwDir * 10)) / STUD - 1e-6) * STUD;
    return { a, b, sa, sb, gy0: y0 - c, gy1: y1 + c, x0: Math.min(a - 2, m0 - 2, xOut), x1: Math.max(b + 2, m1 + 2, xOut), y0: Math.min(y0, v.leverY - g.armW / 2) - c - 2, y1: Math.max(y1, v.leverY + g.armW / 2) + c + 2 };
  };
  /**
   * (the lever's housing at a corner) The arm, as [x0, x1, y0, y1] (as throwArm builds them): at the throw bar, from the
   * stock rail out to the run, only as wide as the slider's tunnel and the tab's opening need (a full 3-stud arm there,
   * sloping with a slip's diagonal track, reached across its middle, where it's cut in two); the arm round the lever,
   * as beside a throw bar, to the run; the run, raised over the rod, round the lever too.
   */
  const cornerRects = (v: SetV): [number, number, number, number][] => {
    const xIn = v.throwStockX, r = rodRun(v), hw = rodW / 2 + c + ROD.wall + c + 2, xr = v.throwDir > 0 ? r.x0 : r.x1;
    const lo = (x: number) => Math.min(xIn, x), hi = (x: number) => Math.max(xIn, x);
    return [[lo(xr), hi(xr), v.throwY - hw, v.throwY + hw], [lo(xr), hi(xr), v.leverY - g.armW / 2, v.leverY + g.armW / 2], [r.x0, r.x1, Math.min(r.y0, v.throwY - hw), Math.max(r.y1, v.throwY + hw)]];
  };
  const rodGroove = (v: SetV) => {
    const r = rodRun(v), z = rodZ(v)[0] - c;
    return s.union([cube([r.b - r.a, r.gy1 - r.gy0, 30], [r.a, r.gy0, z]), cube([r.sb - r.sa, rodW + 2 * c, 30], [r.sa, v.leverY - rodW / 2 - c, z])]);
  };
  /** The fork for the lever's tip, the slider's beside a throw bar, at y, dz higher, and its slot (to cut from it and what it's on). */
  const forkSolid = (v: SetV, y: number, dz: number) => {
    const z0 = g.layerZ0, slotW = g.leverTipD + 2 * c, m = v.forkMouthHw;
    const fork = cube([2 * forkHw, rodW, v.forkTop - z0], [v.forkX - forkHw, y - rodW / 2, z0]);
    const slot2d = W.CrossSection.union([
      sq([slotW, Math.max(0.1, v.leverTipZ - z0 - 0.6)], [-slotW / 2, z0 + 0.6]),
      W.CrossSection.hull([circle(slotW / 2, 32, [0, v.leverTipZ]), circle(slotW / 2, 32, [0, g.leverTipLow])]),
      sq([2 * m, v.forkTop - v.leverTipZ + 0.01], [-m, v.leverTipZ]),
    ]);
    return { fork: T(fork, [0, 0, dz]), slot: T(R(T(s.extrude(slot2d, 2 * rodW), [0, 0, -rodW]), [90, 0, 0]), [v.forkX, y, dz]) };
  };
  /** The tie-rod, as assembled. */
  const rodPart = (v: SetV) => {
    const [z0, z1] = rodZ(v), [y0, y1] = rodYs(v), xr = rodX(v), xa = Math.min(xr, v.forkX), xb = Math.max(xr, v.forkX);
    const f = forkSolid(v, v.leverY, cornerDz(v));
    return s.difference(s.union([cube([ROD.legW, y1 - y0, z1 - z0], [xr - ROD.legW / 2, y0, z0]), cube([xb - xa, rodW, z1 - z0], [xa, v.leverY - rodW / 2, z0]), f.fork]), [
      cube([ROD.tabW + 2 * c, rodW + 2 * c, z1 - z0 + 2], [xr - ROD.tabW / 2 - c, v.throwY - rodW / 2 - c, z0 - 1]), f.slot,
    ]);
  };
  /** The tie-rod lying flat, ready to print. */
  const rodPrint = (v: SetV) => { const m = rodPart(v), bb = m.boundingBox(); return T(m, [-(bb.min[0] + bb.max[0]) / 2, -(bb.min[1] + bb.max[1]) / 2, -bb.min[2]]); };
  /** The channel through the arm for the slider's fork and the lever. */
  const fdbChannel = (v: SetV) => {
    if (v.nail) return s.union([T(s.extrude(fdbSlot2d(v, 0), g.layerTop + c - fdbFloor()), [0, 0, fdbFloor()]), fdbGroove(v), ...(v.bt ? [btNotch(v)] : [])]);
    // (wide enough for the slider to go down through, as well as the lever's tip)
    const wf = leverT() + 2 * c, [g0, g1] = fdbMouth(v);
    // (and the posts' groove: the arm's top is over it too)
    // (the snap clamp on the arm: its pit)
    return s.union([T(s.extrude(fdbSlot2d(v, 0), g.layerTop + c - fdbFloor()), [0, 0, fdbFloor()]), cube([g1 - g0, wf, 30], [g0, v.throwY - wf / 2, fdbFloor()]), fdbGroove(v),
      ...(v.stand ? [standPocket(v)] : []), ...(snapOn(v) && v.snap!.on === 'arm' ? [snapPocket(v)] : []),
      // (the lever's housing at a corner: the tie-rod's groove, open at the top, and the lever's opening there, down past its tip)
      ...(v.corner ? [rodGroove(v), (() => { const [h0, h1] = fdbMouth({ ...v, corner: false }); return cube([h1 - h0, wf, 30], [h0, v.leverY - wf / 2, rodZ(v)[0] - c]); })()] : [])]);
  };
  /**
   * (sprung blades on track alone) What the slider's bar rests on over the
   * underside's hollow (its groove goes down into it): at each stud corner
   * along the groove, between the stud rows, a solid post as wide as an
   * anti-stud tube, up to the bed, the groove cut down through it. Its floor
   * is under the bar, its sides joined to the bed; it clears a baseplate's
   * studs as a tube does. (The reference's groove has a floor along most of it.)
   */
  const fdbRests = (v: SetV): Man | undefined => {
    if (!sprungLow(p)) return undefined;
    const bb = fdbSlot2d(v, 0).bounds(), out: CS[] = [];
    // (at the underside grid's stud corners along the throw line: x = gx mod 8, where it's square to the frame)
    const gx = squareGrid(GR) ? ((GR[0] % STUD) + STUD) % STUD : 0;
    for (let x = Math.ceil((bb.min[0] + 2 - gx) / STUD) * STUD + gx; x <= bb.max[0] - 2 + 1e-9; x += STUD) out.push(circle((TUBE_OD - (p.antistudFit ?? ANTISTUD_FIT)) / 2, 24, [x, v.throwY]));
    // (and a floor under the whole groove and the lever's opening, between the rests: the channel closed underneath
    // wherever a baseplate's stud isn't (the studs either side of the groove, 0.1 clear, as the tubes are))
    const ch = throwChannel(v), foot = ch.slice(fdbFloor() + 0.05).add(pointsPockets(v).slice(fdbFloor() + 0.05)).intersect(sq([bb.max[0] - bb.min[0], 40], [bb.min[0], v.throwY - 20]));
    // (0.15 clear, a hair more than the tubes' 0.1: the groove is as wide as the room between two stud rows less 0.1 a
    // side, so at 0.1 each stud's circle only touched the groove's side, along a line from its floor up, the floor's
    // two sides of it meeting there edge to edge. A part's mesh read back in (kernel.ts flat, a slicer) can join such
    // an edge wrongly: 0.7 mm3 of floor in the groove, in the slider, on the 45-degree double slip)
    const studR = TRACK_DEFAULTS.studD / 2 + 0.15, studs: CS[] = [];
    // (the underside grid's studs about it)
    const box = [[bb.min[0] - 8, v.throwY - 16], [bb.max[0] + 8, v.throwY - 16], [bb.min[0] - 8, v.throwY + 16], [bb.max[0] + 8, v.throwY + 16]].map((q) => worldToPose(GR, q as Pt));
    for (let i = Math.floor(Math.min(...box.map((q) => q[0])) / 8) - 1; i <= Math.ceil(Math.max(...box.map((q) => q[0])) / 8); i++)
      for (let j = Math.floor(Math.min(...box.map((q) => q[1])) / 8) - 1; j <= Math.ceil(Math.max(...box.map((q) => q[1])) / 8); j++) studs.push(circle(studR, 24, poseToWorld(GR, [4 + 8 * i, 4 + 8 * j])));
    out.push(foot.offset(1, 'Round', 2, 24));
    // (all of it clear of the underside grid's studs: on a frame off that grid the rests too)
    // (BrickTracks' stand's: the groove runs on out of the sleepers' ends, open; its rests stop there, not out past them)
    const xe = v.bt ? Math.max(sleeperLen / 2, ...btEyes(v, G).map((e) => Math.abs(e[0]) + STUD / 2)) : 0;
    let rests = W.CrossSection.union(out).subtract(W.CrossSection.union(studs));
    if (v.bt) rests = rests.intersect(sq([2 * xe, 80], [-xe, v.throwY - 40]));
    return s.difference(s.extrude(rests, bedTop), [pointsPockets(v), ch]);
  };
  /** (blades with a lip over the front) A blade's plate front, closed: where it is (y) and its two ends (x), from the plate's outline. */
  const lipFront = (v: SetV, b: number, plate2d = fdbPlate2d(v, b)) => {
    // (cut off clear of the end connector (fdbBladePart), or where its outline starts)
    const yF = Math.max(v.toeY - 1, 8 + c, plate2d.bounds().min[1]), fr = plate2d.intersect(sq([400, 0.5], [-200, yF])).bounds();
    return { yF, xa: fr.min[0], xb: fr.max[0] };
  };
  /**
   * (sprung blades, or rigid ones with bladeLip 'front') The lip over a blade's front (LIP, LIP_RIGID), standing on the bed:
   * across from its stock rail to past the plate's front edge open, by 1;
   * the plate clear under it all the way from closed to open (the lip as for
   * the plate closed, turned with it, taken where it is all of those).
   */
  const sprungLip = (v: SetV, b: number): Man => {
    const fb = fdbBlades(v)[b], z0 = bedTop + c, zt = z0 + plateT - LP.below, { yF, xa, xb } = lipFront(v, b);
    const side = bSide(b), sw = fb.ang * side, n = 4, turns = Array.from({ length: n + 1 }, (_, k) => (sw * k) / n);
    const xIn = (side > 0 ? Math.max : Math.min)(...turns.flatMap((a) => [xa, xb].map((x) => rotAbout([x, yF], fb.pivot, a)[0]))) + side;
    const xS = plan.railCross(bOther(v, b), bO(b), yF)[0], x0 = Math.min(xS, xIn), x1 = Math.max(xS, xIn);
    // (in y and z: the foot from the bed up, c off the plate's end, to where the underside starts, c off the bevel; leaning back to the top)
    const yf = yF - c, zf = z0 + LP.end + c * (Math.SQRT2 - 1), h = zt - zf;
    const prism = (q: [number, number][]) => W.Manifold.hull([x0 - 4, x1 + 4].flatMap((x) => q.map(([y, z]) => [x, y, z] as Vec3)));
    const lip0 = s.union([prism([[yf, bedTop - 0.01], [yf, zf], [yf - LP.thick, zf], [yf - LP.thick, bedTop - 0.01]]),
      prism([[yf, zf], [yf + h, zt], [yf - LP.thick + h, zt], [yf - LP.thick, zf]])]);
    return s.intersection(turns.map((a) => rot3(lip0, fb.pivot, a)).reduce((m, q) => m.intersect(q)), cube([x1 - x0, 400, 50], [x0, -200, bedTop - 1]));
  };
  /** (sprung blades, or rigid ones with bladeLip 'front') The lips over the moving blades' fronts (where other track leaves room: the plan's lip, switchPlan). */
  // (bladeRelief: the flanges' groove on through the lip's top, as deep under the rail's top as the plate's)
  const fdbLips = (v: SetV): Man[] => (lipOn ? blades(v).filter((b) => fdbBlades(v)[b].lip).map((b) => s.difference(sprungLip(v, b), [fdbPockets(v, false),
    ...(sprung && p.bladeRelief ? [T(s.extrude(relief2d(v, b, true), 10), [0, 0, bedTop + c + plateT - RELIEF.depth])] : [])])) : []);
  /**
   * A rigid blade's pin and its snap lip, cut for the flanges that run over it: on track alone the lip's top is 3.0
   * under the rail's top, and where a rail passes close by the pin (a three-way's far branch crosses the other blade's
   * pin by the heel; a pin moved in beside its own rail) the deepest flange, 3.45, met it. A groove through its top
   * there, as the sprung plates' (RELIEF: as wide, its floor 3.5 under the rail's top); the lip is whole either side
   * of it and still 0.2 thick in it, so the blade stays on. A pin no flange passes over is as it was.
   */
  const pinRelieved = (v: SetV, at: Pt, pin: Man): Man => {
    const floor = PLATE_H + 6.4 - RELIEF.depth - 3.1, R = FDB.pinD / 2 + c + 0.15;
    if (bedTop + c + FDB.plateT + 0.8 <= floor + 1e-9) return pin;
    const s0 = Math.max(0, v.sToe - 4), s1 = v.sHeel + 8, n = 48;
    const bands = (v.three ? [v.three.S, v.three.L, v.three.R] : [v.ra, v.rb]).flatMap((rt) => [-G, G].map((o) => {
      const edge = (off: number) => Array.from({ length: n + 1 }, (_, k) => railPoint(rt, s0 + ((s1 - s0) * k) / n, o - Math.sign(o) * off) as P2);
      return [edge(HEAD_HW), edge(HEAD_HW + RELIEF.w)];
    })).filter(([a, b]) => [...a, ...b].some((q) => Math.hypot(q[0] - at[0], q[1] - at[1]) < R + RELIEF.w + (s1 - s0) / n));
    if (!bands.length) return pin;
    const cut = W.CrossSection.union(bands.map(([a, b]) => poly([...a, ...b.reverse()]))).intersect(circle(R + 0.5, 24, at));
    return cut.area() < 1e-6 ? pin : s.difference(pin, [T(s.extrude(cut, 2), [0, 0, floor])]);
  };
  /** The pins the blades turn on, standing on the bed. */
  // (each with a little snap lip over the plate, so the blade stays on: the plate's hole squeezes past it)
  const fdbPins = (v: SetV) => s.union([...fdbBlades(v).filter((_, b) => b !== v.fixed).flatMap((f) => sprung
    // (sprung blades: a LEGO stud, the plate's hole over it)
    ? [T(s.cylinder((SP.studH ?? p.studH) + 0.01, t.o.studD / 2, t.o.studD / 2, 40), [f.pivot[0], f.pivot[1], bedTop - 0.01])]
    // (rigid blades with the lip over the front (LIP_RIGID): a plain pin, 0.4 over the plate; it goes in tilted, under the lip)
    : f.lip ? [T(s.cylinder(c + FDB.plateT + 0.4, FDB.pinD / 2, FDB.pinD / 2, 24), [f.pivot[0], f.pivot[1], bedTop - 0.01])]
    : [pinRelieved(v, f.pivot, s.union([T(s.cylinder(c + FDB.plateT + 0.8, FDB.pinD / 2, FDB.pinD / 2, 24), [f.pivot[0], f.pivot[1], bedTop - 0.01]),
      T(s.cylinder(0.7, FDB.pinD / 2 + c + 0.15, FDB.pinD / 2, 24), [f.pivot[0], f.pivot[1], bedTop + c + FDB.plateT + 0.1])]))]), ...(ocOn(v) ? ocPins(v) : []), ...(snapOn(v) ? snapBosses(v) : []), ...fdbLips(v)]);

  // ---------- Peco's over-centre spring (throwAction 'overcentre') ----------
  // Peco's turnouts hold their blades with a V spring between the base and
  // the tie bar: squeezed most with the tie bar in the middle, so it pushes
  // it out to whichever side it's past, and a train trailing through the
  // wrong way pushes the blades over and they stay. Here the "tie bar" is
  // the slider: a post on it, between the blades, and a printed spring
  // (PLA, a meander where Peco's is a wire V) to a pin on the bed each side
  // of it along the track. Two halves, one each way, so their pushes along
  // the track cancel: one alone would press the slider on its tunnel's
  // side, and at this small a swing the friction would outdo it. The spring
  // lies in a pocket in the bed's top, between the blades; it goes on after
  // the slider, its end rings over the pins (snap lips) and its middle ring
  // over the post. Printed flat, it flexes in its plane, along its layers.
  /** Where it all is: the post at rest (the right-hand route's), the pins, the travel; and each half's length at rest, at the middle and free. */
  const ocGeo = (v: SetV) => {
    const qs = fdbPostAt(v, true), T = v.leverTravel, P: Pt = [(qs[0][0] + qs[1][0]) / 2, v.throwY];
    // (the pins over the post's travel's middle, where the spring's squeezed most)
    const A: Pt[] = [1, -1].map((sg) => [P[0] + T / 2, v.throwY + sg * OC.D]);
    const dEnd = Math.hypot(OC.D, T / 2), free = dEnd + OC.preload;
    return { P, A, T, dEnd, free };
  };
  // (not where the snap clamp is: switchPlan's snap. As drawn this spring doesn't hold: its rings are slacker on
  // their pins than it's squeezed, and squeezed harder its own bending and the rings' friction would outdo its push
  // (switch/snap.ts). Left as it is, loose and harmless, for the designs that chose it and for nail switches; the
  // settings say so.)
  // (nor on narrow gauge: ocFits)
  const ocOn = (v: SetV) => fdb && (p.throwAction === 'overcentre' || (v.nail && !p.nailNoSpring && !v.bt)) && !v.three && !v.stand && !v.snap && ocFits(p);
  /** (a nail switch) where along the throw its slider has things on it: its posts, and the over-centre spring's. */
  const nailXs = (v: SetV) => [...fdbPostAt(v).map((q) => q[0]), ...(ocOn(v) ? [ocGeo(v).P[0]] : []), ...snapXs(v)];
  /** The post's hole in the middle ring: round its teardrop, which turns a little in it. */
  const ocHoleR = FDB.postD / 2 * Math.SQRT2 + c;
  /** One half of the spring in plan, from its middle ring's centre (origin) along +u to its pin's ring at u = len: its meander and the pin's ring. */
  const ocHalf2d = (len: number, a: number) => {
    const rP = ocHoleR + OC.ringW, rA = OC.pinD / 2 + c + OC.ringW;
    const u0 = rP + 0.5 + OC.t / 2, u1 = len - rA - 0.5 - OC.t / 2, n = OC.legs;
    const us = Array.from({ length: n }, (_, k) => u0 + ((u1 - u0) * k) / (n - 1));
    const path: Pt[] = [[rP - 0.3, 0], [us[0], 0]];
    us.forEach((u, k) => { const y0 = k === 0 ? 0 : (k % 2 ? a : -a), y1 = k === n - 1 ? 0 : (k % 2 ? -a : a); path.push([u, y0], [u, y1]); });
    path.push([len - rA + 0.3, 0]);
    const strokes = path.slice(1).map((q, k) => W.CrossSection.hull([circle(OC.t / 2, 12, path[k]), circle(OC.t / 2, 12, q)]));
    return W.CrossSection.union([...strokes, circle(rA, 40, [len, 0]).subtract(circle(OC.pinD / 2 + c, 32, [len, 0]))]);
  };
  /** The middle ring. */
  const ocRing2d = () => circle(ocHoleR + OC.ringW, 40).subtract(circle(ocHoleR, 32));
  /** The spring in plan with its middle ring at P, each half reaching to its pin; a: its meander's reach each side. */
  const ocSpring2d = (P: Pt, A: Pt[], a: number) => W.CrossSection.union([ocRing2d().translate(P as Vec2),
    ...A.map((q) => { const d = sub(q, P); return ocHalf2d(norm(d), a).rotate((Math.atan2(d[1], d[0]) * 180) / Math.PI).translate(P as Vec2); })]);
  /**
   * How far the meander reaches each side (OC.amp, or less): as far as leaves it clear of the blades' plates wherever
   * the slider is, each blade turned as far as the slider's gone. (Sprung blades' plates reach nearer the middle of the
   * track than rigid ones': a left switch's were 0.3 into the spring at its travel's end, 0.6 mm3.)
   */
  const ocAmps = new Map<SetV, number>();
  const ocAmp = (v: SetV) => {
    const had = ocAmps.get(v);
    if (had !== undefined) return had;
    const o = ocGeo(v), n = 6, slab = cube([2000, 2000, OC.h + 2 * c], [-1000, -1000, ocZ0() - c]);
    const bl = blades(v).filter((b) => b !== v.fixed).map((b) => { const f = fdbBlades(v)[b]; return { cs: s.intersection(fdbBladePart(v, b), slab).project(), at: f.pivot, swing: b === 0 ? f.ang : -f.open }; });
    const clear = (a: number) => Array.from({ length: n + 1 }, (_, k) => k / n).every((at) => {
      const sp = ocSpring2d([o.P[0] + at * o.T, o.P[1]], o.A, a).offset(c, 'Round', 2, 8);
      return bl.every((q) => sp.intersect(q.cs.translate([-q.at[0], -q.at[1]]).rotate(q.swing * at).translate(q.at as Vec2)).area() < 0.01);
    });
    const amp = [OC.amp, 2.7, 2.4, 2.1, 1.8, 1.5].find(clear) ?? 1.5;
    ocAmps.set(v, amp);
    return amp;
  };
  const ocZ0 = () => g.layerTop + c;
  /** The spring as assembled (at rest: squeezed to its pins, the post at the right-hand route's end). */
  // (at: how far along its travel the slider is, 0 to 1: the middle ring with its post, each half squeezed to its pin from there)
  const ocPart = (v: SetV, at = 0) => { const o = ocGeo(v); return T(s.extrude(ocSpring2d([o.P[0] + at * o.T, o.P[1]], o.A, ocAmp(v)), OC.h), [0, 0, ocZ0()]); };
  /** The spring as printed: free, straight, lying flat. */
  const ocPrint = (v: SetV) => { const o = ocGeo(v); return s.extrude(ocSpring2d([0, 0], [[0, o.free], [0, -o.free]], ocAmp(v)), OC.h); };
  /** Its pocket in the bed: wherever it is as the post goes from one end to the other, and round. */
  const ocPocket = (v: SetV) => {
    const o = ocGeo(v), Q: Pt = [o.P[0] + o.T, o.P[1]];
    const sweep2d = W.CrossSection.union([W.CrossSection.hull([ocRing2d().translate(o.P as Vec2), ocRing2d().translate(Q as Vec2)]),
      ...o.A.map((a) => W.CrossSection.hull([ocSpring2d(o.P, [a], ocAmp(v)), ocSpring2d(Q, [a], ocAmp(v))]))]).offset(c + 0.2, 'Round', 2, 16);
    // (not where its pins stand: on a network's piece the pockets are cut after the pins go on)
    // (up past the spring's top: with the shallow slider it stands higher over the bed than the bed's top and 2)
    return s.difference(T(s.extrude(sweep2d, Math.max(bedTop + 2, ocZ0() + OC.h + c) - (ocZ0() - c)), [0, 0, ocZ0() - c]), ocPins(v));
  };
  /** The pins the spring's ends go on, standing on its pocket's floor, each with a snap lip. */
  const ocPins = (v: SetV) => ocGeo(v).A.flatMap((q) => [
    T(s.cylinder(OC.h + c + 0.6, OC.pinD / 2, OC.pinD / 2, 24), [q[0], q[1], ocZ0() - c - 0.01]),
    T(s.cylinder(0.6, OC.pinD / 2 + c + 0.1, OC.pinD / 2, 24), [q[0], q[1], ocZ0() + OC.h + 0.1]),
  ]);
  /** (the over-centre spring) A blade's plate clear of the spring's pins on the bed, wherever it is from closed to open:
   * with one moving blade (a double slip's), its plate reaches over where they stand. */
  const ocClear = (v: SetV, b: number, m: Man) => {
    if (!ocOn(v) || b === v.fixed) return m;
    // (clear of the spring's end ring on each pin, not of the pin alone: a wye's sprung blade's plate was 0.4 into a ring, 1.3 mm3)
    const fb = fdbBlades(v)[b], sw = fb.ang * bSide(b), n = 6, r = OC.pinD / 2 + c + OC.ringW + c, z0 = bedTop - 1, h = c + plateT + 2;
    const holes = ocGeo(v).A.map((q) => W.Manifold.hull(Array.from({ length: n + 1 }, (_, k) => T(s.cylinder(h, r, r, 24), [...rotAbout(q, fb.pivot, (-sw * k) / n), z0] as Vec3))));
    const cut = s.union(holes);
    return cut.boundingBox().max[0] < m.boundingBox().min[0] || cut.boundingBox().min[0] > m.boundingBox().max[0] ? m : s.difference(m, [cut]);
  };
  /** The post on the slider for the spring's middle ring (its teardrop as the blades' posts), up to theirs. */
  // (no wider than the bar, as the blades' posts: the slider prints on its side, and a teardrop's tip past a narrow
  // bar's side (the sprung blades' on track alone) hung over the bed: 45 mm2 of a nail switch's slider)
  const ocPost = (v: SetV) => T(s.extrude(fdbPost2d(ocGeo(v).P, 0).intersect(sq([1000, rodW], [-500, v.throwY - rodW / 2])), postTop - g.layerTop + 0.01), [0, 0, g.layerTop - 0.01]);

  // ---------- the snap clamp (throwAction 'snap': switch/snap.ts, where its sizes and its spring are worked out) ----------
  const snapOn = (v: SetV) => fdb && !!v.snap && !v.three && !v.stand;
  /** where along the slider its post for the clamp is, as modelled (with one moving blade it can be past the blade's post: the bar reaches it) */
  const snapXs = (v: SetV) => (snapOn(v) ? [v.snap!.kx] : []);
  const snapG = (v: SetV): SnapGeo => snapGeo(v.leverTravel, c);
  /** A polygon, whichever way round its points go. */
  const poly = (q: P2[]) => { let a = 0; q.forEach((e, k) => { const f = q[(k + 1) % q.length]; a += e[0] * f[1] - f[0] * e[1]; }); return s.polygon((a < 0 ? [...q].reverse() : q) as Vec2[]); };
  const stroke = (q: P2[], w: number) => W.CrossSection.union(q.slice(1).map((e, k) => W.CrossSection.hull([circle(w / 2, 16, q[k]), circle(w / 2, 16, e)])));
  /** a shape drawn along +x from the origin, put at o along d */
  const laid = (cs: CS, o: P2, d: P2) => cs.rotate((Math.atan2(d[1], d[0]) * 180) / Math.PI).translate(o as Vec2);
  /** a notch for a knife: its point at a along x, opening toward +x (dir 1) to w each side */
  const vNotch = (a: number, w: number, dir = 1) => { const d = (w + 0.3) / Math.tan(rad(SNAP.vHalf)); return poly([[a, 0], [a + dir * d, w + 0.3], [a + dir * d, -w - 0.3]]); };
  /** The spring in plan, in its own frame: on the slider's post s0 from the middle of its travel, or (undefined) free, as printed. */
  const snapSpring2d = (q: SnapGeo, s0: number | undefined) => {
    const S = SNAP, hf = snapHalf(q, s0);
    return W.CrossSection.union([1, -1].flatMap((sg) => {
      const my = (e: P2): P2 => [e[0], sg * e[1]], head = my(hf.head), dir = my(hf.dir), back = (d: number): P2 => [head[0] - d * dir[0], head[1] - d * dir[1]];
      // (its finger, as far as its link's ring; a neck on through the ring's opening; the bar across its end, the knife's seat in it)
      const bar = poly([[S.seat - S.tipD, -S.tipHw], [S.seat, -S.tipHw], [S.seat, S.tipHw], [S.seat - S.tipD, S.tipHw]]).subtract(vNotch(0, S.seat * Math.tan(rad(S.vHalf))));
      // (the arm on past the finger, as far out as the link's ring)
      const e1 = my(hf.line[hf.line.length - 1]), e0 = my(hf.line[hf.line.length - 2]), ed = unit(sub(e1, e0)), past = q.ringOut + S.past - S.t / 2;
      return [stroke(hf.line.map(my), S.t), stroke([e1, add(e1, mul(ed, past)) as P2], S.t), stroke([e1, back(q.ringOut + c + S.fingerW / 2)], S.fingerW),
        stroke([back(q.ringOut + c + S.fingerW / 2), back(S.tipD - S.seat)], S.neckW), laid(bar, head, dir)];
    }));
  };
  /** A link in plan, from its knife on the finger (the origin) along +x to its notch on the slider's post. */
  const snapLink2d = (q: SnapGeo) => {
    const S = SNAP, R = 3 * q.ringOut, be = Math.asin((S.neckW / 2 + c) / S.ringIn) + rad(S.printRock + 1), nv = S.noseHw / Math.tan(rad(S.vHalf));
    // (the ring, open toward the finger: its neck, the link leaning either way; too narrow for the bar across the finger's end)
    const ring = circle(q.ringOut, 64).subtract(circle(S.ringIn, 64)).subtract(poly([[0, 0], [-R * Math.cos(be), R * Math.sin(be)], [-R, 0], [-R * Math.cos(be), -R * Math.sin(be)]]));
    const knife = poly([[S.ringIn + 0.2, -0.4], [S.ringIn + 0.2, 0.4], [0.4, 0.4], [0, 0], [0.4, -0.4]]);
    const nose = poly([[q.ringOut - 0.2, -S.noseHw], [q.link + nv, -S.noseHw], [q.link + nv, S.noseHw], [q.ringOut - 0.2, S.noseHw]]).subtract(vNotch(q.link, S.noseHw));
    return W.CrossSection.union([ring, knife, nose]);
  };
  /** The clamp in plan, in its own frame: on the post s0 from the middle of its travel; or (undefined) as printed, its links loose in it, turned aside. */
  const snap2d = (q: SnapGeo, s0: number | undefined) => {
    const S = SNAP, hf = snapHalf(q, s0), link = snapLink2d(q);
    return W.CrossSection.union([snapSpring2d(q, s0), ...[1, -1].map((sg) => {
      const head: P2 = [hf.head[0], sg * hf.head[1]];
      if (s0 !== undefined) return laid(link, head, [s0 - head[0], sg * S.knife - head[1]]);
      const a = Math.atan2(sg * hf.dir[1], hf.dir[0]) + rad(S.printRock), d: P2 = [Math.cos(a), Math.sin(a)];
      return laid(link, [head[0] + S.printGap * d[0], head[1] + S.printGap * d[1]], d);
    })]);
  };
  /** The middle of its post's travel, in the set's frame. */
  const snapAt = (v: SetV): Vec2 => [v.snap!.kx + v.leverTravel / 2, v.throwY];
  const snapZ0 = () => g.layerTop + c;
  /** The clamp as assembled, the slider at along its travel (0: as modelled; 1: at its other end). */
  const snapPart = (v: SetV, at = 0) => T(s.extrude(snap2d(snapG(v), (at - 0.5) * v.leverTravel).translate(snapAt(v)), SNAP.h), [0, 0, snapZ0()]);
  /** The clamp as printed: flat, free, its links loose in it. */
  const snapPrint = (v: SetV) => s.extrude(snap2d(snapG(v), undefined), SNAP.h);
  /** The slider's post for it: a diamond, a knife edge each way along the track (as the blades' posts' teardrops, it prints lying down). */
  const snapPost = (v: SetV) => { const k = SNAP.knife, x = v.snap!.kx; return T(s.extrude(poly([[x + k, v.throwY], [x, v.throwY + k], [x - k, v.throwY], [x, v.throwY - k]]).intersect(sq([1000, rodW], [-500, v.throwY - rodW / 2])), postTop - g.layerTop + 0.01), [0, 0, g.layerTop - 0.01]); };
  /** The bosses that keep it in place, in the corners between its spine and its fingers, each with a snap cap over them. */
  const snapBosses = (v: SetV) => { const q = snapG(v), [x, y] = snapAt(v); return [1, -1].flatMap((sg) => { const at: Vec3 = [x + q.boss[0], y + sg * q.boss[1], 0]; return [
    T(s.cylinder(snapZ0() + SNAP.h + 0.1 - g.layerTop + 0.01, q.bossR, q.bossR, 32), [at[0], at[1], g.layerTop - 0.01]),
    T(s.cylinder(SNAP.capH, q.bossR + SNAP.capOver, q.bossR, 32), [at[0], at[1], snapZ0() + SNAP.h + 0.1])]; }); };
  /** Its pocket in the bed: one pit round all of it, wherever its links lean, its bosses standing in it. */
  const snapPocket = (v: SetV) => {
    const q = snapG(v), T2 = v.leverTravel, pit = W.CrossSection.hull([-T2 / 2, 0, T2 / 2].map((s0) => snap2d(q, s0))).offset(c + 0.2, 'Round', 2, 16).translate(snapAt(v));
    return s.difference(T(s.extrude(pit, Math.max(bedTop + 2, snapZ0() + SNAP.h + c) - g.layerTop), [0, 0, g.layerTop]), snapBosses(v));
  };

  // ---------- the moving parts (points, throw, lever) ----------
  const tineFloorT = 0.45, postW = 1.2, postL = 3;
  const bladeSection2d = (o: number) => {
    let cs = blade2d(o);
    for (const sg of [-1, 1])
      cs = cs.subtract(s.polygon([[stemHw, bedTop - 0.01], [3.1, bedTop - 0.01], [3.1, bedTop + 0.3]]).scale([sg, 1]).translate([o, 0]));
    return cs.add(sq([2 * stemHw, bedTop - partZ0 + 0.01], [o - stemHw, partZ0]));
  };
  const blade = (v: SetV, rt: Route, o: number, other: Route, oStock: number) => {
    const side = oStock < 0 ? 1 : -1, face = oStock + side * (HEAD_HW + c);
    return s.intersection(
      sweep(bladeSection2d(o), rt, v.sToe, v.sHeel - c),
      sweep(sq([30, 30], [side > 0 ? face : face - 30, partZ0 - 1]), other, 0, v.sHeel + 5));
  };
  const tineFloor2d = (v: SetV, un?: Unit) => {
    const tip = un ? un.tineTip : v.tineTip, piv = un ? un.pivot : v.pivotPt;
    const d = sub(tip, piv), u = mul(d, 1 / norm(d)), n: Pt = [u[1], -u[0]], cs: CS[] = [];
    for (const k of [-1, 1]) for (const e of [0, 1])
      cs.push(circle(p.springThickness / 2, 12, add(sub(tip, mul(u, e * postL)), mul(n, (k * (g.tineGap + p.springThickness)) / 2))));
    return W.CrossSection.hull(cs);
  };
  /** The fixed rails that carry on from the heels (the points' parts keep clear of their feet). */
  const heelRails = (v: SetV): [Route, number][] => (v.three
    ? [[v.three.S, -G], [v.three.S, +G], [v.three.L, +G], [v.three.R, -G]]
    : [[bRt(v, 0), -G], [bRt(v, 1), +G]]);
  /** A points part as assembled for the right-hand route (points_part; with two-piece points, each blade's). */
  /** A blade (as closed) cut for other track's flanges where its rails cross it near the heel, wherever the blade turns to (turns about pin). */
  const notched = (m: Man, v: SetV, b: number, pin: Pt, turns: number[]): Man => {
    const nts = v.notches?.[b] ?? [];
    return nts.length ? s.difference(m, nts.flatMap((nt) => {
      const band = sweep(flangeBand2d(nt.o, -Math.sign(nt.o)), nt.rt, Math.max(0, nt.s - 12), nt.s + 12);
      return turns.map((a) => rot3(band, pin, -a));
    })) : m;
  };
  const unitPart = (v: SetV, u: Unit) => {
    const swings = [0, -u.swing];
    const blades = s.difference(
      s.union(u.blades.map(([b, at]) => rot3(notched(blade(v, bRt(v, b), bO(b), bOther(v, b), bO(b)), v, b, u.pivot, [at, at + u.swing, at - u.swing]), u.pivot, at))),
      swings.map((a) => rot3(cube([400, g.throwRodW + 2 * c + 0.6, g.layerTop + c - pieceBottomZ + 1], [-200, v.throwY - g.throwRodW / 2 - c - 0.3, pieceBottomZ - 1]), u.pivot, a)));
    const pin = T(s.cylinder(g.cavityTop - g.layerTop + g.pivotPinUp + 0.01, g.pivotPinD / 2, g.pivotPinD / 2, 32), [u.pivot[0], u.pivot[1], g.layerTop - 0.01]);
    const plan2 = W.CrossSection.union([...(u.heelBar ? [heelBar2d(v)] : [unitArm2d(v, u)]), circle(u.discR, 48, u.pivot), u.heelBar ? tines2d(v) : unitTines2d(u)]);
    const layer = s.difference(s.union([
      T(s.extrude(plan2, g.layerTop - partZ0), [0, 0, partZ0]),
      T(s.extrude(tineFloor2d(v, u), tineFloorT), [0, 0, partZ0]),
    ]), [0, u.swing].flatMap((a) => heelRails(v).map(([rt, o]) => rot3(
      sweep(sq([7.8, bedTop + 2 - pieceBottomZ], [o - 3.9, pieceBottomZ - 1]).offset(c, 'Miter', 1000), rt, v.sHeel, v.sHeel + 30), u.pivot, -a))));
    return s.union([blades, pin, layer]);
  };
  const pointsPart = (v: SetV) => unitPart(v, units(v)[0]);
  /** The throw (slider), as assembled for the right-hand route (throw_part). */
  const throwPart = (v: SetV) => {
    if (fdb) return fdbSlider(v);
    const z0 = g.layerZ0, z1 = g.layerTop, rodW = g.throwRodW;
    const posts = units(v).map((u) => u.postX), xs = [...posts, v.forkX], x0 = Math.min(...xs) - 1.5, x1 = Math.max(...xs) + 1.5;
    const slotW = g.leverTipD + 2 * c, m = v.forkMouthHw;
    const body = s.union([
      cube([x1 - x0, rodW, z1 - z0], [x0, v.throwY - rodW / 2, z0]),
      ...posts.map((x) => cube([postW, rodW / 2 + postL, z1 - z0 - tineFloorT - 0.15], [x - postW / 2, v.throwY, z0 + tineFloorT + 0.15])),
      cube([2 * forkHw, rodW, v.forkTop - z0], [v.forkX - forkHw, v.throwY - rodW / 2, z0]),
    ]);
    const slot2d = W.CrossSection.union([
      sq([slotW, v.leverTipZ - z0 - 0.6], [-slotW / 2, z0 + 0.6]),
      W.CrossSection.hull([circle(slotW / 2, 32, [0, v.leverTipZ]), circle(slotW / 2, 32, [0, g.leverTipLow])]),
      sq([2 * m, v.forkTop - v.leverTipZ + 0.01], [-m, v.leverTipZ]),
      s.polygon([[-m, v.forkTop - 0.4], [m, v.forkTop - 0.4], [m + 0.5, v.forkTop + 0.01], [-m - 0.5, v.forkTop + 0.01]]),
    ]);
    // (linear_extrude(2 * rod w, center = true), turned upright along y)
    const slot = T(R(T(s.extrude(slot2d, 2 * rodW), [0, 0, -rodW]), [90, 0, 0]), [v.forkX, v.throwY, 0]);
    return s.difference(body, [slot]);
  };
  /** The lever, upright, origin at the pivot (lever_shape); with its detent bump, unless not. */
  const leverShape = (detent = true) => {
    const tt = leverT();
    const cylY = (d: number, h: number, fn: number) => R(T(s.cylinder(h, d / 2, d / 2, fn), [0, 0, -h / 2]), [90, 0, 0]);
    // (the plate-style lever (2-05-004) is a flat paddle: a round knob 14 above
    // the pivot, the arm narrowing to the boss, the tail narrowing to the tip;
    // here as thick as the boss, the tip's round bar for the slider's fork)
    const paddle = () => {
      // (the tail a neck where it passes through the fork's mouth, as wide as the mouth is made for (the tines' lever's
      // driver): the tail narrowing all the way to the tip was 0.8 into the fork's lip, swung over)
      const tail = g.leverDa, nw = g.leverDrvW / 2, neck = g.leverTipD / 2 + c + 0.8 + 1.2;
      const outline = W.CrossSection.union([
        circle(4.75, 40, [0, 14]),
        s.polygon([[-2.3, 10.5], [2.3, 10.5], [2.5, 0], [-2.5, 0]]), // (into the knob: one piece)
        s.polygon([[-2.5, 0], [2.5, 0], [nw, neck - tail], [nw, -tail], [-nw, -tail], [-nw, neck - tail]]),
      ]);
      // (the outline is in x (across) and z (up): extruded through y, the pivot's axis)
      return T(R(s.extrude(outline, tt), [90, 0, 0]), [0, tt / 2, 0]);
    };
    const body = s.difference(s.union(fdb ? [
      cylY(g.leverBossD, tt, 32), paddle(), T(cylY(g.leverTipD, tt, 24), [0, 0, -g.leverDa]),
    ] : [
      cylY(g.leverBossD, tt, 32),
      cube([g.leverDrvW, tt, g.leverDa], [-g.leverDrvW / 2, -tt / 2, -g.leverDa]),
      T(cylY(g.leverTipD, tt, 24), [0, 0, -g.leverDa]),
      cube([2.5, tt, 14], [-1.25, -tt / 2, 0]),
      s.intersection(T(sphereScad(s, 3, 32), [0, 0, 14]), cube([10, 10, 10], [-5, -tt / 2, 9])),
    ]), [T(R(s.cylinder(1.2, (2.4 + 2 * c) / 2, (2.4 + 2 * c) / 2, 24), [-90, 0, 0]), [0, -tt / 2 - 0.01, 0])]);
    return s.union([
      body,
      T(R(sphereScad(s, 1.2, 24, 0.7), [-90, 0, 0]), [0, tt / 2, 0]),
      detent && T(sphereScad(s, 0.6, 12), [0, tt / 2, g.leverBumpR]),
    ]);
  };
  /** The lever as assembled, swung to the right-hand route's position (lever_part); the switch stand's handle with it. */
  const leverPart = (v: SetV) => (v.stand ? standPart(v) : T(R(leverShape(leverDetent(v)), [0, v.leverAng, 0]), [v.leverX, v.leverY, g.leverPz + cornerDz(v)]));
  /** The lever lying on its -y face, ready to print (part = "lever"); the stand's handle the same way. */
  const leverPrint = (v?: SetV) => (v?.stand ? standPrint(v) : T(R(leverShape(!v || leverDetent(v)), [90, 0, 0]), [0, 0, leverT() / 2]));

  // ---------- the switch stand (throwStand) ----------
  // A ground throw as Caboose Industries' (and the prototype's low switch
  // stands): a handle on a hub turning on the throw rod's line, its
  // eccentric (Caboose's "external cam") in a yoke on the slider's end. The
  // handle swings over the top, 180 degrees, from lying on the arm one way
  // to lying on it the other; at each end the eccentric is a few degrees
  // past dead centre, so the points pushing on the slider press the handle
  // down on the arm instead of turning it: locked, as Caboose's are "from
  // 10 degrees above horizontal to fully down". Snap domes for its axle in
  // ears either side, as the lever's.
  /** Its slabs along the hub, from throwY: the handle's -y face, between handle and eccentric, the eccentric's +y face. */
  const standY = (v: SetV): [number, number, number] => {
    void v;
    // (the eccentric out to the channel's side less the clearance: the +y ear stands beside the channel)
    return [-rodW / 2 - c - STAND.handleT, -rodW / 2 - c, leverT() / 2];
  };
  /** Where the eccentric is at rest (the right-hand route's), turned from straight out (+x): past dead centre, low. */
  const standRest = 180 + STAND.overDeg;
  const standRootR = (v: SetV) => Math.max(STAND.rootR, v.standE + STAND.eccD / 2 + 0.4);
  /** The stand's handle, hub and eccentric, origin at the hub, the handle and the eccentric's offset along +x (x and z its plane, y the hub). */
  const standShape = (v: SetV) => {
    const [y0, y1, y2] = standY(v), L = STAND.handleLen, hw = STAND.handleW / 2;
    const slab = (cs: CS, a: number, b: number) => T(R(s.extrude(cs, b - a), [90, 0, 0]), [0, b, 0]);
    // the handle and the hub's disc (round the eccentric: printed on the handle's face, nothing overhangs)
    const handle2d = W.CrossSection.union([
      circle(standRootR(v), 48),
      W.CrossSection.hull([circle(hw, 24, [standRootR(v) - hw, 0]), circle(hw, 24, [L, 0])]),
      circle(hw + 0.6, 24, [L - 0.6, 0]), // (a grip at its end)
    ]);
    const body = s.union([slab(handle2d, y0, y1), slab(circle(STAND.eccD / 2, 48, [v.standE, 0]), y1 - 0.01, y2)]);
    return s.union([
      // (the blind hole for the -y ear's dome, as the lever's)
      s.difference(body, [T(R(s.cylinder(1.2, (2.4 + 2 * c) / 2, (2.4 + 2 * c) / 2, 24), [-90, 0, 0]), [0, y0 - 0.01, 0])]),
      T(R(sphereScad(s, 1.2, 24, 0.7), [-90, 0, 0]), [0, y2, 0]),
    ]);
  };
  /** The stand as assembled (the right-hand route's: the eccentric and the handle at standRest). */
  const standPart = (v: SetV) => T(R(standShape(v), [0, -standRest, 0]), [v.leverX, v.throwY, v.standZ]);
  /** The stand as printed: on its handle's face (-y down), the hub's disc under the eccentric, the dome on top. */
  const standPrint = (v: SetV) => T(R(standShape(v), [90, 0, 0]), [0, 0, -standY(v)[0]]);
  /** The room the handle's hub disc needs in the arm (it reaches below the arm's top), and the handle swinging over. */
  const standPocket = (v: SetV) => {
    const [y0, y1] = standY(v);
    return T(R(s.extrude(circle(standRootR(v) + c, 48, [v.leverX, v.standZ]), y1 - y0 + 2 * c), [90, 0, 0]), [0, v.throwY + y1 + c, 0]);
  };
  /** The throw as printed: the plate-style slider on its side (its -y face down), posts and prongs along the layers. */
  const throwPrint = (v: SetV, m = throwPart(v)) => {
    if (!fdb) return m;
    const r = R(m, [90, 0, 0]), bb = r.boundingBox();
    return T(r, [-(bb.min[0] + bb.max[0]) / 2, -(bb.min[1] + bb.max[1]) / 2, -bb.min[2]]);
  };

  // ---------- ballast (switch.scad's switch_ballast, with generate_ballast) ----------
  const studD = TRACK_DEFAULTS.studD, pitch = p.studsFullPitch, gap = studGap(studD, pitch);
  const routeBallast = (rt: Route) => sweep(W.CrossSection.union([
    sq([g.ballastTopW, g.ballastThickness], [-g.ballastTopW / 2, g.ballastOffsetZ]),
    sq([g.ballastMidW, g.ballastThickness / 2], [-g.ballastMidW / 2, g.ballastOffsetZ]),
  ]), rt);
  const routeBuddy = (rt: Route) => sweep(sq([g.ballastBottomW, g.buddyT], [-g.ballastBottomW / 2, g.ballastOffsetZ - g.buddyT]), rt);
  /** route_row_pts: stud spots along route i at offset o, about 8 mm apart, none under another route's higher layer (half-width hwUp). */
  const routeRowPts = (i: number, o: number, hwUp: number): Pt[] => {
    const rt = routes[i], st = segStarts(rt), out: Pt[] = [];
    rt.segments.forEach((sg, si) => {
      const l = sg.kind === 'straight' ? sg.length : (Math.abs(sg.angle) * Math.PI * sg.radius) / 180;
      const rowL = sg.kind === 'straight' ? l : (l * (sg.radius + Math.sign(sg.angle) * o)) / sg.radius;
      const first = si === 0 ? 4 : 0, last = si === rt.segments.length - 1 ? l - 4 : l;
      // (a full pitch apart: the gaps from the row's own stretch, first to last, never under a pitch)
      const n = pitch ? rowGaps((rowL * (last - first)) / l, true) : Math.max(1, roundScad(rowL / STUD));
      for (let k = 0; k <= n; k++) {
        const q = railPoint(rt, st[si] + first + (k * (last - first)) / n, o);
        if ((si === 0 || k > 0) && plan.latOthers(i, q) > hwUp + studD / 2 + 0.5) out.push(q);
      }
    });
    return out;
  };
  /** (throwBt) In the way of the stand's slider: it goes in from beside the ballast, over its step (r: the stud's reach). */
  const inBtWay = (q: Pt, r: number) => sets.some((v) => v.bt && Math.abs(q[1] - v.throwY) < BT_TAB.eyeD / 2 + c + r
    && btEyes(v, G).some((e) => Math.sign(e[0]) * (q[0] - e[0]) > -r && Math.abs(q[0] - e[0]) < 40));
  /** (the ballast printed apart) its seat's outline, from above: no stud of the step it's cut down to (the bed's bottom) in it, or in part. */
  let seatCS: CS | undefined;
  const inSeat = (q: Pt, z: number) => !!seatCS && z + p.studH > 0.01 && seatCS.intersect(W.CrossSection.circle(studD / 2 + 0.05, 24).translate(q)).area() > 0.01;
  const stepStuds = (o: number, z: number, hwUp: number) => {
    const last = nRoutes - 1;
    const pts = dedupe([...routeRowPts(0, +o, hwUp), ...routeRowPts(last, -o, hwUp),
      ...routes.flatMap((_, i) => (i === 0 ? [-1] : i === last ? [+1] : [-1, +1]).flatMap((sd) => routeRowPts(i, sd * o, hwUp)))], [], gap);
    return s.union(pts.filter((q) => !inBtWay(q, studD / 2) && !inSeat(q, z)).map((q) => T(t.stud(), [q[0], q[1], z - 0.01])));
  };
  const nearLever = (q: Pt, r: number) => {
    const earHw = leverT() / 2 + c + g.leverEarT, wf = leverT() / 2 + c;
    if (inBtWay(q, r)) return true;
    return plan.setData.some((d) => (p.throwModule && Math.abs(q[0] - d.leverX) < 1.5 * STUD + r && Math.abs(q[1] - d.leverY) < 1.5 * STUD + r) // (under the bracket)
      || (Math.abs(q[0] - d.leverX) < 4 + r && Math.abs(q[1] - d.leverY) < earHw + r)
      || (Math.abs(q[0] - d.leverX) < d.leverTravel / 2 + forkHw + 1.5 + r && Math.abs(q[1] - d.leverY) < wf + r));
  };
  // (throw_ballast) the steps round each set's lever arm (switch.scad's throw_steps): the mid step from the buddy's top
  // (or the bottom) up to the mid step's top, the buddy's step under it, studs on each where they're clear
  const throwSteps = (k: number): Man[] => {
    const d = plan.setData[k], st = d.steps;
    if (!st) return [];
    const armRect: [number, number, number, number] = [d.armX0, d.armX1, d.leverY - g.armW / 2, d.leverY + g.armW / 2];
    const inRect = (q: Pt, rc: number[], m: number) => q[0] > rc[0] + m && q[0] < rc[1] - m && q[1] > rc[2] + m && q[1] < rc[3] - m;
    const studPts = (j: number): Pt[] => {
      const rc = st.rect(j), r = studD / 2 + 0.3, inner = j === 0 ? armRect : st.rect(0), hw = j === 0 ? g.ballastMidW / 2 : g.ballastBottomW / 2, out: Pt[] = [];
      for (let x = Math.floor(rc[0] / 8) * 8 + 4; x <= rc[1] + 1e-9; x += STUD) for (let y = 4; y <= rc[3] + 1e-9; y += STUD) {
        const q: Pt = [x, y];
        if (inRect(q, rc, r) && !inRect(q, [inner[0] - r, inner[1] + r, inner[2] - r, inner[3] + r], 0)
          && !(Math.min(...routes.map((rt) => Math.abs(routeLat(rt, q)))) < hw + r) && !nearLever(q, r)) out.push(q);
      }
      return out;
    };
    const midTop = g.ballastOffsetZ + g.ballastThickness / 2, out: Man[] = [];
    const r0 = st.rect(0), z0 = st.buddy ? g.ballastOffsetZ : pieceBottomZ;
    out.push(cube([r0[1] - r0[0], r0[3] - r0[2], midTop - z0], [r0[0], r0[2], z0]));
    for (const q of studPts(0)) out.push(T(t.stud(), [q[0], q[1], midTop - 0.01]));
    if (st.buddy) {
      const r1 = st.rect(1);
      out.push(cube([r1[1] - r1[0], r1[3] - r1[2], g.ballastOffsetZ - pieceBottomZ], [r1[0], r1[2], pieceBottomZ]));
      for (const q of studPts(1)) out.push(T(t.stud(), [q[0], q[1], g.ballastOffsetZ - 0.01]));
    }
    return out;
  };
  // top-layer studs: on every free spot of the top layer (switch.scad's top_stud_pts)
  const topStudPts = (): Pt[] => {
    const r0 = studD / 2 + 0.3, set0 = sets[0];
    const curved = routes.map((rt) => rt.segments.some((sg) => sg.kind === 'arc'));
    const tiePoses = routes.flatMap((rt, i) => plan.routeTieList[i].map((st) => routePose(rt, st)));
    const longSpans = plan.longTieYs.map((y) => { const sp = plan.longTieSpan(y); return sp && [y, sp[0], sp[1]] as const; }).filter((x): x is readonly [number, number, number] => !!x);
    const routeZoneS = (i: number) => (plan.routeTieList[i].length ? Math.min(...plan.routeTieList[i]) - sleeperW / 2 - 2 * STUD : 1e9);
    const zonePoses = routes.map((rt, i) => (routeZoneS(i) < 1e8 ? routePose(rt, routeZoneS(i)) : undefined));
    const inOuterStrip = (q: Pt) => routes.some((rt, i) => {
      const out = (i === 0 ? 1 : -1) * routeLat(rt, q);
      return curved[i] && (i === 0 || i === nRoutes - 1) && out > G + 3.9 && plan.latOthers(i, q) > g.ballastTopW / 2;
    });
    const inRouteZone = (q: Pt, m = 0, only = -1) => {
      for (let i = 0; i < nRoutes; i++) {
        const zp = zonePoses[i];
        if ((only < 0 || only === i) && zp && worldToPose(zp, q)[1] >= -m && Math.abs(routeLat(routes[i], q)) <= g.ballastTopW / 2 + m) return i;
      }
      return -1;
    };
    const spotFree = (q: Pt) => {
      const r = r0;
      if (q[1] <= 8 + r || nearLever(q, r)) return false;
      const lats = routes.map((rt) => routeLat(rt, q)), latR = lats[0], latL = lats[nRoutes - 1];
      const outside = latL < -G - 3.9 - r || latR > G + 3.9 + r;
      if (q[1] <= set0.pointsEndY + r && !outside) return false;
      if (plan.setData.slice(1).some((d) => q[1] >= d.toeY - 2 - r && q[1] <= d.pointsEndY + r && !outside)) return false;
      if (Math.min(...lats.map(Math.abs)) > g.ballastTopW / 2 - r) return false;
      if (Math.min(...lats.flatMap((l) => [-G, G].map((o) => Math.abs(l - o)))) < 3.9 + r) return false;
      if (plan.nearCheckRail(q, lats, r)) return false;
      if (longSpans.some((tt) => Math.abs(q[1] - tt[0]) < sleeperW / 2 + r && q[0] > tt[1] - r && q[0] < tt[2] + r) && !plan.inEndKeepout(q)) return false;
      if (tiePoses.some((tp) => { const l = worldToPose(tp, q); return Math.abs(l[1]) < sleeperW / 2 + r && Math.abs(l[0]) < sleeperLen / 2 + r; })) return false;
      return !plan.endPoses.some((e) => { const l = worldToPose(e, q); return l[1] > -8 - r && Math.abs(l[0]) < sleeperLen / 2 + r; });
    };
    const offsAll = [-1, 1].map((k) => k * (sleeperLen / 2 - 4)).concat(tc.betweenRailsRaw);
    const zonePts: Pt[] = [];
    routes.forEach((rt, i) => {
      const sz = routeZoneS(i);
      if (sz >= 1e8) return;
      for (let sk = routeLength(rt) - 8 - STUD / 2; sk >= sz - studD - 0.5 - STUD - 1e-9; sk -= STUD)
        for (const o of offsAll) { const q = railPoint(rt, sk, o); if (spotFree(q) && inRouteZone(q, studD + 0.5, 1 - i) < 0) zonePts.push(q); }
    });
    const xr = plan.baseXRange(plan.baseY0, plan.baseY1), rows: number[] = [];
    for (let y = 12; y <= plan.baseY1 + 1e-9; y += STUD) rows.push(y);
    const sqPts: Pt[] = [];
    for (const y of rows) for (let x = Math.floor(xr[0] / 8) * 8 + 4; x <= xr[1] + 1e-9; x += STUD) {
      const q: Pt = [x, y]; if (inRouteZone(q, studD + 0.5) < 0 && !inOuterStrip(q) && spotFree(q)) sqPts.push(q);
    }
    const fill: Pt[] = [];
    for (const rt of routes) for (const o of offsAll) for (const y of rows) {
      const q: Pt = [plan.railCross(rt, o, y)[0], y]; if (inRouteZone(q, studD + 0.5) < 0 && spotFree(q)) fill.push(q);
    }
    const main = dedupe([...sqPts, ...fill], dedupe(zonePts, [], gap), gap);
    const armPts: Pt[] = [];
    for (const d of plan.setData) for (let x = Math.floor(d.armX0 / 8) * 8 + 4; x <= d.armX1 + 1e-9; x += STUD) for (let y = 12; y <= d.leverY + g.armW / 2 + 1e-9; y += STUD) {
      const r = r0, q: Pt = [x, y];
      if (x - r > d.armX0 && x + r < d.armX1 && Math.abs(y - d.leverY) + r < g.armW / 2 && !nearLever(q, r)
        && Math.abs(routeLat(d.throwStockRt, q) - d.throwDir * G) >= 3.9 + r) armPts.push(q);
    }
    // (the cross-bar housing's far block, clear of that side's stock rail)
    for (const d of plan.setData) if (d.farRect) for (let x = Math.floor(d.farRect[0] / 8) * 8 + 4; x <= d.farRect[1] + 1e-9; x += STUD) for (let y = 12; y <= d.farRect[3] + 1e-9; y += STUD) {
      const r = r0, q: Pt = [x, y], f = d.farRect;
      if (x - r > f[0] && x + r < f[1] && y - r > f[2] && y + r < f[3] && !nearLever(q, r)
        && Math.abs(routeLat(d.farStockRt, q) + d.throwDir * G) >= 3.9 + r) armPts.push(q);
    }
    return dedupe(armPts, main, gap);
  };
  const switchBallast = () => {
    const ballast = s.difference(s.union(routes.map(routeBallast)), [
      cube([sleeperLen + STUD, 12, PLATE_H + 1], [-(sleeperLen + STUD) / 2, -4, 0]),
      ...plan.endPoses.map((e) => atPose(cube([sleeperLen + STUD, 12, PLATE_H + 1], [-(sleeperLen + STUD) / 2, -8, 0]), e)),
    ]);
    return s.union([
      ballast,
      s.union(topStudPts().map((q) => T(t.stud(), [q[0], q[1], PLATE_H - 0.01]))),
      stepStuds(g.ballastMidW / 2 - 4, 0, g.ballastTopW / 2),
      ...(g.buddy ? [...routes.map(routeBuddy), stepStuds(g.ballastBottomW / 2 - 4, g.ballastOffsetZ, g.ballastMidW / 2)] : []),
    ]);
  };
  // anti-stud bottom (bottom_style antistud): the bottom layer's outline hollowed inside a rim, LEGO tubes on the grid
  const antistudParts = () => {
    const outline = W.CrossSection.union([
      ...routes.map((rt) => (g.buddy ? routeBuddy(rt) : sweep(sq([g.ballastMidW, 0.1], [-g.ballastMidW / 2, g.ballastOffsetZ]), rt)).project()),
      ...sets.map((v) => throwArm(v).project()),
      ...sets.flatMap((_, k) => throwSteps(k).map((m) => m.project())),
    ]);
    let cav = outline.offset(-1.39, 'Miter', 1000);
    for (const yc of plan.baseCuts) cav = cav.subtract(sq([2000, 2 * 1.39 + 8], [-1000, yc - 1.39 - 4]));
    const xr = plan.baseXRange(plan.baseY0, plan.baseY1);
    // grip along the edges and every 4 studs, thin posts elsewhere (underside.ts), not a tube at every corner
    // (on the design's grid: the indices over the base's box in it)
    const box = [[xr[0] - 16, -16], [xr[1] + 16, -16], [xr[0] - 16, plan.baseY1 + 16], [xr[1] + 16, plan.baseY1 + 16]].map((q) => worldToPose(GR, q as Pt).map((v) => v / 8));
    // (against switch.scad's: a tube at every corner, as it has)
    const hg = hollowGrid(s, t, cav, (lx, ly) => poseToWorld(GR, [lx, ly]), Math.floor(Math.min(...box.map((q) => q[0]))) - 1, Math.ceil(Math.max(...box.map((q) => q[0]))),
      Math.floor(Math.min(...box.map((q) => q[1]))) - 1, Math.ceil(Math.max(...box.map((q) => q[1]))), scadParity() ? 'all' : p.studGrip, { foot: outline });
    grips.push(...hg.grips);
    return { under: T(s.extrude(hg.cut, g.bottomCavity + 0.01), [0, 0, pieceBottomZ - 0.01]), tubes: hg.tubes ? T(s.extrude(hg.tubes, g.bottomCavity), [0, 0, pieceBottomZ]) : s.union([]) };
  };

  /** Where the base's anti-stud tubes grip (filled in by base()). */
  const grips: [number, number][] = [];
  // ---------- the base ----------
  const base = (parts?: Record<string, Man>) => {
    const named: Record<string, Man> = {
      stockRails: stockRails(), crossingRails: crossingRails(), checkRails: checkRails(),
      // (each set's bed less every set's pockets: on a three-way the sets can
      // overlap, and switch.scad cuts each bed by its own pockets only)
      // (and off the start connector's joint, where a set's bed reaches into it (its toe moved toward the start by hand):
      // the room for the next piece's rail-end tongues, peg and clip, track.ts endpointRoom)
      pointsBeds: s.union([s.difference(s.union(sets.map(pointsBed)), [...sets.map(pointsPockets), !scadParity() && sets.some((v) => v.toeY - 2 < 7.9) && T(t.endpointRoom(), [0, 4, 0])]), ...(fdb ? sets.map(fdbPins) : [])]),
      // (an over-centre spring's pocket through the start's connector too, where the spring reaches it (prototype
      // blades', whose posts are by their toes): one of the connector's posts stood in the spring's end ring, 0.2 mm3)
      turnoutTies: turnoutTies(), routeTies: routeTies(), leadTies: leadTies(), connectors: fdb && sets.some(ocOn) ? s.difference(connectors(), sets.filter(ocOn).map(ocPocket)) : connectors(),
  };
  if (parts) Object.assign(parts, named, { throwArms: s.union(sets.map(throwArm)), throwChannels: s.union(sets.map(throwChannel)) });
  if (g.ballast) {
    // (the ballast alone, printed apart from the track: everything over the track's outline (its connectors with the peg
    // and clip, its throw arms) from the bed up taken out, the seat a little bigger all round; no supports)
    const alone = p.ballastOnly !== undefined;
    // (sprung blades: the track on its own has its arm a stud wider and up to half a stud along, its slider between the
    // baseplate's stud rows (sprungLow): room for that arm too, a stud either way)
    const armRoom = alone && fdbSprung(p) ? sets.flatMap((v) => [-STUD, STUD].map((dy) => T(throwArm(v), [0, dy, 0]))) : [];
    const seat = alone ? trackSeat(s, s.union([...Object.values(named), connectors(true), ...sets.map(throwArm), ...armRoom]), p.ballastOnly ?? 0) : undefined;
    seatCS = seat?.project();
    // on ballast: the ballast (less the points' pockets) under the track, the anti-stud bottom or a flat one
    const bal = s.difference(s.union([switchBallast(), ...sets.flatMap((_, k) => throwSteps(k))]), sets.map(pointsPockets));
    const ast = g.antistud ? antistudParts() : undefined;
    const bodyB = s.difference(s.union([bal, ...Object.values(named), ...sets.map(throwArm)]), [...sets.map(throwChannel), ...(ast ? [ast.under] : []), seat]);
    const supportZ = pieceBottomZ - 0.02;
    return s.union([
      bodyB,
      ast && s.difference(ast.tubes, [...sets.map(pointsPockets), ...sets.map(throwChannel)]),
      ...(p.endSupports === false || alone ? [] : [t.startRailSupports(supportZ), t.supportFooting(supportZ, 0, -1),
        ...plan.endPoses.map((e) => atPose(s.union([t.endRailSupports(supportZ), t.supportFooting(supportZ, 0, +1)]), e))]),
      pegSupports(),
    ]);
  }
  const track = s.union(Object.values(named));
  // (the floor over the hollow: what the base has just above it, less the pockets and the channel where they come
  // down into it (the slider's groove, the lever's opening): the hollow keeps a wall round them)
  const cuts0 = [...sets.map(throwChannel), ...extraCuts];
  const solid0 = s.difference(s.union([named.turnoutTies, named.routeTies, named.leadTies, named.pointsBeds, named.connectors, ...sets.map(throwArm)]), cuts0);
  const low = W.CrossSection.union([...sets.flatMap((v) => [pointsPockets(v), throwChannel(v)]), ...extraCuts].map((m) => m.slice(p.studH + 0.15)));
  // (foot: all the base has down by the studs, the rails' feet between the ties too: a stud that isn't in the hollow and
  // stands in any of it has that much cut away, hollowGrid)
  const us = underside(solid0.slice(p.studH + 0.26).subtract(low), s.difference(s.union([track, ...sets.map(throwArm)]), cuts0).slice((p.studH + 0.21) / 2));
  grips.push(...us.grips);
  const body0 = s.difference(s.union([track, ...sets.map(throwArm)]), [...cuts0, us.cut, connUnder()]);
  // (nothing loose in it: a bit under LOOSE_BIT that isn't one with the rest left out. A long tie, square to the base,
  // reaching past the branch's end, was cut in two by the end connector's room and its tip lay loose: 262 + 24 mm3 on
  // the R104 90 degree curved switch, 3.6 on the R40. Looked at from its mesh first, no solid made: kernel.ts bodyCount)
  const body = !scadParity() && bodyCount(body0) > 1 ? (() => { const bs = body0.decompose(), big = Math.max(...bs.map((m) => m.volume())); return s.union(bs.filter((m) => m.volume() >= Math.min(LOOSE_BIT, big))); })() : body0;
  const supportZ = pieceBottomZ - 0.02;
  // (and what the slider's bar rests on, with sprung blades on track alone)
  const rests = sets.map(fdbRests).filter((m): m is Man => !!m);
  if (parts) { parts.body = body; if (rests.length) parts.rests = s.union(rests); }
  return s.union([
    body,
    ...rests,
    ...(p.endSupports === false ? [] : [t.startRailSupports(supportZ), t.supportFooting(supportZ, 0, -1),
      ...plan.endPoses.map((e) => atPose(s.union([t.endRailSupports(supportZ), t.supportFooting(supportZ, 0, +1)]), e))]),
  ]);
  };
  // ---------- splitting the base for the print bed (switch_base_split) ----------
  // Cut straight across through the joint ties (plan.baseCuts); each rail
  // crossing a cut gets interlocking rail-end tongues (the track
  // connectors'), turned to the rail's heading, and the tie halves snap pegs
  // and C-clips, as LEGO track pieces join.
  // (the routes that reach the cut: past a branch's end there's only the straight. Cut there too, the branch's rails' line
  // on past its end had tongues, a peg and a clip of its own, loose in the air)
  const reach = (yc: number) => (scadParity() ? routes : routes.filter((rt) => railPoint(rt, routeLength(rt), 0)[1] > yc));
  const cutRails = (yc: number) => reach(yc).flatMap((rt) => [-G, G].map((o) => { const cr = plan.railCross(rt, o, yc); return [cr[0], cr[1], Math.sign(o)] as const; }));
  // (the rails that get tongues: every one, or (tongueRails 'square', as plate-style large switches are split) only those
  // crossing the cut within 12° of square; the others cut flat)
  const tongueRails = (yc: number) => cutRails(yc).filter((r) => (p as { tongueRails?: string }).tongueRails !== 'square' || Math.abs(r[1]) <= 12);
  // (and only on bed: past where two branches part there's none between them on ballast, and a peg and its clip stood there
  // in the air, loose in their parts' files: the wye's. bedAt: the base a little over the hollow underneath, by basePieces)
  let bedAt: ReturnType<Man['slice']> | undefined;
  const onBed = (x: number, yc: number) => !bedAt || [2.5, -2.5].every((v) => sq([5, 5], [x - 2.5, yc + v - 2.5]).intersect(bedAt!).area() > 23.75);
  const couplerXs = (yc: number) => {
    const rs = cutRails(yc), live = reach(yc), rL = live[live.length - 1], rR = live[0];
    if (!live.length) return [];
    let xl = railPoint(rL, routeSOf(rL, [0, yc], 0, -1, 26), -G)[0] - 12 + 5, xr = railPoint(rR, routeSOf(rR, [0, yc], 0, -1, 26), +G)[0] + 12 - 5;
    // (past a shorter track's end: the rest as they cross the cut. The nearest place on a branch turned well away from the
    // straight is not where it crosses: the pegs stood beside its tie)
    if (live.length < nRoutes) { xl = plan.railCross(rL, -G, yc)[0] - 12 + 5; xr = plan.railCross(rR, +G, yc)[0] + 12 - 5; }
    const ok: number[] = [];
    for (let x = xl; x <= xr + 1e-9; x += 0.5) if (Math.min(...rs.map((r) => Math.abs(x - r[0]))) >= 9) ok.push(x);
    // (tested from the middle out, as they're taken: only those that would be)
    const mid = (xl + xr) / 2, got: number[] = [];
    for (const x of [...ok].sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid)))
      if (got.length < 3 && got.every((g2) => Math.abs(g2 - x) >= 16) && onBed(x, yc)) got.push(x);
    return got;
  };
  const cz0 = pieceBottomZ, ch = PLATE_H - cz0;
  const atCut = (m: Man, x: number, yc: number, side: number, heading = 0) => T(R(m, [0, 0, heading + (side < 0 ? 180 : 0)]), [x, yc, 0]);
  // (the peg grips its clip over the top plate only, as cutter.ts's: on a ballast buddy it was tight over 4.8 mm of its
  // height, not 1.6, three times as stiff to push in; under the plate the peg's its narrow end's size, the clip its wide)
  const deep = cz0 < 0 && !scadParity(), gz0 = deep ? 0 : cz0, gh = PLATE_H - gz0;
  const couplerSocket = () => { const top = T(s.cylinder(gh + 1, 2.1, 1.9, 32), [0, 0, gz0 - 0.5]); return deep ? s.union([top, T(s.cylinder(ch - gh + 0.5, 2.1, 2.1, 32), [0, 0, cz0 - 0.5])]) : top; };
  const couplerNotch = () => T(t.attachPoly(ch + 1), [-4, -0.11, cz0 - 0.5]);
  const couplerPeg = () => s.difference(s.union([T(s.cylinder(ch, 1, 1, 32), [0, 1.8, cz0]), T(s.cylinder(gh, 1.9, 2.1, 32), [0, 0, gz0]), deep && T(s.cylinder(ch - gh + 0.01, 1.9, 1.9, 32), [0, 0, cz0])]), [T(s.cylinder(ch + 1, 0.8, 0.8, 32), [0, 0, cz0 - 0.5])]);
  const couplerTab = () => s.difference(T(M(s.extrude(s.polygon([[-0.3, 0], [1.7, 1.9], [6.3, 1.9], [8.3, 0]]), ch), [0, 1, 0]), [-4, 0.3, cz0]), [couplerSocket()]);
  /** lean: the other way round, for a rail at a slant the way that binds (track.ts tongueLeans) */
  const cutTongue = (type: number, z0: number, lean = false) => { const m = s.union([
    t.cutTongueEnd(type),
    ...(p.endSupports === false ? [] : [support(s, type < 0 ? T(t.railSupport(3, 3.23 - z0), [-3.3, -3, z0]) : T(t.railSupport(4, 2.08 - z0), [-2.2, -3, z0]))]),
  ]); return lean ? M(m, [1, 0, 0]) : m; };
  const cutRemovals = (yc: number) => s.union([
    // (down to the bottom: on ballast the tongue's breakaway support stands on the bed, clear of the other part's ballast)
    ...tongueRails(yc).map((r) => atCut(cube([8, 8, 30 - Math.min(0, pieceBottomZ)], [-4, -4, Math.min(-1, pieceBottomZ - 1)]), r[0], yc, 1, r[1])),
    ...couplerXs(yc).flatMap((x) => [atCut(couplerNotch(), x, yc, 1), atCut(couplerSocket(), x, yc, 1)]),
  ]);
  const cutJoint = (yc: number, side: number) => s.union([
    ...tongueRails(yc).map((r) => atCut(cutTongue(side > 0 ? r[2] : -r[2], pieceBottomZ - 0.02, tongueLeans(r[1])), r[0], yc, side, r[1])),
    ...couplerXs(yc).map((x) => (side > 0 ? atCut(couplerPeg(), x, yc, 1) : atCut(couplerTab(), x, yc, -1))),
  ]);
  /** The base in pieces that fit the print bed (one piece if it fits whole). */
  const basePieces = (): Man[] => {
    const cuts = plan.baseCuts, whole = base();
    if (!cuts.length) return [whole];
    // (the ballast alone, printed apart: cut straight. It has no rails to end in tongues, and pegs would stand in its seat)
    const plain = p.ballastOnly !== undefined;
    if (!plain && !scadParity()) bedAt = whole.slice(p.studH + 0.8);
    const cutBase = plain ? whole : s.difference(whole, cuts.map(cutRemovals));
    const b = [-1e4, ...cuts, 1e4];
    return b.slice(0, -1).map((y0, k) => s.union([
      s.intersection(cutBase, cube([2e4, b[k + 1] - y0, 200], [-1e4, y0, -100])),
      !plain && k > 0 && cutJoint(cuts[k - 1], +1),
      !plain && k < cuts.length && cutJoint(cuts[k], -1),
    ]));
  };

  /**
   * One points set's machinery on its own, for points built into a bigger
   * piece (switch/network.ts): the raised bed, its pockets, the planed stock
   * feet, the throw arm and its channel, and the cuts that take out the
   * routes' rails the blades replace ([route, cut] in this frame).
   */
  /** What a blade takes out of other track's rails: along it, as wide as it swings; where a rail crosses it near the heel (notches), only the blade's own width, so that rail's gap is short, as at a frog. */
  const bladeCut = (v: SetV, b: number, from = 0): Man => {
    const rt = bRt(v, b), end = (b === v.fixed ? v.sMate! : heelOf(v, b)) + c, nts = v.notches?.[b] ?? [];
    if (!nts.length) return sweep(sq([9, 30], [bO(b) - 4.5, -5]), rt, from, end);
    const sN = Math.min(...nts.map((nt) => sOf(rt, nt.at))) - 6, w = HEAD_HW + c + 0.3;
    return s.union([sweep(sq([9, 30], [bO(b) - 4.5, -5]), rt, from, sN), sweep(sq([2 * w, 30], [bO(b) - w, -5]), rt, sN, end)]);
  };
  /**
   * A blade's cut as its route's rails take it (toe 'at': the route starts at the toe; 'through': it runs on through).
   * The cut's first face was the toe's own plane, and so was the end face of the rails of a route that starts there,
   * the two worked out apart and a hair off each other (a thousandth of a mm): a route's rails cut from their very end
   * kept a film of rail of no thickness, and a rail cut off at the toe met the other route's rail starting there face
   * to face, a film between them (the double slip monster crossover with the reference's levers: edges of four
   * triangles in its parts' files). So 'at' starts TOE_BACK before the toe (the cut's first bit again, set back), and
   * 'through' TOE_BACK after it, where the other route's stock rail, the same rail there, has started.
   */
  const toeCut = (rt: Route, o: number, cut: (from: number) => Man) => (toe: 'at' | 'through'): Man => {
    if (toe === 'through') return cut(TOE_BACK);
    const p0 = routePose(rt, 0), p1 = routePose(rt, 4 * TOE_BACK), l = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    return s.union([cut(0), T(sweep(sq([9, 30], [o - 4.5, -5]), rt, 0, 4 * TOE_BACK), [(-(p1[0] - p0[0]) / l) * TOE_BACK, (-(p1[1] - p0[1]) / l) * TOE_BACK, 0])]);
  };
  const mech = (k = 0) => {
    const v: SetV = sets[k];
    return {
      // (the plate-style blades' pins on it too: a network's piece left them out)
      bed: fdb ? s.union([pointsBed(v), fdbPins(v)]) : pointsBed(v), pockets: pointsPockets(v), stockCut: stockFootCut(v), arm: throwArm(v), channel: throwChannel(v),
      // (sprung blades on track alone: what the slider rests on, added after the underside's cut)
      rests: fdbRests(v),
      // (throw_ballast: the ballast's steps round the arm, and their outermost outline, for the underside)
      steps: throwSteps(k), stepRect: plan.setData[k].steps?.rect(plan.setData[k].steps!.buddy ? 1 : 0),
      // (the lever in a housing at a corner: the arm there, and the run out to it)
      armRects: v.corner && !v.nail ? cornerRects(v) : [],
      // (each as its route's rails take it: toeCut)
      bladeRails: [
        ...[0, 1].map((b) => [bRt(v, b), toeCut(bRt(v, b), bO(b), (from) => bladeCut(v, b, from))] as [Route, (toe: 'at' | 'through') => Man]),
        // (a three-way's branches' inner rails too: they start at the heels, the blades in their place before)
        ...(v.three ? [[v.three.L, +G], [v.three.R, -G]].map(([rt, o]) => [rt, toeCut(rt as Route, o as number, (from) => sweep(sq([9, 30], [(o as number) - 4.5, -5]), rt as Route, from, v.sHeel + c))] as [Route, (toe: 'at' | 'through') => Man]) : []),
      ],
    };
  };
  return {
    base, basePieces, mech,
    pointsPart: (k = 0) => pointsPart(sets[k]),
    /** The points' parts: one, or one per blade (pointsPieces 2). */
    pointsParts: (k = 0) => (fdb ? blades(sets[k]).map((b) => ocClear(sets[k], b, nailed(sets[k], b, fdbBladePart(sets[k], b)))) : units(sets[k]).map((u) => unitPart(sets[k], u))),
    /** Each points part's pivot and swing (to turn it to the left-hand route). */
    pointsUnits: (k = 0) => units(sets[k]).map((u) => ({ pivot: u.pivot, swing: u.swing })),
    throwPart: (k = 0) => throwPart(sets[k]),
    throwPrint: (k = 0) => throwPrint(sets[k]),
    /** (the slider in two parts: its arm under other track) the piece with the posts, as assembled and as printed (on its side, as the bar); else undefined. */
    throwPostsPart: (k = 0) => (split(sets[k]) ? fdbPostPiece(sets[k]) : undefined),
    throwPostsPrint: (k = 0) => (split(sets[k]) ? throwPrint(sets[k], fdbPostPiece(sets[k])) : undefined),
    /** (the lever's housing at a corner, leverAt) the tie-rod from the slider's end to the lever, as assembled and as printed (flat); else undefined. */
    throwRodPart: (k = 0) => (sets[k].corner && !sets[k].nail ? rodPart(sets[k]) : undefined),
    throwRodPrint: (k = 0) => (sets[k].corner && !sets[k].nail ? rodPrint(sets[k]) : undefined),
    leverPart: (k = 0) => leverPart(sets[k]),
    /** (a nail switch) no lever, nor bracket: the blades pushed over by hand */
    isNail: (k = 0) => !!sets[k].nail,
    /** (throwAction 'overcentre') Peco's spring, as assembled and as printed; undefined without it. */
    /** (the over-centre spring) its pins on the bed, in the set's frame, and how high they reach (none without it) */
    ocPinsAt: (k = 0): { at: Pt[]; r: number; top: number } => (ocOn(sets[k]) ? { at: ocGeo(sets[k]).A, r: OC.pinD / 2 + c + 0.1, top: ocZ0() + OC.h + 0.7 } : { at: [], r: 0, top: 0 }),
    /** (the snap clamp: with the slider at along its travel, 0 as modelled to 1) */
    springPart: (k = 0, at = 0) => (ocOn(sets[k]) ? ocPart(sets[k], at) : snapOn(sets[k]) ? snapPart(sets[k], at) : undefined),
    springPrint: (k = 0) => (ocOn(sets[k]) ? ocPrint(sets[k]) : snapOn(sets[k]) ? snapPrint(sets[k]) : undefined),
    /**
     * Each points part's pin (where it turns), how far to turn it from as assembled to open it (blade 0 is closed as assembled), and to its
     * other end (the plate-style blades; else undefined). tilt (blades with a lip over the front): the ends of the plate's front's bottom edge as
     * assembled, which goes in first, under the lip.
     */
    pointsTurns: (k = 0) => (fdb ? blades(sets[k]).map((b) => {
      const v = sets[k], f = fdbBlades(v)[b], fr = f.lip ? lipFront(v, b) : undefined;
      return { at: f.pivot, by: b === 0 ? f.ang : 0, swing: b === 0 ? f.ang : -f.open,
        ...(fr && { tilt: [rotAbout([fr.xa, fr.yF], f.pivot, f.open), rotAbout([fr.xb, fr.yF], f.pivot, f.open)] as [Pt, Pt] }) };
    }) : undefined),
    /**
     * How the throw moves, from as assembled (the right-hand route's end) to its other end: the slider along +x by slide
     * (mm); the lever about its pivot at (the axis along y) by turn (degrees; none for a nail switch, or the switch stand).
     */
    throwMove: (k = 0) => { const v = sets[k]; return { slide: v.leverTravel, ...(!v.nail && !v.stand && { lever: { at: [v.leverX, v.leverY, g.leverPz + cornerDz(v)] as Vec3, turn: -2 * v.leverAng } }) }; },
    /** (throwModule) the lever's bracket, on the arm's studs. */
    bracketPart: (k = 0) => bracketPart(sets[k]),
    leverShape, leverPrint: (k = 0) => leverPrint(sets[k]),
    grips,
  };
}

