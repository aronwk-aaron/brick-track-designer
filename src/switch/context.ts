// A points set's machinery (switch.scad's with_set $ variables, ported): from
// the set's two routes and toe, where the blades pivot and how far they
// swing, the spring tines, the slider, and the lever with its fork.
//
// Units: mm and degrees. As in switch.scad, set "a" is the right-hand route
// (its inner rail, at -G, is blade 0) and "b" the left-hand one (blade 1, at
// +G); the throw side is +1 for right, -1 for left.
import { type Pose, type Pt, type Route, railPoint, routeLat, routeLength, routeSOf, worldToPose } from '../route/route';
import { snapGeo } from './snap';

export interface SwitchParams {
  gaugeStuds: number;
  pointThrow: number;       // 3
  pointClearance: number;   // 0.3
  springPreload: number;    // 1
  springThickness: number;  // 0.9
  springLength: number;     // 40
  bladeDiscD: number;       // 14
  leverOffset: number;      // 8
  studH: number;            // 1.8
  /** The stud grid the underside is on, in the switch's (or the points set's) frame (its pose: studs at 4 + 8k in it); unset, the frame's own (or the track's, lined up with it). */
  grid?: Pose;
  /** the studs' fit (0.18, added to their 4.8 mm) and the anti-stud tubes' (0.06), as the LEGO fit settings */
  studFit?: number; antistudFit?: number;
  generateBallast: boolean; // false: track only; true: on ballast (switch.scad's generate_ballast)
  /** With ballast: the widest bottom layer (generate_ballast_buddy). */
  ballastBuddy?: boolean;
  /** With ballast: the underside, anti-stud (hollow with tubes) or float (flat). */
  bottomStyle?: 'antistud' | 'float';
  /**
   * (plate-style points, the lever built in) The lever's housing: 'arm' (default: the arm out from the stock rail to just
   * past the lever) or 'crossbar' (as the reference range's switches: a bar 16 studs long across the track at the throw,
   * 3 studs deep, with a 4 x 3 stud block at each end; the lever in the block on its side, studs on the rest).
   */
  leverHousing?: 'arm' | 'crossbar';
  /** The lever's driver length beyond its least (10): longer swings it less for the same travel (a three-way's). */
  leverReach?: number;
  /** A solid floor this thick (mm) under the moving parts, over the underside's hollow: the pockets stop on it instead of going through to the bottom (unset: switch.scad's, through). */
  mechFloor?: number;
  /** Breakaway print supports under the rail-end tongues at each end (default on; off: leave them to the slicer). */
  endSupports?: boolean;
  /** The throw as the plate-style: the lever on its own bracket (a 3 x 3 stud plate with the ears) on studs on the arm, not built into it. */
  throwModule?: boolean;
  /** The points' mechanism: switch.scad's ('tines': the points under the bed, in pockets, on springy tines) or the plate-style ('plates': each blade on its own plate on top of the bed, on a pin, a slider bar through the bed under them). */
  mechStyle?: 'tines' | 'plates';
  /**
   * (the plate-style points) What holds the points over, and what a train trailing
   * through them the wrong way does: 'detent' (the lever's click, as before);
   * 'overcentre' (Peco's V spring between the bed and the slider: the points
   * snap to either side, a train trailing through pushes them over and they
   * stay). (the sprung blades spring back on their own, their springs in them.)
   * 'snap': the snap clamp (switch/snap.ts), a toggle on knife edges: between the blades where there's room for
   * it (rigid blades), else on the lever's arm (sprung blades): PointsSetValues' snap, switch/base.ts snapPlace, snapOnArm.
   */
  throwAction?: 'detent' | 'overcentre' | 'snap';
  /** (the plate-style points) The throw as a switch stand (a ground throw, Caboose Industries' way): a handle swung over on an eccentric in the slider's yoke, locked past dead centre at each end. */
  throwStand?: boolean;
  /** (the plate-style points) The blades: 'simple' (as before), 'prototype' (planed to a point and laid tight under the stock rail's undercut head, the tie bar at the points) or 'sprung' (leaf springs under the plate, a stud for its pivot). */
  bladeStyle?: 'simple' | 'prototype' | 'sprung';
  /** (sprung blades) A shallow groove in each plate's top where the wheels' flanges run (switch/base.ts RELIEF): the reference's top is flat, 3.1 under the rail's top, and LEGO's deepest flanges hang 3.45. */
  bladeRelief?: boolean;
  /** (sprung blades on track alone, at an angle to the stud grid: sprungOnGrid) thinner plates on the shallow slider over the studs (switch/base.ts SPRUNG_THIN) */
  sprungThin?: boolean;
  /** (the plate-style points, rigid blades) What holds each blade down: 'pin' (a snap lip on its pin, as before) or 'front' (a lip on the bed over its plate's front, as the sprung blades', and a plain pin). The sprung blades always have the lip. */
  bladeLip?: 'pin' | 'front';
  /** The ties past the frog: long ties square to the first route for as long as a route can't have full sleepers of its own ('long', or left out); or each route's own, square to it, as soon as they fit cut short in whole studs on its own side of the line midway to the next route ('route': base.ts ownReach). */
  tiesPastFrog?: 'long' | 'route';
  /** (the plate-style points) Blades per set: 2 (both move), or 1 (a single-point switch, as a tram's: only the blade on the more curved route moves; the other side's rail is fixed, from where it's a flangeway clear of its stock rail). A three-way keeps both.
   * Under 4 studs' gauge two plates, each on its own pin, don't fit between the rails: both blades are on one plate there, on one pin (switch/base.ts joinedPoints), as the reference's narrow-gauge switches. */
  pointBlades?: 1 | 2;
  /** (the plate-style points) A three-way's levers: 1 (one slider under both blades, three positions), or 2 (as the reference's triple switches: a slider and a lever to each blade, one each side, each with two positions; the routes set by the two together). */
  threeWayLevers?: 1 | 2;
  /** (the plate-style points) The slider moved along this many studs from where it'd be (toward the heel: +), to keep its lever out of the way of other track or another lever. */
  throwShift?: number;
  /** (set by hand for a points set, SetOver) the blades lengthened: their heels this much (mm) past where the rails are far enough apart */
  heelShift?: number;
  /** (expert, stage 5, blades on top) each blade lengthened on its own past the set's heel (mm; blade 0 on the first route's rail at -G, 1 on the second's at +G) */
  bladeHeel?: [number, number];
  /**
   * (the plate-style points, set by hand for a points set, SetOver) The lever's housing at a corner: its lever this far
   * along the points' frame (mm from where the routes part; less than the throw bar's: back toward the track's end),
   * not beside the throw bar. A tie-rod (switch/base.ts rodPart) runs along outside the sleepers' ends from the slider's
   * end to the lever, sliding across with it. Unset: the lever beside the throw bar, as before. Not with a bracket or
   * a switch stand.
   */
  leverAt?: number;
  /** (switch.scad's throw_ballast) On ballast: the ballast's steps carried on round the lever's arm, with studs. */
  throwBallast?: boolean;
  /**
   * (the plate-style points) Points whose throw would run under other track (a double slip's, in its middle): 'nail',
   * a nail switch, as the reference double slips' inner points: no lever, the slider short, under the points
   * only, held at either end by the over-centre spring, the blade pushed over by a fingernail in a notch on its plate;
   * or 'slider' (default), the slider under the other track out to a lever past it.
   */
  boxedThrow?: 'nail' | 'slider';
  /** (the plate-style points) Every points set a nail switch (Throw: Nail switch): no levers at all. */
  throwNail?: boolean;
  /**
   * (the plate-style points) Every points set thrown by BrickTracks' Removable Switch Stand, bought (Throw: BrickTracks
   * switch stand): no lever. The slider runs out under the bed both sides to an eye in the sleeper end's middle row,
   * by the stock rail; the stand sits on that sleeper end's two studs, either side, its peg down in the eye (BT_TAB).
   */
  throwBt?: boolean;
  /** (throwBt) The eye's hole, across (mm): the stand's peg's, with its fit. */
  btEyeHole?: number;
  /** (a set made a nail switch by its own edit, Trackwork.throw nail: a double slip's diagonal's inner set at an X centre)
   * No over-centre spring: as drawn it doesn't hold (base.ts ocOn), and there its pocket lies in the one blade's plate. */
  nailNoSpring?: boolean;
  /** (clip_and_peg_on_ballast) On ballast: the end connectors keep their snap peg and C-clip. */
  pegOnBallast?: boolean;
  /** (generate_track off) The ballast alone, with a seat this much clear each side (mm) for the track printed apart. */
  ballastOnly?: number;
  /** No two studs closer than a stud's pitch (geom/studpitch.ts); off: only never touching. */
  studsFullPitch?: boolean;
}

/** The switch stand's handle and eccentric (throwStand). */
export const STAND = {
  /** the eccentric's diameter, and the angle past dead centre it rests at each end */
  eccD: 7, overDeg: 8,
  /** the handle: from the hub to its end; its width (across, in its plane), its thickness (along the hub) */
  handleLen: 12, handleW: 3, handleT: 3,
  /** the hub's disc under the eccentric, on the handle's side */
  rootR: 5.2,
};

/**
 * BrickTracks' Removable Switch Stand's eye (throwBt), as their R104 base "A" has it, sized from their pictures (no
 * drawing): the slider's end, eyeD across, eyeX on past the hole, in the middle row of the sleeper end beside the stock rail, its hole upright for
 * the stand's peg; the stand sits on the two studs either side of it. eyeD: the ring across; hole: its round hole (the
 * stand's peg, a LEGO bar's 3.2, with a little fit), btEyeHole over it.
 */
export const BT_TAB = { eyeD: 8.4, eyeX: 4, hole: 3.3 };

/** The cross-bar lever housing (leverHousing 'crossbar'): its half length, and the lever's place in its end block (the
 * reference's clip-on lever unit's tab is 7 studs out; the lever's housing reaches 10 mm past it, so 54 keeps the bar
 * at 16 studs) */
export const CROSSBAR = { halfLen: 8 * 8, leverX: 54,
  /** blades' pivots this far in from the end (mm) or further: the bar 4 studs in from the end, not 3 (from the end, not the
   * toe: the reference's tabs are placed from the part's end, and a toe set further in doesn't make its blades longer) */
  longBlade: 64 };

export const SWITCH_DEFAULTS: SwitchParams = {
  gaugeStuds: 4, pointThrow: 3, pointClearance: 0.3, springPreload: 1, springThickness: 0.9,
  springLength: 40, bladeDiscD: 14, leverOffset: 8, studH: 1.8, generateBallast: false,
};

export const PLATE_H = 3.2;
export const HEAD_HW = 1.25;
export const STUD = 8;

/**
 * (sprung blades, track alone) The slider as the reference's runs in its
 * base 2-04-033: a bar 1.6 thick, its top 0.2 under the bed's top, in a
 * groove open at the top, the bed at the sleepers' top. Their bar is 5 wide in
 * a 5.6 groove on a stud line, floored over the studs; here it goes between
 * two rows of a baseplate's studs instead (3.2 apart): 2.4 wide, in a 3.0
 * groove, so the track still sits on the studs. Its floor (over the
 * underside's hollow, posts at the stud corners: base.ts fdbRests) is c under
 * the bar (the clearance round every moving part), so 2.1 under the bed's
 * top, not the reference's 1.8 (its bar lies on it).
 */
export const SPRUNG_SLIDER = { barH: 1.6, under: 0.2, rodW: 2.4 };
/**
 * (rigid blades, track alone) LEGO's wheels' flanges reach 3.2 to 3.45 below the rail's top (LDraw's 57878, 55423
 * and 85489: treads 8.4 to 9.1 in radius, flanges 11.6 to 12): a blade's plate, which lies inside its rail where the
 * flange runs, must be under that. The slider used to be 2 thick in a closed tunnel over the underside's stud room,
 * the bed 6 up and the plates' tops only 1.7 under the rail's: wheels rode up on their flanges. So the slider is
 * shallow: a floor of two layers over the studs' room (0.4), the bar 1.0 thick, its top 0.2 under the bed's top in a
 * groove open at the top, as the sprung blades'. The bed is then 3.9 up, the plates' tops 3.8 under the rail's top.
 * Over the studs, so on any stud grid, at any angle to it.
 */
export const SHALLOW_SLIDER = { floor: 0.4, barH: 1.0, under: 0.2 };
/** sprung blades on track alone: the bed at the sleepers' top, the slider in a groove through it (SPRUNG_SLIDER). */
export const sprungLow = (p: { bladeStyle?: string; generateBallast?: boolean; mechStyle?: string; sprungThin?: boolean }) => p.bladeStyle === 'sprung' && p.mechStyle === 'plates' && !p.generateBallast && !p.sprungThin;

/** The design's stud grid gw (world) in the frame P, as SwitchParams' grid. */
export const gridIn = (P: Pose, gw: Pose): Pose => [...worldToPose(P, [gw[0], gw[1]]), gw[2] - P[2]] as Pose;
/** A frame's grid square to it (turned a whole number of right angles): its stud corner lines run across the frame. */
export const squareGrid = (g: Pose) => { const e = ((g[2] % 90) + 90) % 90; return Math.min(e, 90 - e) < 1e-6; };
/** Where the grid's stud corner lines cross the frame's y (mod 8), for a grid square to it. */
export const gridLineY = (g: Pose | undefined) => (g && squareGrid(g) ? ((g[1] % STUD) + STUD) % STUD : 0);
/**
 * Sprung blades on track alone (sprungLow): their slider's bar lies in a groove down between two rows of the
 * baseplate's studs, so its throw line must be one of the grid's stud corner lines (pointsSet puts it there, a grid
 * square to the frame). For points at an angle to the grid it can't be: there the slider is the shallow one, over the
 * studs (SHALLOW_SLIDER, the bed 0.7 higher), and the blades' plates thinner by as much, their tops where they were
 * (sprungThin; said: angled). p.grid: the grid in this set's frame, or unset (lined up with the track).
 */
export function sprungOnGrid<T extends SwitchParams>(p: T): { p: T; angled: boolean } {
  if (!p.grid || !sprungLow(p) || squareGrid(p.grid)) return { p, angled: false };
  return { p: { ...p, sprungThin: true }, angled: true };
}

/**
 * A three-way's blades on one slider (threeWayLevers 1) are sprung, whatever Blade shape says. With one blade open the
 * slider has gone on past where the other's shut, by a throw: a spring in the blade takes that up. A rigid blade's post is
 * in a plain hole, so the two moved as one: in the middle, the straight route, both stood a throw off their stock rails.
 */
export function oneSliderSprung<T extends SwitchParams>(p: T): { p: T; changed: boolean } {
  return p.mechStyle === 'plates' && p.bladeStyle !== 'sprung' ? { p: { ...p, bladeStyle: 'sprung' }, changed: true } : { p, changed: false };
}
/** What the build says where it did that (at: where the switches are, in studs). */
export const oneSliderSaid = (at: string[]) => `a three-way switch with one lever has sprung blades, not rigid ones: the closed blade must stay shut while the slider goes on to open the other, which takes a spring (the switches at ${at.slice(0, 4).join('; ')}${at.length > 4 ? ' …' : ''}, in studs; Three-way switches worked by: Two levers has rigid ones)`;

/** Values for the whole switch (not per set). */
import { scadParity as scadParityNow } from '../geom/track';

export function switchGlobals(p: SwitchParams) {
  const G = ((p.gaugeStuds + 1) * STUD) / 2;
  const sleeperLen = 2 * G + 24;
  // Ballast (track_lib.scad): 2 plates thick, its top at the sleeper top;
  // the top layer as wide as the sleepers, each step below a stud wider.
  const ballast = p.generateBallast, buddy = ballast && (p.ballastBuddy ?? true);
  const antistud = ballast && (p.bottomStyle ?? 'antistud') === 'antistud';
  const ballastThickness = 2 * PLATE_H, ballastOffsetZ = -PLATE_H;
  const ballastTopW = sleeperLen, ballastMidW = ballastTopW + 2 * STUD, ballastBottomW = ballastMidW + 2 * STUD;
  const buddyT = antistud ? PLATE_H : ballastThickness / 4;
  const pieceBottomZ = ballast ? (buddy ? ballastOffsetZ - buddyT : ballastOffsetZ) : 0;
  const bottomCavity = p.studH + 0.2;
  // (with an anti-stud underside, or none at all, the parts sit above a baseplate's studs)
  // (the plate-style slider runs in a tunnel with a floor: room for one (0.6) under it)
  const fdb = p.mechStyle === 'plates', low = sprungLow(p);
  // (rigid blades on track alone: the slider shallow, SHALLOW_SLIDER, so the blades' plates lie under the wheels' flanges)
  const shallow = fdb && !ballast && !low && p.mechFloor === undefined;
  // (sprung blades on track alone: the bar in its groove from the bed's top down, between the underside's stud rows: SPRUNG_SLIDER)
  // (BrickTracks' stand on ballast: no lower than the top layer, over the steps beside it: the slider goes in over them, and
  // its eyes are as near the stand's peg with a ballast buddy as without)
  const floorZ = fdb && ballast && p.throwBt ? 0 : -Infinity;
  const layerZ0 = low ? PLATE_H - SPRUNG_SLIDER.under - SPRUNG_SLIDER.barH
    : Math.max(floorZ, pieceBottomZ + (antistud || !ballast ? bottomCavity : 0) + (p.mechFloor ?? (shallow ? SHALLOW_SLIDER.floor + p.pointClearance : fdb ? (ballast ? 1.2 : 0.9) : 0.2)));
  // (the plate-style: the slider bar in the bed under the blade plates: 2.4 tall, 2 without ballast, where the bed's thinner)
  const layerTop = layerZ0 + (low ? SPRUNG_SLIDER.barH : shallow ? SHALLOW_SLIDER.barH : fdb ? (ballast ? 2.4 : 2) : 1.4);
  const cavityTop = layerTop + p.pointClearance;
  const bedTop = ballast || low ? PLATE_H : shallow ? layerTop + SHALLOW_SLIDER.under : Math.max(PLATE_H, cavityTop + 0.8);
  const leverTipD = 4.5, leverBossD = 5;
  const leverTipLow = layerZ0 + 0.6 + p.pointClearance + leverTipD / 2;
  // (on a bracket the pivot is a plate higher: over the arm's top, its studs and the bracket's plate)
  const leverPz = Math.max((p.throwModule ? bedTop + PLATE_H : PLATE_H) + leverBossD / 2 + 1.5, leverTipLow + (p.leverReach ?? 10));
  const leverDa = leverPz - leverTipLow;
  const bladeNeed = 2 * HEAD_HW + p.pointThrow + p.pointClearance + 0.6;
  return {
    ballast, buddy, antistud, ballastThickness, ballastOffsetZ, ballastTopW, ballastMidW, ballastBottomW, buddyT,
    G, sleeperLen, pieceBottomZ, bottomCavity, layerZ0, layerTop, cavityTop, bedTop,
    leverTipD, leverBossD, leverTipLow, leverPz, leverDa, bladeNeed,
    discR: p.bladeDiscD / 2, pivotPinD: 3, pivotPinUp: 0.5, heelBarW: 4,
    postW: 1.2, postL: 3, tineGap: 1.2 + 0.3, throwRodW: 3,
    leverBossLen: 3, leverDrvW: 1.2, leverEarT: 2, leverBumpR: 5, forkWall: 1.2,
    // (sprung blades on track alone: 4 studs wide, so its sides fall between stud rows, as the slider's line down its middle does)
    armW: (low ? 4 : 3) * STUD,
  };
}
export type SwitchGlobals = ReturnType<typeof switchGlobals>;

/**
 * (the plate-style points) One blade's layout, worked out with the rest of the plan
 * (switch/base.ts, fdbLayout): its pin, toe, the angle it swings, where the
 * slider's post meets it, its angle as modelled (for the right-hand route);
 * how far in from its rail the pin and the post are, and how far the pin was
 * moved along toward the toe (to keep plate round them clear of another
 * route's rail); the other routes' rails it keeps clear of, as polylines, and
 * their half-width at the plate; and why it can't, if it can't.
 */
export interface FdbBladeLayout {
  pivot: Pt; tip: Pt; ang: number; post: Pt; open: number;
  pivotIn: number; postIn: number; shift: number;
  keep: Pt[][]; hw: number; stockKeep?: Pt[]; stockHw?: number; blocked?: string;
  /** Another track's rails crossing the blade near its pin, where it hardly moves (a double slip's obtuse crossing): the blade notched there for their flanges, as a frog. */
  notches?: Notch[];
  /** (sprung blades) the spring's beams' length, where shorter than the full 34.5 (other track running past) */
  root?: number;
  /** (sprung blades, or rigid ones with bladeLip 'front') a lip on the bed over the plate's front holds it down (switch/base.ts LIP, LIP_RIGID); false where other track's too close for one */
  lip?: boolean;
  /** (in networks) where other points' blade plates beside it may be (a slip's, the next set's), as rings (non-zero winding): its plate cut clear of them by the clearance (switch/network.ts shares the room out) */
  plates?: Pt[][];
}

/** Another track's rail across a blade near its heel (a double slip's obtuse crossing): the rail, where along it and where it crosses; how far along it it's within the blade's width. */
export interface Notch { rt: Route; o: number; s: number; at: Pt; reach: number }

/** One points set: right-hand route, left-hand route, toe (arc length), throw side (or undefined: the default). */
export interface PointsSet { ra: number; rb: number; sToe: number; tside?: number }

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
const sOf = (rt: Route, pt: Pt) => routeSOf(rt, pt, 0, -1, 26);
const rotAbout = (pt: Pt, c: Pt, ang: number): Pt => [
  c[0] + (pt[0] - c[0]) * Math.cos(rad(ang)) - (pt[1] - c[1]) * Math.sin(rad(ang)),
  c[1] + (pt[0] - c[0]) * Math.sin(rad(ang)) + (pt[1] - c[1]) * Math.cos(rad(ang)),
];

/**
 * Work out a points set's machinery (switch.scad's with_set).
 * defaultThrowDir: the throw side when the set doesn't say (switch.scad: -1
 * for a right switch, else +1).
 */
/** (blades on top) The disc round a blade plate's pin (switch/base.ts FDB.discR): a lengthened blade's points' bed reaches past it. */
const FDB_DISC_R = 5;
export function pointsSet(routes: Route[], ps: PointsSet, p: SwitchParams, defaultThrowDir = 1,
  /** (a true three-way's own heel and slider travel; see switch/base.ts) */
  over: { sHeel?: number; leverTravel?: number } = {}) {
  const g = switchGlobals(p), G = g.G;
  const ra = routes[ps.ra], rb = routes[ps.rb], sToe = ps.sToe;
  const lenMin = Math.min(routeLength(ra), routeLength(rb));
  const sepR = (s: number) => Math.abs(routeLat(rb, railPoint(ra, s, -G)) + G);
  const sepL = (s: number) => Math.abs(routeLat(ra, railPoint(rb, s, +G)) - G);
  const firstS = (sep: (s: number) => number) => { let s = sToe; while (!(s > lenMin) && !(sep(s) >= g.bladeNeed)) s += 0.5; return s; };
  const sHeel0 = over.sHeel ?? Math.max(firstS(sepR), firstS(sepL), sToe + 20);
  // (lengthened by hand: not past the shorter route's end)
  const sHeel = over.sHeel === undefined && (p.heelShift ?? 0) > 0 ? Math.max(sHeel0, Math.min(lenMin, sHeel0 + p.heelShift!)) : sHeel0;
  // (each blade lengthened on its own: not past its own route's end; none: the set's heel for both, heelOf)
  // (blades on top, two moving blades each on its own plate: on spring tines both turn about one pivot; narrow gauge's two are on one plate)
  const own = p.mechStyle === 'plates' && p.pointBlades !== 1 && !(p.gaugeStuds < 4);
  const bh = own && over.sHeel === undefined && p.bladeHeel && (p.bladeHeel[0] > 0 || p.bladeHeel[1] > 0) ? p.bladeHeel : undefined;
  // (and its plate's pin and disc clear of the points' end, its end connector and the studs that stand by it: 3 studs short of the route's end)
  const heels = bh ? ([0, 1].map((b) => Math.max(sHeel, Math.min(routeLength(b === 0 ? ra : rb) - 24, sHeel + Math.max(0, bh[b])))) as [number, number]) : undefined;
  const toeY = railPoint(ra, sToe, -G)[1];
  const sBpiv = sHeel - 4;
  const a = railPoint(ra, sBpiv, -G), b = railPoint(rb, sBpiv, +G);
  const pivotPt: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const throwAng = deg(p.pointThrow / (pivotPt[1] - toeY));
  const tineLen = Math.min(p.springLength, pivotPt[1] - 10 - 2.5);
  const yS = pivotPt[1] - tineLen - 2;
  const bladeMidAt = (y: number): Pt => {
    const pa = railPoint(ra, sOf(ra, [0, y]), -G), pb = rotAbout(railPoint(rb, sOf(rb, [0, y]), +G), pivotPt, -throwAng);
    return [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2];
  };
  const tineTip: Pt = [bladeMidAt(yS + 2)[0], yS + 2];
  const throwTravel = (tineLen - g.postL / 2) * rad(throwAng);
  // (the plate-style: the slider's post meets each blade 0.6 of the way from its
  // pin to its toe, on a stud of the frame's grid; its travel opens the
  // blade by the throw there, plus the preload (the sprung blades' springs take it))
  const fdbPivotY = railPoint(ra, sHeel - 4, -G)[1];
  // (prototype blades: the tie bar at the points, as a switch's head rod is: on the first stud line where the
  // throw arm clears the end connector (half its width past it) and its post has plate round it)
  const fdbYSimple = Math.max(toeY + 8, Math.min(fdbPivotY - 8, Math.round((fdbPivotY - 0.6 * (fdbPivotY - toeY) - 4) / 8) * 8 + 4));
  // (sprung blades on track alone: between two stud lines, where the slider's groove clears a baseplate's studs)
  // (on the design's grid, where it's square to the frame and off its stud lines: one of its corner lines, gl mod 8)
  const low = sprungLow(p), half = low ? 0 : 4, gl = low ? gridLineY(p.grid) : 0;
  // (the cross-bar housing, as the reference's: the bar 3 studs in from the end, clear of the end connector's row with the
  // bar's own depth; 4 where the blades' pivots are 8 studs in from the end or more, as the reference's long switches have it (their lever
  // tabs 3.4 to 3.5 studs in on the short ones, 4.5 on the long))
  const crossbar0 = p.leverHousing === 'crossbar' && p.mechStyle === 'plates' && !p.throwModule && !p.throwStand && !p.throwNail && !p.throwBt && p.leverAt === undefined;
  const crossbarY = Math.ceil((Math.max(toeY + 8, 8 + g.armW / 2, fdbPivotY >= CROSSBAR.longBlade ? 4 * 8 : 3 * 8,
    p.throwAction === 'overcentre' ? 8 + 12 + 4 : p.throwAction === 'snap' && p.bladeStyle === 'prototype' ? 8 + 15 : 0) - half - gl) / 8 - 1e-6) * 8 + half + gl;
  const fdbY0 = crossbar0 ? Math.min(crossbarY, Math.max(toeY + 8, fdbPivotY - 8)) : (p.bladeStyle === 'prototype' || p.bladeStyle === 'sprung') && p.mechStyle === 'plates'
    // (and with Peco's spring, room for its pin on the toe's side, past the plates' start)
    ? Math.min(low ? Math.max(toeY + 8, Math.min(fdbPivotY - 8, Math.round((fdbPivotY - 0.6 * (fdbPivotY - toeY) - gl) / 8) * 8 + gl)) : fdbYSimple,
      // (the snap clamp, with prototype blades: room for its half toward the toe, on the points' bed (switch/snap.ts: 14 and its pocket))
      Math.ceil((Math.max(toeY + 8, 8 + g.armW / 2, p.throwAction === 'overcentre' ? 8 + 12 + 4 : p.throwAction === 'snap' && p.bladeStyle === 'prototype' ? 8 + 15 : 0) - half - gl) / 8 - 1e-6) * 8 + half + gl) : fdbYSimple;
  // (moved along whole studs to keep its lever out of the way (throwShift): still on the stud grid as it was)
  const fdbY = (p.throwShift ?? 0) === 0 ? fdbY0 : Math.max(toeY + 8, Math.min(fdbPivotY - 8, fdbY0 + 8 * p.throwShift!));
  const fdbTravel = p.pointThrow * (fdbPivotY - fdbY) / Math.max(1, fdbPivotY - toeY) + p.springPreload;
  const leverTravel = over.leverTravel ?? (p.mechStyle === 'plates' ? fdbTravel : throwTravel + 2 * p.springPreload);
  const postX = [tineTip[0] - p.springPreload];
  const swingRange = [0, throwAng];
  // (a blade made longer by hand: the points' own bed, where no stud stands, on past its pin too)
  const pointsEndY = Math.max(pivotPt[1], ...(heels ? [railPoint(ra, heels[0] - 4, -G)[1], railPoint(rb, heels[1] - 4, +G)[1]] : [])) + Math.max(g.discR, g.heelBarW / 2, heels ? FDB_DISC_R : 0) + 2;
  const tipGap = Math.min(Math.abs(bladeMidAt(tineTip[1])[0] - railPoint(ra, sOf(ra, tineTip), -G)[0]),
    Math.abs(railPoint(rb, sOf(rb, tineTip), +G)[0] - bladeMidAt(tineTip[1])[0]));
  const throwDir = ps.tside ?? defaultThrowDir;
  const throwY = p.mechStyle === 'plates' ? fdbY : yS;
  const throwStockRt = throwDir > 0 ? ra : rb;
  const throwStockX = railPoint(throwStockRt, sOf(throwStockRt, [0, throwY]), throwDir * G)[0];
  // (the lever's housing at a corner (leverAt): the lever there, a tie-rod from the slider's end out to it; the arm
  // round the lever there, a run along outside the sleepers' ends from the throw bar to it. The lever clear of the
  // stock rail there too)
  const corner = p.leverAt !== undefined && p.mechStyle === 'plates' && !p.throwStand && !p.throwModule && Math.abs(p.leverAt - throwY) > g.armW / 2;
  const leverY = corner ? p.leverAt! : throwY;
  const stockAtLever = corner ? railPoint(throwStockRt, sOf(throwStockRt, [0, leverY]), throwDir * G)[0] : throwStockX;
  const throwFaceX = (throwDir * stockAtLever > throwDir * throwStockX ? stockAtLever : throwStockX) + throwDir * 3.9;
  const leverAng = deg(Math.asin(Math.min(0.9, leverTravel / 2 / g.leverDa)));
  // The switch stand (throwStand): its eccentric's offset, so that it moves the slider by the travel between
  // its two rests, each the over angle past dead centre; the hub as low as lets the handle lie on the arm's top
  const stand = !!p.throwStand && p.mechStyle === 'plates';
  const standE = leverTravel / 2 / Math.cos(rad(STAND.overDeg));
  // (its grip, at its end, the lowest of it)
  const standZ = g.bedTop + p.pointClearance + (STAND.handleLen - 0.6) * Math.sin(rad(STAND.overDeg)) + STAND.handleW / 2 + 0.6;
  const leverTipZ = g.leverPz - g.leverDa * Math.cos(rad(leverAng));
  // (from the sleepers' end, ballast or not: the arm stands over the ballast's lower steps)
  const throwEdgeX = throwDir * (g.ballast && scadParityNow() ? (g.buddy ? g.ballastBottomW : g.ballastMidW) / 2 : g.sleeperLen / 2);
  const leverMinD = Math.max(throwDir * throwFaceX + Math.max(4 + 1.5, leverTravel / 2 + g.leverTipD / 2 + 2 * p.pointClearance + 1.2 + 1.5,
    // (the stand: its yoke, and its handle lying toward the track, clear of the stock rail's foot)
    stand ? Math.max(leverTravel / 2 + STAND.eccD / 2 + 2 * p.pointClearance + 1.2 + 1.5, STAND.handleLen + 1.5) : 0),
    p.throwModule ? g.sleeperLen / 2 + 1.5 * STUD + 0.2 : 0, // (a bracket, 3 studs square, clear of the sleepers (the top of the bed): over a ballast's lower steps is fine)
    // (the snap clamp with sprung blades lies on the arm (switch/base.ts snapOnArm): room for it between the stock rail's foot and the fork's opening. A three-way's one slider has none: leverTravel its own)
    p.throwAction === 'snap' && over.leverTravel === undefined && low && !p.throwModule && !stand && !p.throwNail
      ? throwDir * throwFaceX + snapGeo(leverTravel, p.pointClearance).back + snapGeo(leverTravel, p.pointClearance).front + leverTravel / 2 + g.leverTipD / 2 + g.forkWall + 4 * p.pointClearance + 1 : 0);
  // (the cross-bar housing: the lever in its end block, a 4 x 3 stud block on the bar's other end too)
  const crossbar = p.leverHousing === 'crossbar' && p.mechStyle === 'plates' && !p.throwModule && !stand && !p.throwNail && !p.throwBt && !corner;
  const leverX = throwDir * Math.max(throwDir * throwEdgeX + p.leverOffset, leverMinD, crossbar ? CROSSBAR.leverX : 0);
  const forkX = leverX - leverTravel / 2;
  const forkLipZ = leverTipZ + g.leverTipD / 2 + p.pointClearance;
  // (the stand's yoke: up past the eccentric's centre at its highest)
  const forkTop = stand ? standZ + standE + 0.4 : forkLipZ + 0.8;
  const forkMouthHw = g.leverDrvW / 2 + (forkTop - leverTipZ) * Math.tan(rad(leverAng)) + p.pointClearance;
  // (the lever's housing at a corner (leverAt): the lever there, a tie-rod from the slider's end out to it; the arm
  // round the lever there, a run along outside the sleepers' ends from the throw bar to it)
  const stepYa = Math.max(0, Math.floor((leverY - g.armW / 2) / STUD) * STUD - STUD);
  const stepYb = Math.ceil((leverY + g.armW / 2) / STUD) * STUD + STUD;
  const stepXo = throwDir * (Math.ceil((throwDir * (leverX + throwDir * 10)) / STUD) * STUD + STUD);
  const armRect = [Math.min(throwStockX, leverX + throwDir * 10), Math.max(throwStockX, leverX + throwDir * 10), leverY - g.armW / 2, leverY + g.armW / 2];
  // (the cross-bar's other half: from the other stock rail out as far as the lever's side goes, on the stud line)
  const farStockRt = throwDir > 0 ? rb : ra;
  const farStockX = railPoint(farStockRt, sOf(farStockRt, [0, throwY]), -throwDir * G)[0];
  const farOut = -throwDir * Math.max(CROSSBAR.halfLen, Math.ceil((throwDir * leverX + 10) / STUD - 1e-6) * STUD);
  const farRect: [number, number, number, number] | undefined = crossbar ? [Math.min(farStockX, farOut), Math.max(farStockX, farOut), throwY - g.armW / 2, throwY + g.armW / 2] : undefined;
  const warnings: string[] = [];
  if (tipGap - HEAD_HW - p.pointClearance < p.springThickness + g.tineGap / 2 + leverTravel + p.springPreload + 0.5)
    warnings.push('not enough room between the blades for the spring tines; lower point_throw or spring_preload');
  if (!stand && forkMouthHw > g.leverTipD / 2 - 0.25) warnings.push("the fork's mouth is too wide to hold the lever's tip");
  return {
    ...(heels && { heels }),
    ra, rb, sToe, sHeel, toeY, sBpiv, pivotPt, throwAng, tineLen, yS, tineTip, throwTravel, leverTravel, postX, fdbTravel,
    swingRange, pointsEndY, tipGap, throwDir, throwY, throwStockRt, throwStockX, throwFaceX, leverAng, leverTipZ,
    throwEdgeX, leverMinD, leverX, forkX, corner, leverY, forkLipZ, forkTop, forkMouthHw, stepYa, stepYb, stepXo, armRect, farRect, farStockRt, stand, standE, standZ,
    bladeMidAt, warnings,
    /** (the plate-style points) each blade's layout: filled in by switchPlan */
    fdb: undefined as FdbBladeLayout[] | undefined,
    /** other track's rails across each blade near its heel (notched), and whether any comes across it anywhere else: filled in by switchPlan */
    notches: undefined as Notch[][] | undefined, crossBlocked: false,
    /** (a single-point switch) the blade that's fixed rail instead, and where along its route that rail starts: filled in by switchPlan */
    fixed: undefined as 0 | 1 | undefined, sMate: undefined as number | undefined,
    /** (narrow gauge, both blades moving) both blades on the one plate, on the one pin (`fixed` is the blade without a
     * plate, pin and post of its own: it rides on the other's plate): filled in by switchPlan */
    joined: false,
    /** the throw arm runs under other track (its rails across the arm, past the stock rail), and whether the slider can
     * pass under it there (a closed tunnel; with blades on top, the slider in two parts: switch/base.ts fdbSplit): filled in by switchPlan */
    under: false, underOk: false,
    /** no room for a throw (it would run under other track) and p.boxedThrow 'nail': a nail switch (no lever; switch/base.ts) */
    nail: false,
    /** (throwBt) a nail switch's short slider run out both sides to BrickTracks' stand's eye: no spring (switch/base.ts) */
    bt: false,
    /** (throwAction 'snap') the snap clamp, where there's room for it, between the blades (bed) or on the lever's arm: where the slider's post for it is, as modelled (along the slider): filled in by switchPlan */
    snap: undefined as { kx: number; on: 'bed' | 'arm' } | undefined,
  };
}
export type PointsSetValues = ReturnType<typeof pointsSet>;
