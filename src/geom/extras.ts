// Small pieces of the OpenSCAD library the fixed trackwork (crossing.ts) and
// the switch bases (switch/base.ts) share: buffer stops (buffer.scad), LEGO
// Technic axle holes through the piece ends (straight.scad's
// technic_axle_holes, track_lib.scad's technic_hole), the breakaway supports
// under a snap peg and C-clip left above the bed on ballast
// (coupler_supports), and the seat a separately printed track drops into
// (generate_track / generate_ballast apart, track_fit_tol).
import { Scad, T, R, type Man } from './scad';
import { AXLE_FIT, AXLE_T, AXLE_W, PLATE_H, STUD, type Track } from './track';
import { support } from './supports';

/** buffer.scad's settings. */
export interface BufferOptions {
  postPlates: number;   // 8: the posts' height above the ballast top, plates
  beamBottom: number;   // 2: the beam's bottom above the rail top, mm
  beamTop: number;      // 12: the beam's top above the rail top, mm
  pinHoles: boolean;    // true: Technic pin holes through the posts at beam height
  /** 'frame': a rail-built stop (a braced frame over each rail, the beam across with two sprung buffers); 'blocks': buffer.scad's brick posts */
  style?: 'frame' | 'blocks';
}
export const BUFFER_DEFAULTS: BufferOptions = { postPlates: 8, beamBottom: 2, beamTop: 12, pinHoles: true, style: 'frame' };
/** How deep the buffer is (buffer_depth): its last two studs. */
export const BUFFER_DEPTH = 2 * STUD;
/** How far in from a buffered end the rails stop (they run 0.5 mm into the posts: far_rail_y = L - 2 studs + 0.5). */
export const BUFFER_RAIL_END = BUFFER_DEPTH - 0.5;

/** The posts' x range (each side, mirrored): 2 studs wide on the grid, over each rail. */
export function bufferPostX(t: Track): [number, number] {
  const x0 = Math.floor((t.c.railOffset - 4) / STUD) * STUD;
  return [x0, x0 + 2 * STUD];
}

/**
 * buffer_stop(), in its end's frame: the end at y = 0, the piece towards -y
 * (buffer.scad's frame with L = 0). Solid underneath here: the piece's
 * underside (crossing.ts) runs on under the slab.
 */
export function bufferStop(t: Track, bo: BufferOptions, onBallast: boolean): Man {
  if ((bo.style ?? 'frame') === 'frame') return frameStop(t, bo);
  const s = t.s, c = t.c, y0 = -BUFFER_DEPTH, L = 0;
  const railTop = PLATE_H + 6.4, postZ1 = PLATE_H + bo.postPlates * PLATE_H;
  const [px0, px1] = bufferPostX(t), bz0 = railTop + bo.beamBottom, bz1 = railTop + bo.beamTop;
  const parts: Man[] = [T(s.cube([c.sleeperLen, BUFFER_DEPTH, PLATE_H]), [-c.sleeperLen / 2, y0, 0])];
  for (const sg of [-1, 1]) {
    parts.push(T(s.cube([px1 - px0, BUFFER_DEPTH, postZ1]), [sg > 0 ? px0 : -px1, y0, 0]));
    for (const x of [px0 + 4, px1 - 4]) for (const y of [y0 + 4, L - 4]) parts.push(T(t.stud(), [sg * x, y, postZ1]));
  }
  if (bz1 > bz0) parts.push(T(s.cube([2 * px0 + 0.02, STUD, bz1 - bz0]), [-px0 - 0.01, y0, bz0]));
  const cuts: Man[] = [];
  if (bo.pinHoles)
    for (const sg of [-1, 1]) for (const x of [px0 + 4, px1 - 4])
      cuts.push(T(R(s.cylinder(BUFFER_DEPTH + 2, 2.5, 2.5, 32), [-90, 0, 0]), [sg * x, y0 - 1, (bz0 + bz1) / 2]));
  // (nothing cut underneath here: the piece's underside (crossing.ts) runs on under the slab, tubes and all)
  void onBallast;
  return s.difference(s.union(parts), cuts);
}

/**
 * (mm) Where LEGO trains' buffers are: their middles over the rail top, and out from the track's middle (LDraw's parts, 0.4
 * mm a unit: 4022's buffers 16 under its top and 50 out; 2878's axle 34 under its top, 2879's tread 21 round it: 55 - 16).
 */
export const LEGO_BUFFER = { z: 15.6, x: 20 };

/**
 * A rail-built buffer stop, as on real railways: over each rail a braced
 * frame (a post at the front, a strut sloping back down to the slab, open in
 * the middle), the buffer beam across their fronts, and two sprung buffers
 * on it facing the train. On the same 2-stud slab, in the same frame, as
 * bufferStop. Printable as it stands: the frames' openings and the buffers
 * (on ribs) need no supports.
 */
function frameStop(t: Track, bo: BufferOptions): Man {
  const s = t.s, c = t.c, G = c.railOffset, y0 = -BUFFER_DEPTH;
  const railTop = PLATE_H + 6.4, bz0 = railTop + bo.beamBottom, bz1 = Math.max(bz0 + 4, railTop + bo.beamTop);
  // (the frames as high as the buffers on them, whatever the beam's height)
  const mid = railTop + LEGO_BUFFER.z, headR = 4, top = Math.max(bz1, mid + headR);
  const parts: Man[] = [T(s.cube([c.sleeperLen, BUFFER_DEPTH, PLATE_H]), [-c.sleeperLen / 2, y0, 0])];
  // (a polygon in the y-z plane, extruded w thick across, centred on x)
  const yz = (pts: [number, number][], w: number, x: number) => T(R(s.polygon(pts.map(([y, z]) => [y, z])).extrude(w), [90, 0, 90]), [x - w / 2, 0, 0]);
  const frameW = 4;
  const outer: [number, number][] = [[y0, PLATE_H - 0.01], [y0, top], [y0 + 5, top], [-0.01, PLATE_H + 2.5], [-0.01, PLATE_H - 0.01]];
  const open: [number, number][] = [[y0 + 4, PLATE_H + 2.5], [y0 + 4, top - 5], [-3.5, PLATE_H + 2.5]];
  for (const sg of [-1, 1]) parts.push(s.difference(yz(outer, frameW, sg * G), [yz(open, frameW + 2, sg * G)]));
  // the beam across the frames' fronts, a little proud of them
  const bw = 2 * G + frameW + 6;
  parts.push(T(s.cube([bw, 4, bz1 - bz0]), [-bw / 2, y0 - 1, bz0]));
  // the buffers: a shaft and a head each, facing the train (-y), on the frames' posts (over the rails, as far apart as
  // LEGO's). Heads round with a 45° point below, a rib under the point sloping back at 45° to the post: each layer
  // stands on the one below it (the points alone hung in the air, lower than the shafts)
  const ribW = 2.4, front = y0 - 7.8, low = mid - (headR * Math.SQRT2 - ribW / 2);
  const tear = (r: number) => s.w.CrossSection.circle(r, 40).add(s.polygon([[0, -r * Math.SQRT2], [r / Math.SQRT2, -r / Math.SQRT2], [-r / Math.SQRT2, -r / Math.SQRT2]]))
    .intersect(s.w.CrossSection.square([4 * r, 4 * r]).translate([-2 * r, low - mid]));
  const along = (cs: ReturnType<typeof tear>, y0: number, y1: number, x: number) => T(R(s.extrude(cs, y1 - y0), [90, 0, 0]), [x, y1, mid]);
  for (const sg of [-1, 1]) {
    parts.push(along(tear(1.8), front + 1, y0 + 1, sg * G), along(tear(headR), front, front + 1.8, sg * G));
    parts.push(yz([[front, mid], [front, low], [y0 + 1, low + front - y0 - 1], [y0 + 1, mid]], ribW, sg * G));
  }
  return s.union(parts);
}

/** Is q (in the end's frame, as bufferStop's) where a stud on the bed would stand in a post (or a frame)? */
export function inBufferPost(t: Track, q: [number, number], r: number, style: 'frame' | 'blocks' = 'blocks'): boolean {
  if (style === 'frame') return q[1] > -BUFFER_DEPTH - r && q[1] < r && Math.abs(Math.abs(q[0]) - t.c.railOffset) < 2 + r;
  const [px0, px1] = bufferPostX(t);
  return q[1] > -BUFFER_DEPTH - r && q[1] < r && Math.abs(q[0]) > px0 - r && Math.abs(q[0]) < px1 + r;
}

/** technic_hole(): the cross-shaped hole for a LEGO axle, len long (along z), centred, fit mm clear of it all round. */
export function technicHole(s: Scad, fit = AXLE_FIT, len = 10): Man {
  const w = AXLE_W + 2 * fit, t = AXLE_T + 2 * fit;
  return s.union([s.cube([w, t, len], true), s.cube([t, w, len], true)]);
}

/**
 * The axle holes through one end (straight.scad's, with ballast and buddy):
 * under the outermost between-rails stud spots, 4 mm in from the end, at
 * z = -0.8, along the track. In the end's frame with the piece towards +y
 * (a start; an end's frame turned round).
 */
export function endAxleHoles(t: Track): Man {
  const raw = t.c.betweenRailsRaw, xs = raw.length > 1 ? [raw[0], raw[raw.length - 1]] : raw;
  return t.s.union(xs.map((x) => T(R(technicHole(t.s, t.o.axleFit), [90, 0, 0]), [x, 4, -0.8])));
}

/** coupler_supports(z0): breakaway supports under the snap peg and C-clip tab, from z0 up to 0.2 under them (the end connector's frame). */
export function couplerSupports(t: Track, z0: number): Man | undefined {
  if (!t.c.hasCoupler) return undefined;
  // (0.2 short of the peg and clip: touching, they printed as one with the part, not broken away)
  return support(t.s, t.s.union([
    T(t.railSupport(3, -z0 - 0.2, false), [-t.c.couplerX - 1.5, -5, z0]),
    T(t.railSupport(8, -z0 - 0.2, false), [t.c.couplerX - 4, -5, z0]),
  ]));
}

/**
 * The seat a separately printed track drops into: the track's outline from
 * above, tol mm bigger all round, from z = 0 up (everything of the piece
 * there is the track's). Cut from the piece on ballast, it leaves the
 * ballast alone.
 */
export function trackSeat(s: Scad, track: Man, tol: number): Man {
  let cs = track.project();
  if (tol > 0) cs = cs.offset(tol, 'Miter', 2);
  return s.extrude(cs, 200);
}
