import type { ManifoldToplevel } from 'manifold-3d';
import type { Piece } from './build';
import type { FreeItem } from './freeparts';
import { moveOf } from './throwview';
// (expert, stage 4) A rail or sleeper laid by hand through a switch's points: it's fixed to the part, and the blades (or
// the slider, or the lever) run into it. It's the person's own, so it's left as laid, and said (build.ts freeLeftovers).
type Man = InstanceType<ManifoldToplevel['Manifold']>;

/** (mm3) Less in a moving part than this is a touch, not something in its way. */
const TOUCH = 0.5;
/** How far over each points' parts are tried, from as assembled to the other end. */
const STEPS = [0, 0.25, 0.5, 0.75, 1];

/** A moving part f of the way over. */
function movedTo(m: Man, p: Piece, f: number): Man {
  const v = moveOf(p, f), [x, y, z] = v.about;
  if (!v.deg) return m.translate(v.shift);
  // (about the vertical, a blade; about a level axis, a lever: turned to lie along y, swung, and turned back)
  if (v.axis[2]) return m.translate([-x, -y, -z]).rotate([0, 0, v.deg]).translate([x, y, z]);
  const phi = (Math.atan2(-v.axis[0], v.axis[1]) * 180) / Math.PI;
  return m.translate([-x, -y, -z]).rotate([0, 0, -phi]).rotate([0, v.deg, 0]).rotate([0, 0, phi]).translate([x, y, z]);
}

/**
 * The points something laid by hand (laid: each as it joins the parts) is in the way of, wherever their blades, slider and
 * lever are from one end to the other: where they are (mm), and what the build says.
 */
export function freeInPoints(w: ManifoldToplevel, pieces: Piece[], laid: { kind: FreeItem['kind']; solid: Man }[]): { at: [number, number]; text: string }[] {
  const hit = new Map<string, { kinds: Set<string>; parts: Set<string> }>();
  const boxes = laid.map((q) => q.solid.boundingBox());
  for (const p of pieces) {
    if (!p.set || !p.positions.length) continue;
    const P = p.positions, lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
    for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 2; k++) { lo[k] = Math.min(lo[k], P[i + k]); hi[k] = Math.max(hi[k], P[i + k]); }
    // (8: more than any of them moves on the plan, but for a lever, whose knob swings 20 or so)
    const by = p.hinge ? 24 : 8, near = laid.filter((_, k) => [0, 1].every((j) => boxes[k].min[j] < hi[j] + by && boxes[k].max[j] > lo[j] - by));
    if (!near.length) continue;
    const mesh = new w.Mesh({ numProp: 3, vertProperties: new Float32Array(P), triVerts: new Uint32Array(P.length / 3).map((_, i) => i) });
    mesh.merge();
    const m = new w.Manifold(mesh);
    if (m.status() !== 'NoError') continue;
    // (the points on tines, one part that isn't said how it turns, and a spring: as assembled)
    const places = (p.turn?.swing || p.slide || p.hinge ? STEPS : [0]).map((f) => movedTo(m, p, f));
    for (const q of near) {
      if (!places.some((x) => x.intersect(q.solid).volume() > TOUCH)) continue;
      const h = hit.get(p.set) ?? { kinds: new Set<string>(), parts: new Set<string>() };
      h.kinds.add(q.kind); h.parts.add(p.hinge ? 'lever' : p.slide ? 'slider' : /-spring$/.test(p.name) ? 'spring' : 'blades');
      hit.set(p.set, h);
    }
  }
  return [...hit].map(([key, { kinds, parts }]) => {
    const at = key.split(',').map(Number) as [number, number], which = ['blades', 'slider', 'lever', 'spring'].filter((x) => parts.has(x));
    const what = kinds.size > 1 ? 'a rail and a sleeper laid by hand' : `a ${[...kinds][0]} laid by hand`;
    return { at, text: `the points at ${(at[0] / 8).toFixed(0)}, ${(at[1] / 8).toFixed(0)} (studs) have ${what} in the way of their ${which.length > 1 ? `${which.slice(0, -1).join(', ')} and ${which[which.length - 1]}` : which[0]}: they can't be thrown; end it short of the points, or move it` };
  });
}
