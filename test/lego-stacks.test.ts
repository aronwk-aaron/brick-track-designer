// Raised track on LEGO bricks and plates, on a grade of less than a plate every 16 studs: LEGO goes up in whole plates,
// so a stack there is up to half a plate (1.6 mm) higher or lower than the track, and the build says so (build.ts
// graded). Found: it said nothing. Under track less than a brick up the stacks are LEGO with printed pillars too.
import { describe, expect, it } from 'vitest';
import { buildDesign, clearBuildCache } from '../src/app/build';
import type { Design, PieceOptions } from '../src/app/design';
import { kernel } from '../src/geom/kernel';

/** A straight climbing from h0 to h1 plates over some studs: its LEGO stacks' tops over an even grade (mm), and what's said. */
async function climb(h0: number, h1: number, studs: number, options: Partial<PieceOptions>) {
  clearBuildCache();
  const b = buildDesign(await kernel(), { version: 1, gaugeStuds: 4, options: { legoTrack: 'print', ...options },
    routes: [{ name: 'A', x: 0, y: 0, heading: 0, monoHeight: h0, monoHeightEnd: h1, segs: [{ kind: 'straight', studs }] }] } as Design);
  clearBuildCache();
  const v = b.pieces.find((p) => p.name === 'risers-bought')?.positions ?? new Float32Array(), off: number[] = [];
  // (each stack a box, 12 triangles)
  for (let i = 0; i < v.length; i += 108) {
    let y0 = Infinity, y1 = -Infinity, z = -Infinity;
    for (let k = i; k < i + 108; k += 3) { y0 = Math.min(y0, v[k + 1]); y1 = Math.max(y1, v[k + 1]); z = Math.max(z, v[k + 2]); }
    off.push(z - 3.2 * (h0 + ((h1 - h0) * (y0 + y1)) / 2 / (studs * 8)));
  }
  return { off, said: b.info.warnings.filter((w) => /LEGO stacks/.test(w)) };
}

describe('raised track on LEGO stacks', { timeout: 120000 }, () => {
  for (const [what, h0, h1, studs, raisedOn, stacks, n, worst] of [
    ['1.25%, on LEGO bricks', 2, 5, 96, 'lego', 7, 3, 1.6], ['0.83%, on LEGO bricks', 1, 3, 96, 'lego', 7, 4, 1.1],
    ['0.63%, printed pillars but under a brick up', 0, 2, 128, 'printed', 5, 3, 1.6],
  ] as const) it(`${what}: how many are off the track's height, and by how much`, async () => {
    const { off, said } = await climb(h0, h1, studs, { raisedOn });
    expect(off).toHaveLength(stacks);
    expect(off.filter((d) => Math.abs(d) > 0.5)).toHaveLength(n);
    expect(Math.max(...off.map(Math.abs))).toBeCloseTo(worst, 1);
    expect(said).toHaveLength(1);
    expect(said[0]).toContain(`${n} of the ${stacks} LEGO stacks under raised track are up to ${worst.toFixed(1)} mm higher or lower`);
  });
  it('nothing said where each is at the track\'s height: a plate every 16 studs, or level', async () => {
    for (const [h0, h1] of [[1, 7], [4, 4]]) {
      const { off, said } = await climb(h0, h1, 96, { raisedOn: 'lego' });
      expect(off).toHaveLength(7);
      for (const d of off) expect(Math.abs(d)).toBeLessThan(0.01);
      expect(said).toEqual([]);
    }
  });
});
