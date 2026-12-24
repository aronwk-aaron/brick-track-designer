// The track library, ported from the OpenSCAD files (track_lib.scad): the
// constants and the shapes, in the same frames and with the same numbers, so
// the parity check can compare them mesh for mesh.
//
// Units: mm. Frame: a piece starts at y = 0 on x = 0 heading +y; z = 0 is the
// bottom of the sleepers; the rail base is at z = 3.2.
import { Scad, T, R, M, type Man, type Vec2 } from './scad';
import { support } from './supports';

export const STUD = 8;
export const PLATE_H = 3.2;
/** (mm) How far a cut's rail-end tongue runs on into its own rail (Track.cutTongueEnd). */
const TONGUE_ROOT = 0.05;
/** (degrees) A rail crossing a cut at more of a slant than this, the way that binds, has its tongues the other way round (tongueLeans). */
const TONGUE_LEAN = 2;
/**
 * Does a rail crossing a cut at this heading (degrees from square to it, in the cut's frame) get its tongues the
 * other way round (mirrored, both parts')? The far part's tongue lies on one side of its rail's middle, the near
 * part's on the other. Parts go together square to the cut, their pegs into their clips: with the rail leaning one
 * way that draws each tongue off the other's face; leaning the other way it pushed them into each other (a curved
 * switch's last cut, its rails at 17 to 28 degrees: 17 mm3 in the way however the parts were drawn apart). Mirrored,
 * those come apart too.
 */
export const tongueLeans = (heading: number) => ((((heading + 90) % 180) + 180) % 180) - 90 > TONGUE_LEAN && !parity;

/** The settings the shapes depend on (OpenSCAD's Customizer values). */
export interface TrackOptions {
  gaugeStuds: number;      // studs between the rails (4 = LEGO)
  studD: number;           // 4.8
  studFit: number;         // 0.18
  studH: number;           // 1.8
  /** joints with LEGO axles across a cut: the axle's length, studs (half in each part; 2 by default) */
  axleStuds?: number;
  /** (mm) every LEGO cross-axle hole this much bigger than the axle all round (AXLE_FIT unless given) */
  axleFit?: number;
  sleeperWidthStuds: number; // 2 (LEGO) or 1 (bridge ties)
  /** the anti-stud tubes' fit (0.06): their outside this much smaller, their bore this much bigger */
  antistudFit?: number;
  /** (cuts) only rails crossing a cut within this angle of square get tongues, the others cut flat (plate-style large switches); unset: every rail */
  tongueMaxAngle?: number;
  /** (mm) how deep the flangeways are cut below the rail tops (3): for the cutter, which takes a nub of rail at a cut down to their floor */
  flangewayDepth?: number;
  /** (cuts) false: no breakaway supports under the rail-end tongues at cuts between parts (Supports under rail ends off: the slicer's job) */
  cutSupports?: boolean;
  /** (cuts) the baseplate's stud grid under the piece (its pose, studs at 4 + 8k), where the underside's lined up with it: a cut's peg and clip in a hollow bed go between its studs */
  studGrid?: [number, number, number];
}

/** (mm) A LEGO cross axle: across its arms, its arms' thickness; and its holes' clearance all round, unless set. */
export const AXLE_W = 4.8, AXLE_T = 1.8, AXLE_FIT = 0.1;

export const DEFAULTS: TrackOptions = {
  gaugeStuds: 4, studD: 4.8, studFit: 0.18, studH: 1.8, sleeperWidthStuds: 2, axleStuds: 2,
};

/** Derived constants, as track_lib.scad. */
export function constants(o: TrackOptions) {
  const trackGauge = (o.gaugeStuds + 1) * STUD;
  const railOffset = trackGauge / 2;
  const sleeperW = o.sleeperWidthStuds * STUD;
  const sleeperLen = trackGauge + 24;
  const railFootHalfW = 3.9;
  const betweenClear = 2 * railOffset - 2 * railFootHalfW;
  const betweenN = Math.floor((betweenClear - o.studD) / STUD) + 1;
  const betweenRailsRaw = Array.from({ length: Math.max(0, betweenN) }, (_, j) => (j - (betweenN - 1) / 2) * STUD);
  return {
    trackGauge, railOffset, sleeperW, sleeperLen, railFootHalfW,
    betweenRailsRaw,
    outerPostX: railOffset + 8,
    couplerX: 8,
    hasCoupler: railOffset >= 12,
    postD: o.studD + o.studFit,
    postH: 2,
    studFn: 24,
    /** A single row of studs' channel underneath (underside.ts): the stud and its fit. */
    rowW: o.studD + 0.2,
  };
}

/**
 * Parity with the OpenSCAD files, for the checks against their renders: the
 * throw arm's end where switch.scad puts it (not out to the next stud line),
 * and the like. (Not the undersides: those are LEGO's design here, underside.ts.)
 */
let parity = false;
export const setScadParity = (on: boolean) => { parity = on; };
export const scadParity = () => parity;

export class Track {
  readonly c: ReturnType<typeof constants>;
  constructor(readonly s: Scad, readonly o: TrackOptions = DEFAULTS) {
    this.c = constants(o);
  }

  /** stud(d, h) */
  stud(d = this.o.studD + this.o.studFit, h = this.o.studH): Man {
    return this.s.cylinder(h, d / 2, d / 2, this.c.studFn);
  }

  /** The right-hand kind of rail end (rail_endpoint_right). */
  railEndpointRight(): Man {
    const offH = -0.15;
    const poly: Vec2[] = [[2.4, 2], [2.4, 6], [3.2 + offH, 6], [3.2 + offH, 4], [9.6, 4],
      [9.6, 3.1], [7.6, 3.1], [4, 2], [3.2 + offH, 2]];
    return R(this.s.polygon(poly).extrude(8), [90, -90, 180]);
  }

  /** The left-hand kind of rail end (rail_endpoint_left). */
  railEndpointLeft(): Man {
    const offH = 0.515;
    const poly: Vec2[] = [[3 + offH, 8], [3 + offH, 4], [9.6, 4], [9.6, 3.05],
      [7.6, 3.05], [4, 1], [3 + offH, 1]];
    return R(this.s.polygon(poly).extrude(8), [90, -90, 180]);
  }

  /**
   * A cut's rail-end tongue (type -1: the left-hand kind, +1 the right), about the cut's middle, its root (+y) run on
   * TONGUE_ROOT into its own rail. Flush with the rail's cut end, on a rail at a slant to the cut the two faces only
   * nearly met: a crack no wider than the kernel's rounding, which a part's mesh read back in closed up wrongly
   * (a wedge of rail, some 20 mm3, where the next part's tongue lies).
   */
  cutTongueEnd(type: number): Man {
    const e = T(type < 0 ? this.railEndpointLeft() : this.railEndpointRight(), [-4, -4, 0]);
    // (not when matching the OpenSCAD output: its tongues are flush)
    return scadParity() ? e : this.s.union([e, T(e, [0, TONGUE_ROOT, 0])]);
  }

  /** attach_poly(h): the dovetail prism. */
  attachPoly(h: number): Man {
    const offL = 0.3;
    return this.s.polygon([[-offL, 0], [2 - offL, 1.9], [6 + offL, 1.9], [8 + offL, 0]]).extrude(h);
  }

  /** Where an end connector's row of studs stands, across it (xfs, guardX: as endpointBase). */
  endpointPosts(xfs: number[] = [], guardX?: number): number[] {
    const c = this.c, clr = c.railFootHalfW + this.o.studD / 2 + 0.3, gclr = 3.0 + this.o.studD / 2 + 0.3;
    const offs = !xfs.length && guardX === undefined ? c.betweenRailsRaw
      : c.betweenRailsRaw.filter((o) => xfs.every((xf) => Math.abs(o - xf) >= clr) && (guardX === undefined || Math.abs(Math.abs(o) - guardX) >= gclr));
    return [-c.outerPostX, ...offs, c.outerPostX];
  }

  /**
   * endpoint_base(peg_and_clip, xfs): xfs, the extra rails'
   * offsets in this end's frame (extra_rails()), get room for the next
   * piece's rail ends; guardX, the guard rails' offset if the piece has them
   * (the posts keep clear of them: endpoint_offsets()). studs: its row of
   * studs, or the ones of them it has (endpointPosts': not on a piece too
   * short for a row at each end, which has one row in its middle, nor where
   * another end's stud stands: crossing.ts).
   */
  endpointBase(pegAndClip = true, xfs: number[] = [], guardX?: number, studs: boolean | number[] = true): Man {
    const s = this.s, c = this.c, g = c.railOffset;
    const off = 0.1;
    const capW = c.sleeperLen / 2 - (g + 4);
    const posts = studs === true ? this.endpointPosts(xfs, guardX) : studs || [];
    const plate = s.difference(T(s.cube([2 * g - 4.4, 8, PLATE_H]), [-(g - 4.2), -4, 0]), [
      c.hasCoupler && T(this.attachPoly(4), [-c.couplerX - 4, -4.11, -0.5]),
    ]);
    const body = s.union([
      ...posts.map((x) => T(this.stud(c.postD, c.postH), [x, 0, 3])),
      T(s.cube([capW + 0.3, 8, PLATE_H]), [-c.sleeperLen / 2, -4, 0]),
      T(s.cube([capW + 0.3, 8, PLATE_H]), [g + 3.7, -4, 0]),
      T(s.cube([2 * g - 7, PLATE_H, PLATE_H]), [-(g - 4), 0, 0]),
      plate,
      c.hasCoupler && pegAndClip && T(s.difference(s.union([
        T(s.cylinder(PLATE_H, 1, 1, 32), [0, -2.2, 0]),
        T(s.cylinder(PLATE_H, 2 - off, 2 + off, 32), [0, -4, 0]),
      ]), [T(s.cylinder(4, 0.8, 0.8, 32), [0, -4, -0.5])]), [-c.couplerX, 0, 0]),
      c.hasCoupler && pegAndClip && T(M(this.attachPoly(PLATE_H), [0, 1, 0]), [c.couplerX - 4, -3.7, 0]),
    ]);
    const cuts: (Man | false)[] = [
      // (extra rails: room above 2.3 for the neighbour's rail end, down through the plate, the peg and the clip there)
      ...xfs.map((xf) => T(s.cube([8.6, 8.2, 10]), [xf - 4.3, -4.1, 2.3])),
      c.hasCoupler && T(s.cylinder(4, 2 + off, 2 - off, 32), [c.couplerX, -4, -0.5]),
    ];
    return s.difference(body, cuts);
  }

  /**
   * The room an end connector keeps for the next piece's (endpointBase's frame: the end face at y = -4, the piece on
   * from it in +y): the clip's hole and the dovetail's recess round the peg, and beside each rail's own tongue the gap
   * the next piece's tongue lies in, from the end face in to just under the rails' ends (not with square rail ends,
   * solid there), an extra rail's the same. Whatever else of a piece reaches into its end connector (the points' bed, where
   * the toe is at the piece's end) has this taken out of it, so the joint is whole there as at any other end.
   */
  endpointRoom(xfs: number[] = [], square = false): Man {
    // (each a hair bigger than the connector's own cut, e into the connector's solid: no face of what's left lies flush on one of the connector's)
    const s = this.s, c = this.c, g = c.railOffset, off = 0.1, offL = 0.3, e = 0.02;
    return s.union([
      c.hasCoupler && T(s.cylinder(4, 2 + off + e, 2 - off + e, 32), [c.couplerX, -4, -0.5]),
      c.hasCoupler && T(s.polygon([[-offL - e, -e], [2 - offL - e, 1.9 + e], [6 + offL + e, 1.9 + e], [8 + offL + e, -e]]).extrude(4), [-c.couplerX - 4, -4.11, -0.5]),
      // (between the end cap and the plate, each side: endpointBase's own gaps, from the end face to PAST the rails' ends,
      // 0.4 on under them: stopped a hair past them, what was cut under the rails' ends was a slot thinner than paper, which
      // the kernel's tidying took for nothing one time and not another; run on to the connector's back, the underside
      // was laid out round the gaps and lost its hollow there (a compact corner's points, 1100 mm3 more of it solid))
      ...(square ? [] : [T(s.cube([7.9 + 2 * e, 4.5, 30]), [-(g + 3.7) - e, -4.1, -5]), T(s.cube([3.9 + 2 * e, 4.5, 30]), [g - 0.2 - e, -4.1, -5])]),
      ...xfs.map((xf) => T(s.cube([8.6, 8.2, 10]), [xf - 4.3, -4.1, 2.3])),
    ]);
  }

  /**
   * full_endpoint(peg_and_clip, xfs): the extra rails' ends
   * too (the left-hand kind left of the centre line, the right-hand kind
   * right of it, as the running rails), so they lock into the next piece's.
   */
  fullEndpoint(pegAndClip = true, xfs: number[] = [], guardX?: number, studs: boolean | number[] = true): Man {
    const s = this.s, g = this.c.railOffset;
    return s.union([
      T(this.railEndpointLeft(), [-(g + 4), -8, 0]),
      T(s.cube([1, 4, 3.6]), [-(g + 3.8), -4, 0]),
      T(this.railEndpointRight(), [g - 4, -8, 0]),
      // (each run on TONGUE_ROOT into its own rail, as a cut's tongue is: the rail stops flush with it (extrarails.ts),
      // and on a curve the two only nearly met, the rail a loose body)
      ...xfs.map((xf) => { const e = T(xf < 0 ? this.railEndpointLeft() : this.railEndpointRight(), [xf - 4, -8, 0]); return scadParity() ? e : s.union([e, T(e, [0, TONGUE_ROOT, 0])]); }),
      this.endpointBase(pegAndClip, xfs, guardX, studs),
    ]);
  }

  /**
   * (expert, stage 6) An end connector with square rail ends: endpointBase without its peg and clip, and solid under
   * each running rail's end where the tongues' room was, from the bed up to the rail's foot, so the rail stands on it to
   * the end face, cut square there with the piece. Butted to the next piece's, the rails meet flush; only the baseplate
   * holds them in line.
   */
  squareEndpoint(xfs: number[] = [], guardX?: number, studs: boolean | number[] = true): Man {
    const s = this.s, g = this.c.railOffset;
    return s.union([
      this.endpointBase(false, xfs, guardX, studs),
      // (inside the rail's foot, 3.8 each side of its line, and 0.3 up into it: one solid with the rail, no face on face)
      ...[-g, g].map((x) => T(s.cube([7.6, 8, PLATE_H + 0.3]), [x - 3.8, -4, 0])),
    ]);
  }

  /** rail_support(width, height, ribs_pos_y): a thin breakaway wall with a rib and a foot (the shape alone: whoever places it makes it a support, supports.ts). */
  railSupport(width: number, height: number, ribsPosY = true): Man {
    const s = this.s, dz = ribsPosY ? -2 : 0;
    return R(s.union([
      s.cube([width, height, 0.5]),
      T(s.cube([0.5, height, 2]), [0, 0, dz]),
      T(s.cube([width, 0.5, 2]), [0, 0, dz]),
    ]), [90, 0, 0]);
  }

  /**
   * Is a running rail's end over the C-clip (a 2-stud gauge: the rail 12 from the middle, the clip at 8)? No support
   * under it then: the clip holds it up, and its support reached in under the clip and printed as one with the part,
   * footing and all (not broken away, and in the next piece's end: 101 mm3). As an extra rail's end there (crossing.ts).
   */
  railOverClip(): boolean {
    return this.c.hasCoupler && Math.abs(this.c.railOffset - this.c.couplerX) < 6.8 && !scadParity();
  }

  /** start_rail_supports(z0): xfs, the extra rails' ends (extra_rails(false)), the same way by their kind. (Supports: carried with the part they're joined to, supports.ts.) */
  startRailSupports(z0: number, xfs: number[] = []): Man {
    const g = this.c.railOffset;
    return support(this.s, this.s.union([
      !this.railOverClip() && T(this.railSupport(4, 2.08 - z0), [g - 2.2, -3, z0]),
      T(this.railSupport(3, 3.23 - z0), [-g - 3.3, -3, z0]),
      ...xfs.map((xf) => (xf < 0 ? T(this.railSupport(3, 3.23 - z0), [xf - 3.3, -3, z0]) : T(this.railSupport(4, 2.08 - z0), [xf - 2.2, -3, z0]))),
    ]));
  }

  /** end_rail_supports(z0): xfs as extra_rails(true), in the end connector's own frame (at -xf here). */
  endRailSupports(z0: number, xfs: number[] = []): Man {
    const g = this.c.railOffset;
    return support(this.s, this.s.union([
      T(this.railSupport(3, 3.23 - z0, false), [g + 0.2, 3, z0]),
      !this.railOverClip() && T(this.railSupport(4, 2.08 - z0, false), [-g - 1.8, 3, z0]),
      ...xfs.map((xf) => (xf < 0 ? T(this.railSupport(3, 3.23 - z0, false), [-xf + 0.2, 3, z0]) : T(this.railSupport(4, 2.08 - z0, false), [-xf - 1.8, 3, z0]))),
    ]));
  }

  /** support_footing(z0, y_end, dir), clear of the peg and clip on the bed. */
  supportFooting(z0: number, yEnd: number, dir: number, noPeg = false): Man {
    const s = this.s, c = this.c;
    // (expert, stage 6: an end without its peg and clip a millimetre shorter: the peg reached out past the end, and on a
    // curve, without it, the footing's far corner stood past the support's reach from the part)
    const hw = c.sleeperLen / 2, fw = noPeg ? 5 : 6, ft = 0.6, gap = 0.4;
    const ya = yEnd + dir * 1, yb = yEnd + dir * (1 + fw);
    const m = dir < 0 ? 1 : -1;
    const body = s.union([
      T(s.cube([2 * hw, fw, ft]), [-hw, Math.min(ya, yb), z0]),
      T(s.cube([2 * hw, 0.5, 1.5]), [-hw, yEnd + dir * 1.5 - 0.25, z0]),
    ]);
    if (!(c.hasCoupler && z0 > -1)) return support(s, body);
    return support(s, s.difference(body, [
      T(s.cylinder(5, 2.1 + gap, 2.1 + gap, 32), [-m * c.couplerX, yEnd, z0 - 1]),
      T(s.cube([8.6 + 2 * gap, 2 + gap, 5]), [m * c.couplerX - 4.3 - gap, yEnd - (dir < 0 ? 2 + gap : 0), z0 - 1]),
    ]));
  }

  /** The sleeper's stud rows across it (y). */
  sleeperRows(): number[] {
    const n = this.o.sleeperWidthStuds;
    return Array.from({ length: n }, (_, k) => (k - (n - 1) / 2) * STUD);
  }

  /** sleeper(post_ok), without guard or dual rails: solid underneath (the piece's underside hollows it, underside.ts). */
  sleeper(postOk?: (p: [number, number]) => boolean): Man {
    const s = this.s, c = this.c, g = c.railOffset, w = c.sleeperW, len = c.sleeperLen;
    const skip = 0.3, capW = len / 2 - (g + 4);
    const posts: [number, number][] = [];
    for (const x of [-c.outerPostX, ...c.betweenRailsRaw, c.outerPostX])
      for (const y of this.sleeperRows()) if (!postOk || postOk([x, y])) posts.push([x, y]);
    const body = s.union([
      T(s.cube([capW + skip, w, PLATE_H]), [-len / 2, -w / 2, 0]),
      T(s.cube([2 * (g - 4) + 2 * skip, w, PLATE_H]), [-(g - 4) - skip, -w / 2, 0]),
      T(s.cube([capW + skip, w, PLATE_H]), [g + 4 - skip, -w / 2, 0]),
      ...posts.map(([x, y]) => T(this.stud(c.postD, c.postH), [x, y, 3])),
    ]);
    return body;
  }

  /** The rail's cross-section at offset o, swept along a straight from y0 to y1 (straight_sweep). */
  railStraight(o: number, y0: number, y1: number): Man {
    return T(R(this.s.polygon(RAIL_PROFILE.map(([x, y]) => [x + o, y + PLATE_H] as Vec2)).extrude(y1 - y0), [90, 0, 0]), [0, y1, 0]);
  }
}

// rail_profile_raw(): the rail's cross-section, its base at y = 0 (the polygon
// shifted up 1.5, as in track_lib.scad).
export const RAIL_PROFILE: Vec2[] = ([
  [1.05, 4.9], [1.05, 4.7], [1.25, 4.7], [1.25, 0.5],
  [1.6, -0.7], [3, -1.1], [3, -1.7], [3.9, -1.7],
  [3.9, -4.7], [2.6, -4.7], [2.6, -4.3], [2.5, -4.3],
  [2.5, -2.3], [-2.5, -2.3], [-2.5, -4.3], [-2.6, -4.3],
  [-2.6, -4.7], [-3.9, -4.7], [-3.9, -1.7], [-3, -1.7],
  [-3, -1.1], [-1.6, -0.7], [-1.25, 0.5], [-1.25, 4.7],
  [-1.05, 4.7], [-1.05, 4.9], [-0.1, 4.9], [-0.1, 4.7],
  [0.1, 4.7], [0.1, 4.9], [1.05, 4.9],
] as Vec2[]).map(([x, y]) => [x, y + 1.5] as Vec2);

