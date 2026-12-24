// The check that no cut path cuts a stud (cutpaths.shared.ts studsCut), on studs made for it: one shaved by a hair is
// found; one that only comes to a hair of the cut is whole, and isn't.
import { expect, it } from 'vitest';
import type { Design } from '../src/app/design';
import { arena, kernel } from '../src/geom/kernel';
import { type laidPaths, studsCut } from './cutpaths.shared';

it('a stud shaved 0.03 mm by a cut path is found, a whole one 0.03 mm from it isn\'t', async () => {
  const w = await kernel(), R = 2.49;
  /** What's said of a stud whose middle is off the cut (x 0) by d (mm), cut there if it reaches it; turn: how its corners lie. */
  const said = (d: number, turn: number, sides: number) => arena(w, () => {
    const cut = w.Manifold.cylinder(1.8, R, R, sides).rotate([0, 0, turn]).translate([-d, 40, 3.2]).intersect(w.Manifold.cube([40, 80, 20]).translate([-40, 0, 0]));
    const bed = w.Manifold.cube([30, 60, 3.2]).translate([-30, 10, 0]), g = w.Manifold.union([bed, cut]).getMesh(), P = new Float32Array(g.triVerts.length * 3);
    g.triVerts.forEach((v, k) => { for (let j = 0; j < 3; j++) P[3 * k + j] = g.vertProperties[v * g.numProp + j]; });
    const built = { pieces: [{ name: 'track1', positions: P }], overlay: { cutting: { grid: [0, 0, 0] } } } as unknown as Parameters<typeof laidPaths>[1];
    return studsCut({ expert: { cutPaths: [{ id: 'c', pts: [[0, 0], [0, 10]] }] } } as unknown as Design, built);
  }, () => []);
  // (what's found, as it was before the whole ones were told apart: not each depth at each turn)
  for (const sides of [32, 48]) {
    expect(said(R - 0.03, 0, sides), `shaved, ${sides} sides`).toHaveLength(1);
    expect(said(R - 0.1, 0, sides), `cut, ${sides} sides`).toHaveLength(1);
    for (const turn of [0, 1.5, 3, 4.5]) for (const clear of [0.03, 0.06, 0.1]) expect(said(R + clear, turn, sides), `whole, ${clear} mm clear, ${sides} sides, turned ${turn}`).toEqual([]);
  }
});
