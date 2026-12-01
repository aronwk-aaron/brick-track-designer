// A sound part comes out the same whichever order its solids are joined in. Built again with every union's solids in
// the opposite order (geom/scad.ts Scad.reversed, for this test only), each part of these designs has the volume and
// the box it had. Where two solids lie flush on each other (a bed's end on its end connector's back, a rail's cut end
// on the small block beside the left rail tongue) the kernel joins them one way or the other by the last digit, and
// the part differed with the order: by 15.7 mm3 on 'Switch R72 right', 1.0 on an R40 curve of the oval, 0.6 on
// 'Crossing 45° right' and 'Double turnout R56 and R40, right' (the last two designs here were the same already).
// Both are rooted now: the bed runs on 0.05 into its end connectors, the rails into that block as into their tongues
// (crossing.ts bedEnds, rooted). A design that fails here has another such pair of faces: find it by building it both
// ways and looking where the two differ, and root the one in the other; don't widen the tolerance.
// (The bodies themselves too, not only their volumes: the two cut level every 0.2 mm, what only one of them has at each
// height, added up, under BODY_TOL. Equal volumes hid different bodies: on 'Yard R148, three tracks, right' track3 a hole
// through the bed beside the fan's seam one way, four anti-stud tubes there the other, 111 mm3 each way, the volumes
// 0.2 apart before the edge rim came back. fixtures/union-order-known.json: every part of the templates and test
// fixtures that differed so on main 53ded2d (every design built both ways; mm3 by the cuts); a part
// listed there is left out of both checks here, so a new one fails. Take a part off the list when it's fixed)
// (Not yet the same both ways, and not here: where two tracks' ends lie side by side, one's end connector and bed
// against the next one's: 'Compact corner R56 left', 'Yard R148, three tracks, left'.)
import fs from 'node:fs';
import type { Manifold } from 'manifold-3d';
import { describe, expect, it } from 'vitest';
import { kernel } from '../src/geom/kernel';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { OPTION_DEFAULTS, type PieceOptions, TEMPLATES } from '../src/app/design';
import { Scad } from '../src/geom/scad';
import { solid } from './assembled.shared';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;
const NAMES = ['Switch R72 right', 'Crossing 45° right', 'Oval (LEGO R40)', 'Double turnout R56 and R40, right', 'Wye R40, 8-stud spacing', 'Curve R40, 5.62°', 'Rails taken out one at a time', 'Rails and sleepers laid by hand', 'Yard R148, three tracks, right', 'Points, one blade longer', 'Connectors set by hand', 'Labels placed by hand', 'Ballast edges and stud-off areas by hand'];
type Part = [name: string, volume: number, box: number[], body?: Manifold];
const KNOWN: Record<string, Record<string, number>> = JSON.parse(fs.readFileSync(new URL('./fixtures/union-order-known.json', import.meta.url), 'utf8'));
// (cut level every 0.2 mm, off the round heights: not the 3D booleans of the two, which of two near-same solids aren't
// exact ('Double turnout R56 and R40, right' track5: 1.25 mm3 by them, 0.002 by the cuts). Under BODY_TOL: hairs of a
// tenth of a mm3 along a bottom edge (0.12 on 'Switch R72 right' track1, 0.24 on the yard's track1) pass; a hole through a
// bed doesn't)
const BODY_TOL = 0.5;
/**
 * A part's volume from its file's own triangles: what's printed. (Not the file read back as a solid: read back, the
 * kernel tidies it, and on hairs along a bottom edge that can add a film one way and not the other: the yard's track1,
 * its two files 0.01 mm3 apart, read back 0.07 apart once the parts before it were made another way. Aaron, 2026-12-01.
 * The bodies are still compared as solids, below.)
 */
const fileVolume = (P: Float32Array) => { let v = 0; for (let i = 0; i < P.length; i += 9) v += P[i] * (P[i + 4] * P[i + 8] - P[i + 5] * P[i + 7]) - P[i + 1] * (P[i + 3] * P[i + 8] - P[i + 5] * P[i + 6]) + P[i + 2] * (P[i + 3] * P[i + 7] - P[i + 4] * P[i + 6]); return v / 6; };
const bodyDiff = (A: Manifold, B: Manifold): [number, number, number] => {
  const a = A.boundingBox(), b = B.boundingBox(), z1 = Math.max(a.max[2], b.max[2]);
  let v = 0, worst = 0, wz = 0;
  for (let z = Math.min(a.min[2], b.min[2]) + 0.1137; z < z1; z += 0.2) {
    const sa = A.slice(z), sb = B.slice(z), x = sa.subtract(sb), y = sb.subtract(sa), ar = x.area() + y.area();
    v += ar * 0.2;
    if (ar > worst) { worst = ar; wz = z; }
    sa.delete(); sb.delete(); x.delete(); y.delete();
  }
  return [v, worst, wz];
};

describe('parts are the same whichever order their solids are joined in', { timeout: 1200000 }, () => {
  for (const name of NAMES)
    it(`${name}: every part's volume, box and body the same with every union reversed`, async () => {
      const saved = { ...OPTION_DEFAULTS };
      Object.assign(OPTION_DEFAULTS, APP);
      try {
        const w = await kernel();
        const parts = (reversed: boolean): Part[] => {
          clearBuildCache();
          Scad.reversed = reversed;
          try {
            return buildDesign(w, structuredClone(TEMPLATES[name])).pieces.map((p) => {
              const m = p.positions?.length ? solid(w, p.positions) : undefined;
              if (!m) return [p.name, p.positions?.length ? -1 : 0, []];
              const bb = m.boundingBox(), v = fileVolume(p.positions);
              return [p.name, v, [...bb.min, ...bb.max], m];
            });
          } finally { Scad.reversed = false; }
        };
        const a = parts(false), b = parts(true);
        expect(b.map((p) => p[0])).toEqual(a.map((p) => p[0]));
        a.forEach(([n, v, box, A], k) => {
          if (KNOWN[name]?.[n] !== undefined) return;
          expect(Math.abs(b[k][1] - v), `${n}'s volume: ${v.toFixed(2)} as built, ${b[k][1].toFixed(2)} reversed`).toBeLessThan(0.05);
          box.forEach((x, i) => expect(Math.abs(b[k][2][i] - x), `${n}'s box`).toBeLessThan(0.011));
          const B = b[k][3];
          if (A && B) {
            const [d, worst, z] = bodyDiff(A, B);
            expect(d, `${n}'s body: ${d.toFixed(2)} mm3 in only one of the two (most at z ${z.toFixed(2)}: ${worst.toFixed(2)} mm2)`).toBeLessThan(BODY_TOL);
          }
        });
        for (const p of [...a, ...b]) p[3]?.delete();
      } finally { Scad.reversed = false; Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
    });
});
