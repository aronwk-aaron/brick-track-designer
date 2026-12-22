// The axle-fit test print: one small bar with a row of LEGO cross-axle holes, loosest to tightest, each hole's fit
// raised on the top over it. The holes lie along the bed, as every axle hole the app makes does (cuts' axle joints,
// the ends' holes, monorail's), so a fit that's right here is right there: a hole printed upright comes out another size.
import { sizeForCap, textOutline, textWidth } from './labels';
import { R, T, type Man, type Scad } from './scad';

/** (mm) A LEGO cross axle's section: 4.8 across, its arms 1.8 thick. */
export const AXLE_W = 4.8, AXLE_T = 1.8;
/** (mm) The bar: a hole every so far, how deep they go through (half a 2-stud axle, as a joint's each side), the solid under and over a hole. */
export const AXLE_PITCH = 12, AXLE_DEPTH = 8, AXLE_FLOOR = 1.6;
/** (mm) The values: capitals this tall, raised this much, their strokes this much fatter each side (as the fit coupons'). */
const CAP = 4.8, TEXT_H = 0.6, BOLD = 0.15;

/** The hole for a cross axle, along y, its middle at the origin, fit mm bigger all round, len long. */
export function axleCross(s: Scad, fit: number, len: number): Man {
  const w = AXLE_W + 2 * fit, t = AXLE_T + 2 * fit;
  return R(T(s.extrude(s.w.CrossSection.union([s.square([w, t], true), s.square([t, w], true)]), len), [0, 0, -len / 2]), [90, 0, 0]);
}

/** The bar, lying on z 0 as it prints: along x from 0, a hole for each fit (values: what's said over each). */
export function axleCoupon(s: Scad, fits: number[], values: string[]): Man {
  const W = s.w, most = Math.max(...fits), h = AXLE_W + 2 * most + 2 * AXLE_FLOOR, z = h / 2, len = fits.length * AXLE_PITCH;
  const room = AXLE_PITCH - 1.6 - 2 * BOLD, size = sizeForCap(CAP), cap = Math.min(CAP, ...values.map((v) => (CAP * room) / textWidth(v, size)));
  const text = values.flatMap((v, k) => { const o = textOutline(W, v, cap); return o ? [o.offset(BOLD, 'Round').translate([(k + 0.5) * AXLE_PITCH, AXLE_DEPTH / 2])] : []; });
  const body = s.union([s.cube([len, AXLE_DEPTH, h]), T(s.extrude(W.CrossSection.union(text), TEXT_H + 0.01), [0, 0, h - 0.01])]);
  return s.difference(body, fits.map((f, k) => T(axleCross(s, f, AXLE_DEPTH + 2), [(k + 0.5) * AXLE_PITCH, AXLE_DEPTH / 2, z])));
}
