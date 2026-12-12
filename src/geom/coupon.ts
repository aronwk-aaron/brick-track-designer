// A fit coupon (the Simple fit test): a small plate to try a stud fit and an anti-stud fit against real LEGO, with nothing
// of its own but its outline and the number on its tab. Its studs are the track's (Track.stud, as a sleeper's posts), and
// its underside is the track's own (underside.ts): a sleeper's hollow two studs wide with its tubes, beside a single
// row's channel with its pins, the wall between them as between a sleeper and a row; with the Square cells grip, a cell
// for each stud. The same depth and the same walls, so a fit that's right on a coupon is right on track.
import { textOutline } from './labels';
import { T, type Man, type Scad } from './scad';
import { PLATE_H, STUD, type Track } from './track';
import { BOTTOM_WALL, type Grip, hollowGrid, rowUnderside, sleeperUnderside } from './underside';

/** Studs across (two over the hollow with tubes, one over the row with pins), studs along, and the tab past them without studs (studs). */
export const COUPON_W = 3, COUPON_L = 3, COUPON_TAB = 1;
/**
 * The walls across the tab's hollow, at its end and next to the studs' part (mm): the hollow 5.5 mm from one to the
 * other, clear of a baseplate's studs by 0.35 each side (it holds none), and its roof a bridge that short.
 */
export const COUPON_TAB_WALL = 1.25;
/**
 * The number on the tab: this far up from its top (mm, three 0.2 mm layers), this tall (mm: most of the tab), and its
 * strokes this much fatter each side than the font's (mm), so each is about 1.2 mm wide: big and plain enough for a
 * 0.4 mm nozzle to print cleanly (small two-line text didn't).
 */
export const COUPON_TEXT_H = 0.6, COUPON_CAP = 5.2, COUPON_BOLD = 0.2;

/**
 * The coupon, in its own frame: across x about 0, along y from 0, its tab at the far end, lying on z 0 as it prints
 * (studs up, the open underside on the bed). t: the track with its fits; grip: the design's (cells: a square cell for
 * each stud); label: the coupon's number, on its tab.
 */
export function fitCoupon(s: Scad, t: Track, grip: Grip | undefined, label: string): Man {
  const W = s.w, c = t.c, hw = (COUPON_W * STUD) / 2, L = COUPON_L * STUD, tab = COUPON_TAB * STUD, cavH = t.o.studH + 0.2;
  const studs: Man[] = [];
  for (let i = 0; i < COUPON_W; i++) for (let j = 0; j < COUPON_L; j++) studs.push(T(t.stud(c.postD, c.postH), [-hw + 4 + i * STUD, 4 + j * STUD, PLATE_H - 0.2]));
  // (the number: raised on the tab, in its middle, its strokes fattened)
  const o = textOutline(W, label, COUPON_CAP), text = o ? [o.offset(COUPON_BOLD, 'Round').translate([0, L + tab / 2])] : [];
  const body = s.union([T(s.cube([2 * hw, L + tab, PLATE_H]), [-hw, 0, 0]), ...studs, text.length ? T(s.extrude(W.CrossSection.union(text), COUPON_TEXT_H + 0.01), [0, 0, PLATE_H - 0.01]) : undefined]);
  // (underneath, the track's own: along y here, so each turned a quarter. Two studs wide on the left, the row on the right)
  const under = grip === 'cells'
    ? hollowGrid(s, t, W.CrossSection.square([2 * hw, L]).translate([-hw, 0]), (lx, ly) => [lx - hw, ly], 0, COUPON_W - 1, 0, COUPON_L - 1, 'cells', { foot: W.CrossSection.square([2 * hw, L]).translate([-hw, 0]) }).cut
    : W.CrossSection.union([sleeperUnderside(s, t, 0, L, 2).cut.rotate(90).translate([-hw + STUD, 0]), rowUnderside(s, t, 0, L).rotate(90).translate([hw - STUD / 2, 0])]);
  // (the tab: hollow inside its wall as a plate's, nothing in it, so it goes down over a baseplate's studs and holds none)
  const tabCut = W.CrossSection.square([2 * (hw - BOTTOM_WALL), tab - 2 * COUPON_TAB_WALL]).translate([-hw + BOTTOM_WALL, L + COUPON_TAB_WALL]);
  return s.difference(body, [T(s.extrude(W.CrossSection.union([under, tabCut]), cavH + 0.01), [0, 0, -0.01])]);
}
