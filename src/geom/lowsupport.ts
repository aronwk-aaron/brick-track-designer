// A low support under raised track, printed at the track's exact height where LEGO's whole plates (3.2 mm) don't fit it
// (app/build.ts graded): the place of a stack of LEGO 2 x 8s across under the track's middle, on the baseplate's studs or
// on whole LEGO plates. Underneath it's a 2 x 8 plate's (underside.ts), on top it has the design's studs; too low for a
// hollow, it's a flat plate the baseplate's studs stand through. Printed as it stands: flat underneath, nothing hangs.
import { poseToWorld, type Pose, worldToPose } from '../route/route';
import { R, T, type CS, type Man, type Scad } from './scad';
import { STUD, type Track } from './track';
import { ANTISTUD_FIT, BOTTOM_WALL, cellShape, type Grip, hollowGrid } from './underside';

/** (mm) A 2 x 8 less 0.1 all round: across the track, and along it. */
export const LOW_W = 8 * STUD - 0.2, LOW_L = 2 * STUD - 0.2;
/** (mm) The least left over the hollow, five 0.2 mm layers; and the least the flat plate is thick at its lower edge (four). */
const LOW_ROOF = 1, LOW_EDGE = 0.8;
/** (mm) A stud further than this from a corner has nothing to do with what's left under it. */
const CORNER = 9;
/** (mm) Track less than this up has nothing printed under it: too thin to hold together, or to come off the bed whole. */
export const LOW_MIN = 1;

/** Its lower edge's height (mm), its middle h up: slope is the track's climb before its middle and after it, mm a mm along it. */
export const lowEdge = (h: number, slope: [number, number]) => h - Math.max(0, (slope[0] * LOW_L) / 2, (-slope[1] * LOW_L) / 2);
/** The least a support is high to be hollow underneath, and hold LEGO's studs (mm at its lower edge). */
export const lowHollow = (t: Track) => t.o.studH + 0.2 + LOW_ROOF;
/** Can one be printed h high? */
export const lowPrints = (h: number, slope: [number, number]) => h >= LOW_MIN - 1e-6 && lowEdge(h, slope) >= LOW_EDGE - 1e-6;

/**
 * The support, in its own frame: across the track along x, y the way the track runs, z 0 what it stands on, its top h up
 * at its middle and tilted to the track's climb (slope, before the middle and after it). on: a corner between four of
 * the studs it stands on, and the way their rows run, in that frame. top: its own studs, where the track's underside has
 * room for them: every whole one on a grid (a corner of it and its rows' way: the baseplate's, for printed track), a 2 x 2
 * under the track's middle square to it ('middle', bought track's), or none. Where the studs it stands on aren't two rows
 * of eight square to it (round a curve), each one wholly under it has a square cell of its own that grips it (underside.ts
 * cellShape), one its edge crosses only its round room: a hollow with tubes is mostly roof there, 13 mm across with
 * nothing under it. Undefined: too low to print.
 */
export function lowSupport(s: Scad, t: Track, h: number, slope: [number, number], on: Pose, top?: Pose | 'middle', grip: Grip = 'edges'): Man | undefined {
  if (!lowPrints(h, slope)) return undefined;
  const W = s.w, x1 = LOW_W / 2, y1 = LOW_L / 2, whole = W.CrossSection.square([LOW_W, LOW_L], true);
  // (a grid's studs' places by it)
  const by = (g: Pose) => { const c = worldToPose(g, [0, 0]), i = Math.round(c[0] / STUD), j = Math.round(c[1] / STUD); return [i - 7, i + 6, j - 7, j + 6] as const; };
  const places = (g: Pose) => { const [i0, i1, j0, j1] = by(g), at: [number, number][] = []; for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) at.push(poseToWorld(g, [4 + i * STUD, 4 + j * STUD]) as [number, number]); return at; };
  const inside = (q: [number, number], r: number) => Math.abs(q[0]) <= x1 - r && Math.abs(q[1]) <= y1 - r;
  const near = places(on).filter((q) => inside(q, -STUD / 2)), R0 = t.o.studD / 2 + 0.1, room = (q: [number, number]) => W.CrossSection.circle(R0, 32).translate(q);
  // (what's cut for a stud under it: too low to be hollow, or no wall left past its cell, its round room; else its cell)
  const low = lowEdge(h, slope) < lowHollow(t) - 1e-6, cell = cellShape(s, t.o.antistudFit ?? ANTISTUD_FIT).rotate(on[2]), half = cell.bounds().max[0], under = (q: [number, number]) => (!low && inside(q, half + LOW_EDGE) ? cell.translate(q) : room(q));
  // (a plan with these cut out, less what's thinner than two lines of plastic, and what that leaves loose)
  const less = (from: CS, cuts: CS[]) => from.subtract(W.CrossSection.union(cuts)).offset(-LOW_EDGE / 2, 'Round', 2, 24).offset(LOW_EDGE / 2, 'Round', 2, 24).decompose().sort((a, b) => b.area() - a.area())[0];
  // (a corner with nothing left under it, a stud's room there: that room right up through it, and no stud on it, the nearest
  // first till there's something under every corner there is)
  const bitten: [number, number][] = [];
  let foot = whole;
  for (const c of [[-x1, -y1], [x1, -y1], [x1, y1], [-x1, y1]] as [number, number][]) {
    const tip = W.CrossSection.square([1, 1], true).translate(c), far = (q: [number, number]) => Math.hypot(q[0] - c[0], q[1] - c[1]);
    for (const q of near.filter((p) => far(p) < CORNER).sort((a, b) => far(a) - far(b))) {
      if (tip.intersect(foot).area() < 0.1 || tip.intersect(less(foot, near.map(under))).area() > 0.1) break;
      bitten.push(q); foot = less(whole, bitten.map(room));
    }
  }
  // (drawn in (y, z), pushed out along x, as a pillar's beam)
  const side: [number, number][] = [[-y1, 0], [y1, 0], [y1, h + slope[1] * y1], ...(slope[0] === slope[1] ? [] : [[0, h] as [number, number]]), [-y1, h - slope[0] * y1]];
  const block = T(R(R(s.extrude(s.polygon(side), LOW_W), [90, 0, 0]), [0, 0, 90]), [-x1, 0, 0]), body = bitten.length ? s.intersection(block, s.extrude(foot, h + 10)) : block;
  // (each stud's round room right through)
  if (low) return s.intersection(body, s.extrude(less(foot, near.map(under)), h + 10));
  // (two rows of eight under it: as many as are whole under it)
  const square = places(on).filter((q) => inside(q, STUD / 2 - 0.2)).length === 16;
  const cavH = t.o.studH + 0.2;
  const tubes = () => { const u = hollowGrid(s, t, foot.offset(-BOTTOM_WALL, 'Miter', 4), (lx, ly) => poseToWorld(on, [lx, ly]) as [number, number], ...by(on), grip, { foot }); return u.tubes ? u.cut.subtract(u.tubes) : u.cut; };
  // (all that isn't left solid, past its outline too: the two outlines a hair apart left loose slivers between them)
  const cells = () => W.CrossSection.square([LOW_W + 2, LOW_L + 2], true).subtract(less(foot, near.map(under)));
  // (upright, each from the tilted top where it is)
  const r = (t.o.studD + t.o.studFit) / 2, off = (q: [number, number]) => bitten.some((b) => Math.hypot(b[0] - q[0], b[1] - q[1]) < R0 + r);
  const studs: [number, number][] = !top ? [] : top === 'middle' ? [[-4, -4], [4, -4], [-4, 4], [4, 4]] : places(top).filter((q) => inside(q, r + 0.4) && !off(q));
  const up = studs.map((q) => T(t.stud(2 * r, t.o.studH + 0.4), [q[0], q[1], h + slope[q[1] < 0 ? 0 : 1] * q[1] - 0.4]));
  return s.difference(s.union([body, ...up]), [T(s.extrude(square ? tubes() : cells(), cavH + 0.01), [0, 0, -0.01])]);
}
