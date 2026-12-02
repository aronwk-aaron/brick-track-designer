// A switch whose points are at the end of its first part (a user's design, 2026-11-30: a 40-stud straight and an R104
// 22.381° curve from one start, built as one piece of track with its points in it and cut in two for the bed):
// - the end by the points joins to the next piece as any other end does: the room for the next piece's rail-end tongues,
//   the clip's hole and the recess round the peg are clear. The branch starts in the main track's end connector; its
//   rails, bed and ballast ran on to the end, and the points' bed lay in the connector: the curved stock rail stood
//   where the next piece's tongue goes, and the hole and the recess were filled;
// - on ballast, the step beside the curve is flat. The second part, read back from its mesh after the cut (kernel.ts
//   flat), came out another shape: the step crumpled, its top pulled down to the hollow's roof, 89 mm3 off.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { kernel } from '../src/geom/kernel';
import { buildDesign, clearBuildCache } from '../src/app/build';
import type { Design } from '../src/app/design';
import { drop, solid } from './assembled.shared';

const DESIGN: Design = JSON.parse(readFileSync(new URL('./fixtures/switch-toe-at-end.btd.json', import.meta.url), 'utf8'));
const withOptions = (o: Design['options']): Design => ({ ...structuredClone(DESIGN), options: { ...DESIGN.options, ...o } });
type W = Awaited<ReturnType<typeof kernel>>;
type Solid = NonNullable<ReturnType<typeof solid>>;

/** The room an end keeps for the next piece, in the end's own frame (x across, y in from the end face, mm): [x0, x1, y0, y1, z0, z1]. */
const ROOM: Record<string, [number, number, number, number, number, number]> = {
  'the hole of the clip': [7, 9, 0.1, 1.2, 0.3, 2.9],
  'the recess beside the peg, left': [-11.6, -10.6, 0.1, 0.6, 0.3, 2.9],
  'the recess beside the peg, right': [-5.4, -4.4, 0.1, 0.6, 0.3, 2.9],
  'the tongue of the next piece beside the left rail': [-19.5, -16.5, 0.2, 3.8, 0.3, 9],
  'the tongue of the next piece beside the right rail': [22.3, 23.2, 0.2, 3.8, 0.3, 9],
};
const EMPTY = Object.fromEntries(Object.keys(ROOM).map((k) => [k, 0]));
/** How much of the parts is in each room of the end at (x, y) studs whose track runs on from it heading h (mm3). */
function inRooms(w: W, ms: Solid[], x: number, y: number, h: number) {
  const out: Record<string, number> = {};
  for (const [name, [x0, x1, y0, y1, z0, z1]] of Object.entries(ROOM)) {
    const box = w.Manifold.cube([x1 - x0, y1 - y0, z1 - z0]).translate([x0, y0, z0]).rotate([0, 0, h]).translate([x * 8, y * 8, 0]);
    out[name] = +ms.reduce((t, m) => { const i = m.intersect(box), v = i.volume(); i.delete(); return t + v; }, 0).toFixed(2);
    box.delete();
  }
  return out;
}

describe('a switch with its points at the end of its first part', { timeout: 300000 }, () => {
  for (const ballast of ['none', 'ballast'] as const) it(`joins at that end as at its others (ballast: ${ballast})`, async () => {
    const w = await kernel();
    clearBuildCache();
    const b = buildDesign(w, withOptions({ ballast })), tracks = b.pieces.filter((p) => /^track/.test(p.name));
    expect(tracks.map((p) => p.name)).toEqual(['track1', 'track2']);
    const ms = tracks.map((p) => solid(w, p.positions)!);
    // (the far end of the straight, an ordinary one: the rooms are where this test takes them to be)
    expect(inRooms(w, ms, -248 - 40, 12, 270), 'the far end of the straight').toEqual(EMPTY);
    expect(inRooms(w, ms, -248, 12, 90), 'the end by the points').toEqual(EMPTY);
    ms.forEach(drop);
    clearBuildCache();
  });
  it('on ballast, the step beside the curve is flat in both parts', async () => {
    const w = await kernel();
    clearBuildCache();
    const b = buildDesign(w, withOptions({ ballast: 'ballast', ballastLeftStuds: 1, ballastRightStuds: 0 })), tracks = b.pieces.filter((p) => /^track/.test(p.name));
    expect(tracks.map((p) => p.name)).toEqual(['track1', 'track2']);
    for (const p of tracks) {
      // (the ballast's faces are flat or upright: one on a slant, wholly between the underside and the step's top, is a crumpled step)
      const P = p.positions;
      let slant = 0;
      for (let i = 0; i < P.length; i += 9) {
        const zs = [P[i + 2], P[i + 5], P[i + 8]];
        if (Math.max(...zs) > 0.01 || Math.min(...zs) < -3.21) continue;
        const ux = P[i + 3] - P[i], uy = P[i + 4] - P[i + 1], uz = P[i + 5] - P[i + 2], vx = P[i + 6] - P[i], vy = P[i + 7] - P[i + 1], vz = P[i + 8] - P[i + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, a = Math.hypot(nx, ny, nz) / 2;
        if (a > 0.05 && Math.abs(nz) / (2 * a) > 0.05 && Math.abs(nz) / (2 * a) < 0.98) slant += a;
      }
      expect(slant, `${p.name}: ${slant.toFixed(1)} mm2 of its ballast on a slant`).toBeLessThan(0.5);
    }
    clearBuildCache();
  });
  // (the same user, 2026-12-02: with Supports under rail ends off, a strip of supports still stood at the cut between the
  // two parts, under the rail tongues there: off now leaves every rail-end support to the slicer, at the cuts too)
  it('with Supports under rail ends off, no track part has rail-end supports, at its ends or at the cut', async () => {
    const w = await kernel();
    const on = buildDesign(w, withOptions({ ballast: 'ballast' })).pieces.filter((p) => /^track/.test(p.name));
    expect(on.some((p) => (p.supports?.length ?? 0) > 0), 'on: the tracks have supports').toBe(true);
    const off = buildDesign(w, withOptions({ ballast: 'ballast', endSupports: false })).pieces.filter((p) => /^track/.test(p.name));
    for (const p of off) expect(p.supports?.length ?? 0, `${p.name}: support triangles`).toBe(0);
    clearBuildCache();
  });
  // (and on ballast the peg and the clip's tab at that cut hang out past its face over nothing of their own part: each
  // held up by a breakaway support reaching to 0.2 under it, as an end connector's are)
  it('on ballast, the peg and clip at the cut have breakaway supports under them', async () => {
    const w = await kernel();
    const tracks = buildDesign(w, withOptions({ ballast: 'ballast' })).pieces.filter((p) => /^track/.test(p.name));
    for (const p of tracks) {
      const S = p.supports ?? new Float32Array();
      let under = 0;
      for (let i = 2; i < S.length; i += 3) if (Math.abs(S[i] - -0.2) < 0.03) under++;
      expect(under, `${p.name}: support vertices 0.2 under the peg or clip`).toBeGreaterThan(0);
    }
    clearBuildCache();
  });
});
