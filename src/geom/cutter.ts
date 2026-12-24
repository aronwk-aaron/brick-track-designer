// Cutting a finished piece along straight lines (baseplate edges, or to fit
// the print bed), joined the way LEGO track pieces are: every rail crossing a
// cut gets interlocking rail-end tongues (the track connectors'), turned to
// the rail's heading, with their breakaway supports, and the bed snap pegs
// and C-clips (switch.scad's base splitting, for any line and any piece).
// The joints (jointKit, railCrossings, pickSpots) are shared with the stepped
// cuts along the stud grid (pathsplit.ts, via pathJoints).
import { clipNear, M, R, T, type CS, type Man, type Scad } from './scad';
import { flat } from './kernel';
import { support } from './supports';
import { technicHole } from './extras';
import { AXLE_FIT, AXLE_W, PLATE_H, STUD, tongueLeans, type Track } from './track';
import type { Route } from '../route/route';
import { hasRoll, railOffsetOf, railPoint, routeLat, routeLength, routePose, routeRoll, routeSOf, sleeperLenOf, worldToPose } from '../route/route';

export type Joint = 'lego' | 'butt' | 'axle';
/** A cut: through point p, along unit direction d; span: only the stretch from p + span[0] d to p + span[1] d gets couplers (a tile's edge, so the tiles either side agree). */
export interface CutLine { p: [number, number]; d: [number, number]; span?: [number, number]; /** this cut's own joint (baseplate edges: 'axle', peg and clip where the bed's too thin) */ joint?: Joint;
  /** a cut along the track (the plate-style way): interlocking fingers two studs wide and two deep, on the stud grid, instead of a straight cut */
  comb?: boolean }

const deg = (r: number) => (r * 180) / Math.PI;

/**
 * The planes x = v (axis 0) and y = v (axis 1) the piece has a face on: a cut there lies on the face. (The cut's cell on
 * the far side kept the face as a sheet with nothing behind it, which flat() read back another shape: a LEGO-style
 * track's ties end on the stud grid, and a bed cut along a tie's end lost 600 mm3 of the cell past it)
 */
export function facePlanes(m: Man): (v: number, axis: 0 | 1) => boolean {
  const g = m.getMesh(), P = g.vertProperties, np = g.numProp, Tv = g.triVerts, on = [new Map<number, number>(), new Map<number, number>()];
  for (let t = 0; t < Tv.length; t += 3) {
    const a = Tv[t] * np, b = Tv[t + 1] * np, c = Tv[t + 2] * np;
    for (const k of [0, 1]) {
      const v = P[a + k];
      if (Math.abs(P[b + k] - v) > 1e-3 || Math.abs(P[c + k] - v) > 1e-3) continue;
      // (its area, across the plane: the other two of x, y, z)
      const [i, j] = k === 0 ? [1, 2] : [0, 2], area = Math.abs((P[b + i] - P[a + i]) * (P[c + j] - P[a + j]) - (P[c + i] - P[a + i]) * (P[b + j] - P[a + j])) / 2, key = Math.round(v * 100);
      on[k].set(key, (on[k].get(key) ?? 0) + area);
    }
  }
  return (v, axis) => (on[axis].get(Math.round(v * 100)) ?? 0) > 0.01;
}

/** (mm3) A cell or side this small (a corner the lines just clip, a stud or two of bed) is kept with the part beside it. */
const SMALL_CELL = 2000;
/** (mm3) Only a part under this is taken apart to look for a loose chunk in it: taking a big one apart took minutes. */
const LOOK_CLOSER = 20000;
/** (mm3, mm) A loose chunk of bed: more than a breakaway support (a rail end's or a footing, a few hundred mm3), less than a whole track's part, and taller than a support. */
const CHUNK_MIN = 400, CHUNK_MAX = 4000, CHUNK_H = 3.4;
/** (mm) Couplers (and axles) at least this far apart along a cut. */
const COUPLER_GAP = 16;
/** (mm) Couplers this far clear of the rails crossing a cut: their tongue joints' columns go down through the bed there. */
const RAIL_CLEAR = 9;
/** (mm) More axles in a straight cut while a gap between them is over this (10 studs); in a stepped cut, while one can go this far from the rest. */
const AXLE_GAP = 80, AXLE_GAP_PATH = 64;
/** At most this many axles across a cut. */
const MAX_AXLES = 6;
/**
 * (mm2) A piece of rail head a cut leaves standing at its edge, smaller than this in plan (3 mm of rail), is a nub: taken
 * off (nubless). Where a cut runs through the middle of a crossing of several tracks, the bit of rail left between two
 * flangeways (a few mm long) is cut in two, each half a wedge 1 to 3.5 mm long at the part's very edge.
 */
const NUB_AREA = 7.5;
/** (mm) A peg's or a clip's block in a hollow bed (couplerBlock): half its length along the cut, how far in from it on the peg's side and on the clip's, and clear of the rails crossing the cut. */
const BLOCK_HALF = 5.1, BLOCK_PEG = 3.6, BLOCK_CLIP = 3, BLOCK_RAIL_CLEAR = 11;
/** (mm) The height to look for studs at: half way up one on the bed. */
const STUD_LOOK = PLATE_H + 0.9;
/** (mm) No rail-end tongue joint this near one an earlier cut made (jointsNear): each reaches 4.4 along its rail, its column 5.7. */
const JOINT_GAP = 12;

/** (mm) A line this near a track's end leaves the track whole past it (cutPiece tails): 8 studs. */
const TAIL = 64;
/** An end of a track: at 0, its start, else its end. */
export interface TrackEnd { rt: Route; at: 0 | 1 }

/** Where a cut put a rail-end tongue joint, or ('peg') a peg and clip in a hollow bed: for the cuts made after it. */
export type JointAt = [number, number, 'peg'?];
/** The pegs of those as places for a later straight cut to keep off (Keep): half of one would be on either part. */
export const pegsKept = (taken: JointAt[]): [number, number, number, number][] => taken.filter((q) => q[2]).map((q) => [q[0], q[1], 7, 6]);
/**
 * Where no rail-end tongue may go, an earlier cut's joints counted in (taken: where the cuts made so far of this piece
 * put theirs). A part cut again has the first cut's tongues on it, so a rail crossing the next cut a few mm on looked
 * whole there and got a second joint, whose tongue reached back over the first cut into a part that knew nothing of
 * it (a crossover's rail leaving its section's middle cut 5 mm before the cut across the next track: 23 mm3 of rail in
 * two parts). Such a rail is cut plain at the later cut.
 */
const jointsNear = (noTongue: ((q: [number, number]) => boolean) | undefined, taken: JointAt[] | undefined) => {
  if (!taken?.length) return noTongue;
  const had = taken.filter((p) => !p[2]);
  return (q: [number, number]) => !!noTongue?.(q) || had.some((p) => Math.hypot(p[0] - q[0], p[1] - q[1]) < JOINT_GAP);
};

/** A small piece of bed on its own (CHUNK_MIN etc.). */
const chunk = (b: Man) => { const v = b.volume(), bb = b.boundingBox(); return v > CHUNK_MIN && v < CHUNK_MAX && bb.max[2] - bb.min[2] > CHUNK_H; };

/** A cut's frame: u along d from p, v across it (+v: the far side, n, d turned left); place: a joint part made in the frame (the cut along x, the far side +y) put at u. */
export function cutFrame(p: [number, number], d: [number, number]) {
  const n: [number, number] = [-d[1], d[0]];
  const phi = deg(Math.atan2(-n[0], n[1]));               // heading of +y in the cut's frame
  const toLocal = (q: [number, number]): [number, number] => [(q[0] - p[0]) * d[0] + (q[1] - p[1]) * d[1], (q[0] - p[0]) * n[0] + (q[1] - p[1]) * n[1]];
  const at = (u: number, v = 0): [number, number] => [p[0] + u * d[0] + v * n[0], p[1] + u * d[1] + v * n[1]];
  const place = (m: Man, u: number) => T(R(m, [0, 0, phi]), [p[0] + u * d[0], p[1] + u * d[1], 0]);
  return { p, d, n, phi, toLocal, at, place };
}
export type CutFrame = ReturnType<typeof cutFrame>;
/** A rail crossing a cut: [u, its heading in the cut's frame, rail type (-1 left, +1 right, as seen crossing to +v)]. */
export type RailCross = [number, number, number];

/**
 * The joint parts, in a cut's frame, for a piece whose underside is at bz:
 * the peg and clip, the axle hole, the rail-end tongues; what
 * each takes away at the cut (both sides) and adds on each side.
 */
export function jointKit(s: Scad, t: Track, bz: number) {
  const cz0 = 0, ch = PLATE_H - cz0;
  const cube = (size: [number, number, number], at: [number, number, number]) => T(s.cube(size), at);
  const couplerSocket = () => T(s.cylinder(ch + 1, 2.1, 1.9, 32), [0, 0, cz0 - 0.5]);
  const couplerNotch = () => T(t.attachPoly(ch + 1), [-4, -0.11, cz0 - 0.5]);
  const couplerPeg = () => s.difference(s.union([T(s.cylinder(ch, 1, 1, 32), [0, 1.8, cz0]), T(s.cylinder(ch, 1.9, 2.1, 32), [0, 0, cz0])]), [T(s.cylinder(ch + 1, 0.8, 0.8, 32), [0, 0, cz0 - 0.5])]);
  const couplerTab = () => s.difference(T(M(s.extrude(s.polygon([[-0.3, 0], [1.7, 1.9], [6.3, 1.9], [8.3, 0]]), ch), [0, 1, 0]), [-4, 0.3, cz0]), [couplerSocket()]);
  // axle (joint 'axle'): a LEGO cross-axle hole across the cut, half the
  // axle's length deep each side (Track axleStuds), in the solid
  // between the underside's hollow and the top of the bed, for an axle to pin
  // the parts together
  const axleHalf = ((t.o.axleStuds ?? 2) * 8) / 2;
  const axleZ = (bz + t.o.studH + 0.2 + PLATE_H) / 2, axleR = AXLE_W / 2 + (t.o.axleFit ?? AXLE_FIT), axleRoom = PLATE_H - (bz + t.o.studH + 0.2), axleFits = axleRoom >= 2 * axleR + 0.4;
  const axleHole = () => {
    return T(R(technicHole(s, t.o.axleFit, 2 * axleHalf + 0.4), [90, 0, 0]), [0, 0, axleZ]);
  };
  /** lean: the other way round, for a rail at a slant the way that binds (track.ts tongueLeans) */
  const cutTongue = (type: number, z0: number, lean = false) => { const m = s.union([
    t.cutTongueEnd(type),
    ...(t.o.cutSupports === false ? [] : [support(s, type < 0 ? T(t.railSupport(3, 3.23 - z0), [-3.3, -3, z0]) : T(t.railSupport(4, 2.08 - z0), [-2.2, -3, z0]))]),
  ]); return lean ? M(m, [1, 0, 0]) : m; };
  /** The coupler a cut gets: cut flat, pinned with axles where they fit, or nothing (never a peg and clip: nothing sticks out); an axle joint where the piece is too thin for the hole, peg and clip. */
  const kindOf = (joint: Joint, flatRails: boolean): Joint => (flatRails ? (axleFits ? 'axle' : 'butt') : joint === 'axle' && !axleFits ? 'lego' : joint);
  /** Rail-end tongues where rails cross it (not cut flat, nor butted). */
  const tongues = (joint: Joint, flatRails: boolean) => joint !== 'butt' && !flatRails;
  /** What a coupler takes away at the cut, both sides. */
  const couplerCut = (k: Joint): Man[] => (k === 'lego' ? [couplerNotch(), couplerSocket()] : k === 'axle' ? [axleHole()] : []);
  /** What it adds on side (+1: the far side, -1: the near). */
  // (on ballast the peg and the clip's tab, at the bed's height, hang out past the cut face over nothing of their own
  // part: held up by breakaway supports, as an end connector's are on ballast (extras.ts couplerSupports), 0.2 short of them)
  const zs = bz - 0.02, pegHeld = bz < -1 && t.o.cutSupports !== false;
  const withSupport = (m: Man, w: number, x: number) => (pegHeld ? s.union([m, support(s, T(t.railSupport(w, -zs - 0.2, false), [x, -1, zs]))]) : m);
  const couplerPart = (k: Joint, side: number): Man | undefined => (k === 'lego' ? (side > 0 ? withSupport(couplerPeg(), 3, -1.5) : R(withSupport(couplerTab(), 8, -4), [0, 0, 180])) : undefined);
  // (in a bed with no ballast under it, hollow underneath as a LEGO plate: solid round the peg's recess and neck, and
  // round the clip's socket, as an end connector's are (underside.ts connectorKeep), less the room of the two studs
  // beside the peg. Only where the spot's midway between four of the baseplate's studs (gridSpots), as an end
  // connector's are. From z 0, the underside: bz is a hair under it where the part has breakaway supports)
  const blockCS = (side: number): CS => (side > 0
    ? s.w.CrossSection.square([2 * BLOCK_HALF, BLOCK_PEG]).translate([-BLOCK_HALF, 0]).subtract(s.w.CrossSection.union([-4, 4].map((x) => s.w.CrossSection.circle(t.c.rowW / 2, 24).translate([x, 4]))))
    : s.w.CrossSection.circle(BLOCK_CLIP, 32).intersect(s.w.CrossSection.square([2 * BLOCK_CLIP, BLOCK_CLIP]).translate([-BLOCK_CLIP, -BLOCK_CLIP])));
  const couplerBlock = (side: number): Man => s.difference(T(s.extrude(blockCS(side), t.o.studH + 0.2 + 0.1), [0, 0, 0]), couplerCut('lego'));
  /** (mm) The height to look for bed at over the hollow underneath; undefined on ballast, which is solid at the peg's height. */
  const overHollow = bz > -1 ? t.o.studH + 0.5 : undefined;
  /** How far a coupler reaches: along the cut either way, and across it to the near side and to the far side (mm). */
  const couplerReach = (k: Joint): [number, number, number] => (k === 'lego' ? [4.5, 2.3, 3] : k === 'axle' ? [axleR + 0.05, axleHalf + 0.3, axleHalf + 0.3] : [0, 0, 0]);
  /** A rail-end tongue joint at a crossing r: what it takes away (both sides), and adds on a side. */
  // (the joint's column down to the bottom: on ballast the tongue's breakaway support stands on the bed, not in the air)
  const tongueCut = (r: RailCross) => R(cube([8, 8, 30 - bz], [-4, -4, Math.min(-1, bz - 1)]), [0, 0, r[1]]);
  const tonguePart = (r: RailCross, side: number) => R(cutTongue(side > 0 ? r[2] : -r[2], Math.min(0, bz) - 0.02, tongueLeans(r[1])), [0, 0, r[1] + (side < 0 ? 180 : 0)]);
  // (the levels an axle hole must be in solid at, and the wall it keeps round it: 1.2 mm, three perimeters)
  // (over and under it as much of that as there's room for: a loose hole on two layers of ballast has a little less)
  const axleWall = 1.2, over = axleR + Math.min(axleWall, axleRoom / 2 - axleR - 0.05), axleLevels = [axleZ, axleZ + over, axleZ - over];
  return { axleFits, axleZ, axleHalf, axleWall, axleLevels, kindOf, tongues, couplerCut, couplerPart, couplerBlock, blockCS, overHollow, couplerReach, tongueCut, tonguePart };
}

/**
 * Rails crossing a cut (frame f), between u lo and hi: where each rail of the
 * routes goes from one side to the other, and has rail there (railStrip: a
 * slice through the rails near the cut; none where a loose blade lies on the bed).
 */
export function railCrossings(s: Scad, routes: Route[], G: number, f: CutFrame, railStrip: CS, lo = -Infinity, hi = Infinity, noTongue?: (q: [number, number]) => boolean): RailCross[] {
  const rails: RailCross[] = [];
  routes.forEach((rt) => {
    const len = routeLength(rt), step = 0.5;
    // (its own rails' offset, mixed gauges)
    for (const o of [-railOffsetOf(rt, G), railOffsetOf(rt, G)]) {
      let prev = f.toLocal(railPoint(rt, 0, o))[1];
      for (let sx = step; sx <= len + 1e-9; sx += step) {
        const v = f.toLocal(railPoint(rt, Math.min(sx, len), o))[1];
        if ((prev < 0) !== (v < 0)) {
          let a = sx - step, b = Math.min(sx, len);
          for (let k = 0; k < 40; k++) { const m = (a + b) / 2; if ((f.toLocal(railPoint(rt, m, o))[1] < 0) === (prev < 0)) a = m; else b = m; }
          const q = railPoint(rt, a, o), h = routePose(rt, a)[2] - f.phi, hn = ((h + 540) % 360) - 180, u = f.toLocal(q)[0];
          // (a route crossing to -y: seen from the far side its rails swap)
          const fwd = Math.abs(hn) <= 90;
          // (rail all along where its tongues go, 4 mm each side: not by a loose blade's heel either, a baseplate edge just past it, say)
          const hr = (routePose(rt, a)[2] * Math.PI) / 180, along = (d: number): [number, number] => [q[0] - d * Math.sin(hr), q[1] + d * Math.cos(hr)];
          if (u >= lo && u <= hi && !noTongue?.(q) && [0, -4.5, 4.5].every((d) => s.w.CrossSection.square([1.2, 1.2], true).translate(along(d)).intersect(railStrip).area() > 0.4)) rails.push([u, fwd ? hn : hn + 180, fwd ? Math.sign(o) : -Math.sign(o)]);
        }
        prev = v;
      }
    }
  });
  return rails;
}

/** Is q on a banked stretch of a route (its bed tilted: no solid round a peg there)? */
const onBank = (routes: Route[], q: [number, number]) => routes.some((rt) => hasRoll(rt) && Math.abs(routeLat(rt, q)) < sleeperLenOf(rt, 64) / 2 && Math.abs(routeRoll(rt, routeSOf(rt, q))) > 1e-9);
/**
 * Is there room for a peg's block and its clip's at u along the cut f: bed over the hollow all over both (roof: a slice
 * through it there), and nothing standing on the bed across the cut (over: a slice through its studs). A stud there, on
 * a sleeper that isn't square to the cut, goes whole to one part, the cut round it: through the peg's recess or its clip.
 */
const blockFits = (s: Scad, kit: ReturnType<typeof jointKit>, f: CutFrame, u: number, roof: CS, over?: CS) => [1, -1].every((side) => {
  const b = kit.blockCS(side).rotate(f.phi).translate(f.at(u));
  return b.subtract(roof).area() < 0.05;
}) && (!over || s.w.CrossSection.square([2 * BLOCK_HALF, 3], true).rotate(f.phi).translate(f.at(u)).intersect(over).area() < 0.01);

/** Is there floor (cross-section fl) all over the square of half-side r round q? */
/** (mm) Half a rail-end tongue joint's width along the cut. */
const TONGUE_HALF = 4;
/** (mm) How far a comb cut's fingers reach either side of its line. */
const COMB_REACH = 8;
export const floorAt = (s: Scad, fl: CS, q: [number, number], r: number) => s.w.CrossSection.square([2 * r, 2 * r], true).translate(q).intersect(fl).area() > 4 * r * r * 0.95;

/**
 * Where couplers go along a cut, from u lo to hi in 0.5 mm steps (or step): on each
 * stretch where ok(u), up to 3, from its middle out, at least 16 mm apart.
 */
export function pickSpots(lo: number, hi: number, ok: (u: number) => boolean, step = 0.5): number[] {
  const out: number[] = [];
  let run: number[] = [];
  const flush = () => {
    if (!run.length) return;
    const mid = (run[0] + run[run.length - 1]) / 2, got: number[] = [];
    for (const u of [...run].sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid)))
      if (got.length < 3 && got.every((g2) => Math.abs(g2 - u) >= COUPLER_GAP)) got.push(u);
    out.push(...got); run = [];
  };
  for (let u = lo; u <= hi; u += step) { if (ok(u)) run.push(u); else flush(); }
  flush();
  return out;
}

/**
 * Where a peg and clip can go along a cut (frame f, from u lo to hi) in a bed that's hollow underneath: midway between
 * four of the baseplate's studs, a stud apart, so the solid round them (jointKit couplerBlock) is clear of every stud, as
 * an end connector's is. None on a cut that isn't between two rows of studs. ok: what else a spot must be.
 */
function gridSpots(t: Track, f: CutFrame, lo: number, hi: number, ok: (u: number) => boolean): number[] {
  const grid = t.o.studGrid;
  if (!grid) return [];
  const a = worldToPose(grid, f.p), b = worldToPose(grid, f.at(STUD)), k = Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]) ? 0 : 1;
  const off = (v: number) => Math.abs(v - Math.round(v / STUD) * STUD);
  if (Math.abs(b[1 - k] - a[1 - k]) > 0.01 || off(a[1 - k]) > 0.05) return [];
  // (the first of them at or past lo)
  const u0 = -a[k] * Math.sign(b[k] - a[k]);
  return pickSpots(u0 + Math.ceil((lo - u0) / STUD) * STUD, hi, ok, STUD);
}

/**
 * Where axles go along a cut (Aaron: at least two across every split, as
 * far apart as they'll go, for the firmest hold): of the spots where ok(u),
 * between each pair of breaks (where other cuts cross this one: each stretch
 * between them joins a different pair of parts), the two furthest apart,
 * then more in the widest gaps while a gap's over 80 mm (10 studs).
 */
export function spreadSpots(lo: number, hi: number, ok: (u: number) => boolean, breaks: number[] = [], clearOfBreak = 4): number[] {
  const out: number[] = [], bs = [lo - 1, ...breaks.filter((b) => b > lo && b < hi).sort((a, b) => a - b), hi + 1];
  for (let k = 0; k + 1 < bs.length; k++) {
    const cand: number[] = [];
    for (let u = k === 0 ? lo : bs[k] + clearOfBreak; u <= (k + 2 === bs.length ? hi : bs[k + 1] - clearOfBreak) + 1e-9; u += 0.5) if (ok(u)) cand.push(u);
    if (!cand.length) continue;
    const got = cand.length > 1 && cand[cand.length - 1] - cand[0] >= 8 ? [cand[0], cand[cand.length - 1]] : [cand[Math.floor(cand.length / 2)]];
    for (;;) {
      got.sort((a, b) => a - b);
      let gi = -1, gw = AXLE_GAP;
      for (let i = 0; i + 1 < got.length; i++) if (got[i + 1] - got[i] > gw) { gw = got[i + 1] - got[i]; gi = i; }
      if (gi < 0 || got.length >= MAX_AXLES) break;
      const mid = (got[gi] + got[gi + 1]) / 2, best = cand.filter((u) => u - got[gi] >= COUPLER_GAP && got[gi + 1] - u >= COUPLER_GAP).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0];
      if (best === undefined) break;
      got.push(best);
    }
    out.push(...got);
  }
  return out;
}

/**
 * Cut body along the lines into cells (each the part of the piece between
 * neighbouring lines), joints added. routes: the piece's routes (for the
 * rails and the bed), in the same frame as body.
 */
/**
 * Which rails crossing a cut get tongues: every one, or (t.o.tongueMaxAngle, as plate-style large switches are split)
 * only those crossing it within that angle of square; a rail crossing it slantwise (a branch's) is cut flat, held in
 * line by the others' tongues and the bed's joint.
 */
const tongueOk = (t: Track) => (r: RailCross) => t.o.tongueMaxAngle === undefined || Math.abs(r[1]) <= t.o.tongueMaxAngle;

/** flatRails: cut flat: the rails straight across with no tongues, and no peg and clip (nothing sticks out, nothing to support). */
/** noTongue: where no rail-end tongue may go (beside loose blades: a set of points' stretch), the rail cut plain there. */
/** holes: where it puts axle holes, to keep later cuts clear of ([x, y, r] along each). */
/** taken: where the cuts of this piece so far put rail-end tongue joints (none here within JOINT_GAP of one); this cut's are added. */
/** tails: ends of tracks inside the piece no line cuts off: a line that crosses such a track within TAIL of its end leaves its rails and its end connector whole, on the part they come from, where that still fits the bed (fits). */
export function cutPiece(s: Scad, t: Track, body: Man, routes: Route[], lines: CutLine[], joint: Joint = 'lego', flatRails = false, noTongue0?: (q: [number, number]) => boolean, holes?: [number, number, number][], fits?: (m: Man) => boolean, taken?: JointAt[], tails: TrackEnd[] = []): Man[] {
  if (!lines.length) return [body];
  const noTongue = jointsNear(noTongue0, taken);
  const G = t.c.railOffset, half = t.c.sleeperLen / 2;
  const kit = jointKit(s, t, body.boundingBox().min[2]), tongued = tongueOk(t);

  // where the piece has floor (a slice through its bed), for the couplers
  const floor = body.slice(1.0), roof = kit.overHollow === undefined || !t.o.studGrid ? undefined : body.slice(kit.overHollow), over = roof && body.slice(STUD_LOOK);
  // (and where it has rail: none where a loose blade lies on the bed, so no rail-end tongue there)
  const railSl = body.slice(PLATE_H + 4.5);
  // (an axle hole all in solid, at its height: it may pass under a rail, inside the bed)
  // (an axle hole all in solid with a wall round it: at its height, and above and below it by its half-height and a
  // wall more, so it's clear of the ballast's steps (and the hollow underneath) and doesn't break out of them or leave
  // a skin too thin to print over it)
  const axleSls = kit.axleFits ? kit.axleLevels.map((z) => body.slice(z)) : undefined;
  const fb = body.boundingBox(), reachAll = Math.hypot(fb.max[0] - fb.min[0], fb.max[1] - fb.min[1]) + Math.hypot(fb.min[0], fb.min[1]) + Math.hypot(fb.max[0], fb.max[1]);
  // ---- each line's frame, rail crossings and coupler spots ----
  const frames = lines.map((L) => {
    const f = cutFrame(L.p, L.d);
    // rails crossing the line (a comb cut has no rail joints: the rails run along it, or are cut plain where one crosses)
    const band = s.w.CrossSection.square([2 * reachAll, 14], true).rotate(deg(Math.atan2(L.d[1], L.d[0]))).translate(L.p);
    const rails = L.comb ? [] : railCrossings(s, routes, G, f, railSl.intersect(band), -Infinity, Infinity, noTongue);
    // coupler spots: on the bed along the line, 9 clear of every rail, at least 16 apart, up to 3 per stretch of bed
    // (on the bed, and with floor all round the peg on both sides of the cut)
    // (the floor near the line only: testing spots against the whole piece's
    // floor took minutes on a big layout)
    // (and each spot against the strip near it only: clipNear)
    const strip = floor.intersect(band), nearStrip = clipNear(s.w, strip, 4);
    const onTrack = (u: number) => { const q = f.at(u); return routes.some((rt) => Math.abs(routeLat(rt, q)) <= sleeperLenOf(rt, 2 * half) / 2 - 5); };
    const onBed = (u: number) => {
      const a = f.at(u, 2.5), b = f.at(u, -2.5);
      return onTrack(u) && floorAt(s, nearStrip(a), a, 2.5) && floorAt(s, nearStrip(b), b, 2.5);
    };
    // (along the whole of the piece the line crosses: by the rails crossing it missed a cut that runs along between tracks, crossing none)
    const ends = [[fb.min[0], fb.min[1]], [fb.max[0], fb.min[1]], [fb.min[0], fb.max[1]], [fb.max[0], fb.max[1]]].map(([x, y]) => (x - L.p[0]) * L.d[0] + (y - L.p[1]) * L.d[1]);
    const us = rails.map((r) => r[0]), lo = L.span ? L.span[0] : Math.min(...us, ...ends) - 1, hi = L.span ? L.span[1] : Math.max(...us, ...ends) + 1;
    // (no couplers on a comb; a flat cut's are axle holes, nothing sticking out, where the bed's thick enough for one)
    const kind = kit.kindOf(L.joint ?? joint, flatRails);
    const W2 = kit.axleWall, axleOk = (u: number) => { const [a, n0, n1] = kit.couplerReach('axle'), b = s.polygon([f.at(u - a - W2, -n0 - W2), f.at(u + a + W2, -n0 - W2), f.at(u + a + W2, n1 + W2), f.at(u - a - W2, n1 + W2)]); if (!axleSls!.every((sl) => b.intersect(sl).area() > b.area() * 0.99)) return false;
      // (and the axle (across this cut, n0 to n1 either side) clear of every other cut, parallel ones too: none cutting through it)
      const e0 = f.at(u, -n0 - W2), e1 = f.at(u, n1 + W2), sd = (L2: CutLine, q: [number, number]) => (q[0] - L2.p[0]) * -L2.d[1] + (q[1] - L2.p[1]) * L2.d[0];
      return lines.every((L2) => L2 === L || (Math.sign(sd(L2, e0)) === Math.sign(sd(L2, e1)) && Math.min(Math.abs(sd(L2, e0)), Math.abs(sd(L2, e1))) > a + W2)); };
    // (where the other cuts cross this one: its stretches between them join different parts; an axle kept its
    // length and a bit clear of them, or it'd run into the axles across the other cut (and out of its face))
    const breaks = lines.flatMap((L2) => { const cr = L.d[0] * L2.d[1] - L.d[1] * L2.d[0]; return L2 === L || Math.abs(cr) < 1e-9 ? [] : [((L2.p[0] - L.p[0]) * L2.d[1] - (L2.p[1] - L.p[1]) * L2.d[0]) / cr]; });
    // (and where a comb cut crosses this one, its fingers reach 8 mm along this cut each way, part of the cell across the
    // comb: a coupler there would be half in a finger. In a big layout built in blocks the finger is the next block's,
    // which knows only its own stretch of this cut's couplers: it had no peg there, and the clip's jaw stood in it)
    const combs = lines.flatMap((L2) => { const cr = L.d[0] * L2.d[1] - L.d[1] * L2.d[0]; return L2 === L || !L2.comb || Math.abs(cr) < 1e-9 ? [] : [((L2.p[0] - L.p[0]) * L2.d[1] - (L2.p[1] - L.p[1]) * L2.d[0]) / cr]; });
    // (and a peg clear of where another cut crosses this one: half of it would be on either part)
    const crossed = breaks.filter((c) => lines.some((L2) => { if (L2 === L) return false; const q = f.at(c), n2 = Math.abs((q[0] - L2.p[0]) * -L2.d[1] + (q[1] - L2.p[1]) * L2.d[0]), u2 = (q[0] - L2.p[0]) * L2.d[0] + (q[1] - L2.p[1]) * L2.d[1]; return n2 < 1e-6 && (!L2.span || (u2 >= L2.span[0] - 1 && u2 <= L2.span[1] + 1)); }));
    const offCuts = (u: number) => crossed.every((c) => Math.abs(u - c) >= kit.couplerReach(kind)[0] + 0.5);
    const offCombs = (u: number) => combs.every((c) => Math.abs(u - c) >= COMB_REACH + kit.couplerReach(kind)[0] + 0.5);
    const couplers = L.comb || kind === 'butt' ? [] : kind === 'axle'
      // (an axle anywhere there's solid all along it: in the ballast between tracks too, not only by a track)
      // (and 9 mm clear of the rails crossing the cut: their tongue joints' columns go down through the bed there)
      ? spreadSpots(lo, hi, (u) => us.every((r) => Math.abs(u - r) >= RAIL_CLEAR) && floorAt(s, strip, f.at(u, 2.5), 2.5) && floorAt(s, strip, f.at(u, -2.5), 2.5) && axleOk(u) && offCombs(u), breaks, kit.couplerReach('axle')[0] + kit.couplerReach('axle')[1] + 2)
      : pickSpots(lo, hi, (u) => onBed(u) && offCombs(u) && offCuts(u) && us.every((r) => Math.abs(u - r) >= RAIL_CLEAR));
    // (and in a bed hollow underneath, where there was no floor for one: between the baseplate's studs, solid round it)
    const blocks: number[] = [];
    if (kind === 'lego' && !L.comb && roof) {
      // (the studs not looked at on a block's edge (span): the blocks either side don't always stand the same ones by it, and one had its
      // peg where the other had no clip)
      const nearRoof = clipNear(s.w, roof.intersect(band), 8), nearOver = clipNear(s.w, over!.intersect(band), 8);
      blocks.push(...gridSpots(t, f, lo, hi, (u) => onTrack(u) && !onBank(routes, f.at(u)) && offCombs(u) && offCuts(u) && us.every((r) => Math.abs(u - r) >= BLOCK_RAIL_CLEAR) && couplers.every((c) => Math.abs(c - u) >= COUPLER_GAP) && blockFits(s, kit, f, u, nearRoof(f.at(u)), L.span ? undefined : nearOver(f.at(u)))));
      couplers.push(...blocks);
    }
    if (holes && kind === 'axle') for (const u of couplers) for (let o = -kit.axleHalf; o <= kit.axleHalf + 1e-9; o += 4) holes.push([...f.at(u, o), 4]);
    return { L, ...f, rails, couplers, blocks, kind, tongues: kit.tongues(L.joint ?? joint, flatRails) };
  });

  if (taken) for (const f of frames) if (f.tongues) for (const r of f.rails.filter(tongued)) taken.push(f.at(r[0]));
  if (taken) for (const f of frames) for (const u of f.blocks) taken.push([...f.at(u), 'peg']);
  // material removed at every cut: the rails round each joint, the notches and sockets on the far side (taken off each
  // part once it's cut, only those near it: taken off the whole piece first, a big piece's one boolean took minutes)
  const removals = frames.flatMap((f) => [
    ...(f.tongues ? f.rails.filter(tongued).map((r) => ({ f, u: r[0], w: TONGUE_HALF, m: f.place(kit.tongueCut(r), r[0]) })) : []),
    ...f.couplers.flatMap((u) => kit.couplerCut(f.kind).map((m) => ({ f, u, w: kit.couplerReach(f.kind)[0], m: f.place(m, u) }))),
  ]).map((q) => ({ ...q, bb: q.m.boundingBox() }));

  // the cells, each the piece within one region the lines cut the plane into (convex: each the box round it clipped
  // by one side of every line), each from the whole piece at once. (A line at a time, each cut made from the last one's
  // parts: on a big piece the second cut, and any copy of a part, took many minutes.) Each cell keeps its outline (p),
  // to find its neighbours.
  type Poly = [number, number][];
  const big2 = 50;
  let regions: Poly[] = [[[fb.min[0] - big2, fb.min[1] - big2], [fb.max[0] + big2, fb.min[1] - big2], [fb.max[0] + big2, fb.max[1] + big2], [fb.min[0] - big2, fb.max[1] + big2]]];
  const clip = (poly: Poly, n: [number, number], c: number, sgn: number): Poly => {
    const out: Poly = [], v = (q: [number, number]) => sgn * (n[0] * q[0] + n[1] * q[1] - c);
    poly.forEach((q, k) => {
      const r = poly[(k + 1) % poly.length], a2 = v(q), b2 = v(r);
      if (a2 >= 0) out.push(q);
      if ((a2 >= 0) !== (b2 >= 0)) { const t2 = a2 / (a2 - b2); out.push([q[0] + (r[0] - q[0]) * t2, q[1] + (r[1] - q[1]) * t2]); }
    });
    return out;
  };
  const area2 = (p: Poly) => Math.abs(p.reduce((t2, q, k) => { const r = p[(k + 1) % p.length]; return t2 + q[0] * r[1] - r[0] * q[1]; }, 0) / 2);
  for (const f of frames) {
    if (f.L.comb) continue;
    const n: [number, number] = [f.n[0], f.n[1]], c = f.n[0] * f.L.p[0] + f.n[1] * f.L.p[1];
    regions = regions.flatMap((p) => [clip(p, n, c, 1), clip(p, n, c, -1)].filter((q) => q.length >= 3 && area2(q) > 1));
  }
  const prism = (p: CS) => T(s.extrude(p, 1000), [0, 0, -500]);
  const cellOf = (p: CS) => { const m2 = s.intersection(body, prism(p)); return m2.volume() > 1e-6 ? flat(s.w, m2) : undefined; };
  type Cell = { p: CS; m: Man };
  const keep = (r: { p: CS; m?: Man }): r is Cell => !!r.m;
  let cellsR = regions.map((q) => { const p = s.polygon(q); return { p, m: cellOf(p) }; }).filter(keep);
  // then each comb cut through the cells it crosses: the far side's fingers, 16 mm wide and reaching 8 mm either
  // side of the line, their faces on the stud grid (the line's point is on it); 0.1 mm clear
  for (const f of frames) {
    if (!f.L.comb) continue;
    const reachU = Math.max(...[fb.min[0], fb.max[0]].flatMap((x) => [fb.min[1], fb.max[1]].map((y) => Math.hypot(x - f.L.p[0], y - f.L.p[1])))) + 32;
    const u0 = -Math.ceil(reachU / 16) * 16, pts: Poly = [[u0, 2000]];
    for (let u = u0, k = Math.round(u0 / 16); u < -u0; u += 16, k++) { const y = ((k % 2) + 2) % 2 === 0 ? 8 : -8; pts.push([u, y], [u + 16, y]); }
    pts.push([-u0, 2000]);
    const far = (grow: number) => s.polygon(pts).offset(grow, 'Miter', 10).rotate(f.phi).translate(f.L.p);
    const far0 = far(0), far1 = far(0.1);
    cellsR = cellsR.flatMap((r) => {
      const a = r.p.intersect(far0), b = r.p.subtract(far1);
      if (a.area() <= 1 || b.area() <= 1) return [r];
      return [{ p: a, m: cellOf(a) }, { p: b, m: cellOf(b) }].filter(keep);
    });
  }
  // (tails: from where the line crosses the track to its end, its two rails' feet and its connector, are the cell's across
  // the line, and the plan there its too, so no joint's put there. What else reaches in between, another track's
  // sleepers, stays where it is)
  if (fits) for (const { rt, at } of tails) {
    const L = routeLength(rt), n = Math.ceil(TAIL), g = railOffsetOf(rt, G), hw = sleeperLenOf(rt, 2 * half) / 2, sAt = (d: number) => (at === 0 ? d : L - d), pt = (d: number, o = 0) => railPoint(rt, sAt(d), o) as [number, number];
    if (L < TAIL + STUD) continue;
    for (const f of frames) {
      if (f.L.comb) continue;
      // (each rail's own crossing, and the furthest of them from the end)
      const cross = [-g, g].map((o) => { const v = (d: number) => f.toLocal(pt(d, o))[1]; for (let k = 1; k <= n; k++) if ((v(k - 1) < 0) !== (v(k) < 0)) return k; return undefined; });
      if (cross.some((k) => k === undefined)) continue;
      const d1 = Math.max(cross[0]!, cross[1]!) + 1, m = Math.ceil(d1 / 4), side = (o: number) => Array.from({ length: m + 1 }, (_, k) => pt((d1 * k) / m, o)), q0 = pt(d1 + 1), into = cellsR.find((c) => c.p.intersect(s.w.CrossSection.square([0.02, 0.02], true).translate(q0)).area() > 2e-4);
      if (!into) continue;
      const P = routePose(rt, sAt(0)), out = at === 0 ? -1 : 1, box = s.w.CrossSection.square([2 * hw + 0.2, STUD + 5]).translate([-hw - 0.1, out < 0 ? -5 : -STUD]).rotate(P[2]).translate([P[0], P[1]]);
      const zone = s.w.CrossSection.union([box, ...[-g, g].map((o) => s.polygon([...side(o - TONGUE_HALF - 0.2), ...side(o + TONGUE_HALF + 0.2).reverse()]))]);
      const from = cellsR.filter((c) => c !== into && c.p.intersect(zone).area() > 1);
      const m2 = flat(s.w, s.union([into.m, ...from.map((c) => s.intersection(c.m, prism(zone)))]));
      if (!from.length || !fits(m2)) continue;
      for (const c of from) { c.m = flat(s.w, s.difference(c.m, [prism(zone)])); c.p = c.p.subtract(zone); }
      into.m = m2; into.p = into.p.add(zone);
    }
  }
  // (a cell under 2000 mm3, a corner the lines just clip (where two meet by the track's edge, a stud or two of bed),
  // or with a small piece of bed on its own in it: kept with the cell beside it across one line, if that still fits
  // the bed (fits). Cut off, it was dropped and left a notch, or went in with the next part as if a loose support)
  const small = (m2: Man) => m2.volume() <= SMALL_CELL || (m2.volume() < LOOK_CLOSER && (() => { const bs = m2.decompose(); return bs.length > 1 && bs.some(chunk); })());
  // (each small cell tried once since the last merge: one that can't be merged goes to the end)
  const tried = new Set<Cell>();
  for (;;) {
    const k = cellsR.findIndex((r) => !tried.has(r) && small(r.m));
    if (k < 0) break;
    // (its neighbours: the cells sharing a stretch of edge with it, the one it shares most with first)
    const shared = (p: CS, q: CS) => p.offset(0.5, 'Miter', 4).intersect(q).area();
    const nb = cellsR.map((r, j) => ({ j, a: j === k ? 0 : shared(cellsR[k].p, r.p) })).filter((x) => x.a > 1).sort((x, y) => y.a - x.a);
    let merged = false;
    for (const { j } of nb) {
      const m2 = flat(s.w, s.union([cellsR[k].m, cellsR[j].m]));
      if (fits && !fits(m2)) continue;
      const u = s.w.CrossSection.union([cellsR[k].p, cellsR[j].p]);
      cellsR = cellsR.filter((_, i) => i !== k && i !== j).concat([{ p: u, m: m2 }]);
      merged = true;
      tried.clear();
      break;
    }
    if (!merged) { const kept = cellsR[k]; tried.add(kept); cellsR = cellsR.filter((_, i) => i !== k).concat([kept]); }
  }
  // The two parts a joint (at u along the cut f, w either way) is between: the one on each side of the cut there, found by
  // the parts' own outlines (a small cell kept with the one beside it reaches over a cut). None where it's one part both
  // sides, or where another cut ends the part within the joint's width: half of it would be on a third part, which knows
  // nothing of it (a straight along a baseplate's edge, on ballast, had a peg on the corner where four parts meet, 38 mm3 of
  // it in the wrong one): the rail's cut plain there
  const inside = (p: CS, q: [number, number]) => p.intersect(s.w.CrossSection.square([0.02, 0.02], true).translate(q)).area() > 2e-4;
  const memo = new Map<string, [Cell, Cell] | undefined>();
  const between = (f: typeof frames[number], u: number, w: number): [Cell, Cell] | undefined => {
    const key = `${frames.indexOf(f)}:${u}:${w}`;
    if (memo.has(key)) return memo.get(key);
    const far = f.L.comb ? 9 : 0.5, at = (sd: number) => { const c = cellsR.find((r) => inside(r.p, f.at(u, sd * far))); return c && [-w, w].every((d) => inside(c.p, f.at(u + d, sd * far))) ? c : undefined; };
    const a = at(1), b = at(-1), got = a && b && a !== b ? [a, b] as [Cell, Cell] : undefined;
    memo.set(key, got);
    return got;
  };
  const parts = cellsR.map((r) => {
    const m = r.m, bb = m.boundingBox(), near = removals.filter(({ f, u, w, bb: q }) => !!between(f, u, w) && q.min[0] <= bb.max[0] && q.max[0] >= bb.min[0] && q.min[1] <= bb.max[1] && q.max[1] >= bb.min[1]).map(({ m: q }) => q);
    return near.length ? s.difference(m, near) : m;
  });
  // (the rail tops: a nub at a cut's edge is taken off down to the flangeways' floor, the rail left running through
  // under it as it does along the flangeways either side)
  const straight = frames.filter((f) => !f.L.comb);
  // (at a cut's edge: its box reaches the line)
  const nubless = (cell: Man) => !straight.length ? cell : railNubsOff(s, cell, t.o.flangewayDepth, (cs) => straight.some((f) => { const vs = cs.map((p) => f.toLocal(p)[1]); return Math.min(...vs.map(Math.abs)) < 0.3 || Math.min(...vs) * Math.max(...vs) < 0; }));
  const cells: Man[] = [];
  parts.forEach((cell0, n) => {
    const cell = nubless(cell0), mine = cellsR[n];
    // (its joints: those it's one of the two parts of, on its side)
    const joints: Man[] = [];
    for (const f of frames) {
      const sideAt = (u: number, w: number) => { const two = between(f, u, w); return two ? (two[0] === mine ? 1 : two[1] === mine ? -1 : 0) : 0; };
      if (f.tongues) for (const r of f.rails.filter(tongued)) { const side = sideAt(r[0], TONGUE_HALF); if (side) joints.push(f.place(kit.tonguePart(r, side), r[0])); }
      for (const u of f.couplers) {
        const side = sideAt(u, kit.couplerReach(f.kind)[0]), part = side ? kit.couplerPart(f.kind, side) : undefined;
        if (part) joints.push(f.place(part, u));
        if (side && f.blocks.includes(u)) joints.push(f.place(kit.couplerBlock(side), u));
      }
    }
    // (and nothing loose: bits under a few mm3 a cut left over)
    cells.push(tidy(s, joints.length ? s.union([cell, ...joints]) : cell));
  });
  return cells;
}

/** A part with nothing loose: the bits under a few mm3 a cut left over dropped. */
/**
 * A part with the nubs of rail head a cut left at its edge taken off (NUB_AREA): each down to the flangeways' floor, the
 * rail left running through under it as it does along the flangeways either side. atCut: whether a nub (its box's
 * corners, mm) is at a cut's edge. (cutPiece's straight cuts, and pathsplit.ts's stepped ones: a fit-to-bed path
 * through a double slip's obtuse crossing, just past its frog, left one on the X yard's track 5, 2026-11-20.)
 */
export function railNubsOff(s: Scad, cell: Man, flangewayDepth: number | undefined, atCut: (corners: [number, number][]) => boolean): Man {
  const railTop = PLATE_H + 6.4, zHead = railTop - 0.5, zFloor = railTop - (flangewayDepth ?? 3);
  if (cell.boundingBox().max[2] < zHead) return cell;
  const nubs = cell.slice(zHead).decompose().filter((q) => {
    if (q.area() >= NUB_AREA || q.area() < 0.01) return false;
    const b = q.bounds();
    return atCut([[b.min[0], b.min[1]], [b.max[0], b.min[1]], [b.min[0], b.max[1]], [b.max[0], b.max[1]]]);
  });
  return nubs.length ? s.difference(cell, nubs.map((q) => T(s.extrude(q.offset(0.05, 'Miter', 4), railTop + 2 - zFloor), [0, 0, zFloor]))) : cell;
}

export function tidy(s: Scad, whole: Man): Man {
  // (on a flat copy: kernel.ts flat. It and the bits not kept let go at once: a big piece's cells each held a copy and
  // its bits till the whole cut was done, the most the kernel's memory reached on a crossover)
  const f = flat(s.w, whole), bits = f.decompose();
  f.delete();
  if (bits.length < 2) { for (const m of bits) m.delete(); return whole; }
  const kept = bits.filter((m) => m.volume() > 5);
  for (const m of bits) if (!kept.includes(m)) m.delete();
  return s.union(kept);
}

/** A straight run of a stepped cut: from p along unit d for len mm. */
export interface Run { p: [number, number]; d: [number, number]; len: number }

/**
 * The joints of a stepped cut that can go together at once. A peg goes into its clip one way only, square to its run of
 * the cut, and (on ballast) neither up nor down, the bed under it being solid; and a rail-end tongue, its foot down in
 * the bed, comes out of the next part's no way but its own run's either. So with pegs on the cut and joints on runs that
 * face different ways (n: each run's, to the far side) the two parts couldn't be pushed together at all: they go
 * together the way that keeps the most joints, the pegs that face another way left out and the rails there cut plain, as
 * one too near a turn is. Every joint kept where they all face one way, or there are no pegs.
 */
function oneWay<J extends { k: number; tongue: boolean }>(joints: J[], n: [number, number][]): J[] {
  const pegs = joints.filter((j) => !j.tongue), facing = (k: number) => joints.filter((j) => n[j.k][0] * n[k][0] + n[j.k][1] * n[k][1] > 0.99);
  return pegs.length ? pegs.map((p) => facing(p.k)).reduce((best, w) => (w.length > best.length ? w : best)) : joints;
}

/**
 * Joints along a stepped cut (pathsplit.ts): each straight run of the path
 * joined as a straight cut there would be, where there's room: couplers on
 * the bed with floor all round them, clear of the run's ends and of the
 * other runs, 9 mm clear of every rail and 16 mm of each other; rail-end
 * tongues where a rail crosses a run clear of its ends (else that rail is
 * cut plain). Side +1: left of the runs (d turned left). Returns what to
 * take away from body before it's split, and what each side gets.
 */
export function pathJoints(s: Scad, t: Track, body: Man, routes: Route[], runs: Run[], joint: Joint, flatRails: boolean, noTongue0?: (q: [number, number]) => boolean, taken?: JointAt[]) {
  // (taken: the joints the cuts of this piece so far made, as cutPiece's; this cut's own are returned (tongueAt))
  const noTongue = jointsNear(noTongue0, taken), tongueAt: JointAt[] = [];
  const G = t.c.railOffset, half = t.c.sleeperLen / 2;
  const kit = jointKit(s, t, body.boundingBox().min[2]);
  const kind = kit.kindOf(joint, flatRails), tongues = kit.tongues(joint, flatRails), [ra, rn0, rn1] = kit.couplerReach(kind);
  const floor = body.slice(1.0), railSl = body.slice(PLATE_H + 4.5), roof = kind !== 'lego' || kit.overHollow === undefined || !t.o.studGrid ? undefined : body.slice(kit.overHollow), over = roof && body.slice(STUD_LOOK);
  // (an axle hole all in solid, at its height: not into a hollow, a pocket, or another cut's hole)
  const solids = kind === 'axle' ? kit.axleLevels.map((z) => body.slice(z)) : [floor], wall = kind === 'axle' ? kit.axleWall : 1;
  const fs = runs.map((r) => ({ ...cutFrame(r.p, r.d), len: r.len }));
  // (each run as points a mm apart, to keep the joints clear of the other runs)
  const pts = fs.map((f) => Array.from({ length: Math.ceil(f.len) + 1 }, (_, k) => f.at(Math.min(k, f.len))));
  /** A joint's box at u on run k (a mm along it either way, n0 to the near side, n1 to the far): within the run, clear of its ends and the other runs by a mm and a half. */
  const clear = (k: number, u: number, a: number, n0: number, n1: number) => u - a >= 1.5 && u + a <= fs[k].len - 1.5
    && pts.every((ps, j) => j === k || ps.every((q) => { const [lu, lv] = fs[k].toLocal(q); return Math.abs(lu - u) > a + 1.5 || lv < -n0 - 1.5 || lv > n1 + 1.5; }));
  const box = (k: number, u: number, a: number, n0: number, n1: number) => s.polygon([fs[k].at(u - a, -n0), fs[k].at(u + a, -n0), fs[k].at(u + a, n1), fs[k].at(u - a, n1)]);
  // (each against the outline near it only: clipNear; a box reaches at most hypot(a, max(n0, n1)) from its spot)
  const near = new Map<CS, (q: [number, number]) => CS>(), nearOf = (cs: CS) => { let f = near.get(cs); if (!f) { f = clipNear(s.w, cs, 24); near.set(cs, f); } return f; };
  const filled = (cs: CS, k: number, u: number, a: number, n0: number, n1: number) => {
    const b = box(k, u, a, n0, n1), q = fs[k].at(u);
    return b.intersect(Math.hypot(a, Math.max(n0, n1)) < 23 ? nearOf(cs)(q) : cs).area() > b.area() * 0.99;
  };
  // (every joint along the cut: the run it's on, what it takes away and what each side gets)
  const joints: { k: number; q: [number, number]; cut: Man[]; far: Man[]; near: Man[]; tongue: boolean; block?: boolean }[] = [];
  // the rails crossing each run (where they have rail: none under a loose blade)
  const rails = fs.map((f) => {
    const band = s.polygon([f.at(-10, -7), f.at(f.len + 10, -7), f.at(f.len + 10, 7), f.at(-10, 7)]);
    return railCrossings(s, routes, G, f, railSl.intersect(band), 0, f.len, noTongue);
  });
  const railPts = rails.flatMap((rs, k) => rs.map((r) => ({ r, q: fs[k].at(r[0]) })));
  if (tongues) rails.forEach((rs, k) => {
    for (const r of rs.filter(tongueOk(t))) {
      // (the joint's 8 mm square, turned to the rail: how far it reaches along the run and across it)
      const h = (r[1] * Math.PI) / 180, e = 4 * (Math.abs(Math.cos(h)) + Math.abs(Math.sin(h)));
      // (too near a turn, or another rail's joint (where rails meet at a crossing): the rail cut plain)
      const q = fs[k].at(r[0]);
      // (another rail's, even at the very same spot: two rails meeting on the cut itself, down a wye's or a crossing's
      // middle, each got a tongue there, one through the other and in both parts)
      if (!clear(k, r[0], e, e, e) || railPts.some((p) => p.r !== r && Math.hypot(p.q[0] - q[0], p.q[1] - q[1]) < 12)) continue;
      const far = fs[k].place(kit.tonguePart(r, 1), r[0]), near = fs[k].place(kit.tonguePart(r, -1), r[0]);
      joints.push({ k, q, cut: [fs[k].place(kit.tongueCut(r), r[0])], far: [far], near: [near], tongue: true });
    }
  });
  const got: [number, number][] = [];
  const holes: [number, number, number][] = [];
  const place = (k: number, u: number, block = false) => {
    const q = fs[k].at(u);
    got.push(q);
    if (kind === 'axle') for (let o = -kit.axleHalf; o <= kit.axleHalf + 1e-9; o += 4) holes.push([...fs[k].at(u, o), 4]);
    const part = (side: number) => { const m = kit.couplerPart(kind, side); return m ? [fs[k].place(m, u), ...(block ? [fs[k].place(kit.couplerBlock(side), u)] : [])] : []; };
    joints.push({ k, q, cut: kit.couplerCut(kind).map((m) => fs[k].place(m, u)), far: part(1), near: part(-1), tongue: false, block });
  };
  if (kind === 'axle') {
    // (axles as far apart as they'll go over the whole cut: the two furthest apart, then each next the furthest from those taken, while 64 mm clear)
    const cand: [number, number, [number, number]][] = [];
    fs.forEach((f, k) => {
      // (anywhere there's solid all along it: in the ballast between tracks too, not only by a track)
      const ok = (u: number) => clear(k, u, ra, rn0, rn1) && railPts.every(({ q: p }) => Math.hypot(p[0] - f.at(u)[0], p[1] - f.at(u)[1]) >= RAIL_CLEAR)
        && floorAt(s, floor, f.at(u, 2.5), 2.5) && floorAt(s, floor, f.at(u, -2.5), 2.5) && solids.every((sl) => filled(sl, k, u, ra + wall, rn0 + wall, rn1 + wall));
      for (let u = 0; u <= f.len + 1e-9; u += 1) if (ok(u)) cand.push([k, u, f.at(u)]);
    });
    const dist = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const taken: typeof cand = [];
    if (cand.length) {
      let best: [number, number] = [0, 0], bd = -1;
      for (let i = 0; i < cand.length; i++) for (let j = i + 1; j < cand.length; j++) { const dd = dist(cand[i][2], cand[j][2]); if (dd > bd) { bd = dd; best = [i, j]; } }
      taken.push(cand[best[0]]); if (bd >= 8) taken.push(cand[best[1]]);
      while (taken.length < MAX_AXLES) {
        let pick = -1, pd = AXLE_GAP_PATH;
        cand.forEach((c, i) => { const dd = Math.min(...taken.map((t2) => dist(t2[2], c[2]))); if (dd > pd) { pd = dd; pick = i; } });
        if (pick < 0) break;
        taken.push(cand[pick]);
      }
    }
    for (const [k, u] of taken) place(k, u);
  } else if (kind !== 'butt') fs.forEach((f, k) => {
    const ok = (u: number) => {
      const q = f.at(u);
      return railPts.every(({ q: p }) => Math.hypot(p[0] - q[0], p[1] - q[1]) >= RAIL_CLEAR) && clear(k, u, ra, rn0, rn1)
        && routes.some((rt) => Math.abs(routeLat(rt, q)) <= sleeperLenOf(rt, 2 * half) / 2 - 5) && floorAt(s, nearOf(floor)(f.at(u, 2.5)), f.at(u, 2.5), 2.5) && floorAt(s, nearOf(floor)(f.at(u, -2.5)), f.at(u, -2.5), 2.5)
        && solids.every((sl) => filled(sl, k, u, ra + wall, rn0 + wall, rn1 + wall));
    };
    for (const u of pickSpots(0, f.len, ok)) {
      const q = f.at(u);
      if (got.some((p) => Math.hypot(p[0] - q[0], p[1] - q[1]) < COUPLER_GAP)) continue;
      place(k, u);
    }
    // (and in a bed hollow underneath, where there was no floor for one: between the baseplate's studs, solid round it)
    if (roof) for (const u of gridSpots(t, f, 0, f.len, (v) => {
      const q = f.at(v);
      return railPts.every(({ q: p }) => Math.hypot(p[0] - q[0], p[1] - q[1]) >= BLOCK_RAIL_CLEAR) && got.every((p) => Math.hypot(p[0] - q[0], p[1] - q[1]) >= COUPLER_GAP)
        && clear(k, v, BLOCK_HALF, BLOCK_CLIP, BLOCK_PEG) && routes.some((rt) => Math.abs(routeLat(rt, q)) <= sleeperLenOf(rt, 2 * half) / 2 - 5) && !onBank(routes, q) && blockFits(s, kit, f, v, nearOf(roof)(q), nearOf(over!)(q));
    })) place(k, u, true);
  });
  const made = kind === 'lego' ? oneWay(joints, fs.map((f) => f.n)) : joints;
  tongueAt.push(...made.filter((j) => j.tongue).map((j): JointAt => j.q), ...made.filter((j) => j.block).map((j): JointAt => [...j.q, 'peg']));
  const cut = made.flatMap((j) => j.cut), add: [Man[], Man[]] = [made.flatMap((j) => j.far), made.flatMap((j) => j.near)];
  return { cut: cut.length ? s.union(cut) : undefined, add, couplers: made.filter((j) => !j.tongue).length, tongues: made.filter((j) => j.tongue).length, holes, tongueAt };
}
