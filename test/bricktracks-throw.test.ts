// Throw: BrickTracks switch stand (base.ts btEyes): no lever; the slider runs out both sides to an eye in the
// sleeper end's middle row by the stock rail, for BrickTracks' Removable Switch Stand (bought) to sit over, on the
// two studs either side, its peg down in the eye.
import { describe, expect, it } from 'vitest';
import { buildDesign } from '../src/app/build';
import { TEMPLATES } from '../src/app/design';
import { kernel } from '../src/geom/kernel';
import { goesTogether } from './assembled.shared';

const box = (P: ArrayLike<number>) => {
  let x0 = Infinity, x1 = -Infinity;
  for (let i = 0; i < P.length; i += 3) { x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); }
  return [x0, x1];
};

describe('Throw: BrickTracks switch stand', { timeout: 600000 }, () => {
  it('a switch has no lever, and its slider reaches out past both stock rails to the eyes', async () => {
    const d = structuredClone(TEMPLATES['Left switch (LEGO)']);
    const b = buildDesign(await kernel(), { ...d, options: { ...d.options, throwStyle: 'bricktracks' } });
    const names = b.pieces.map((p) => p.name);
    expect(names.filter((n) => /lever|bracket|-spring$/.test(n))).toEqual([]);
    const thr = b.pieces.filter((p) => /-throw$/.test(p.name));
    expect(thr).toHaveLength(1);
    // (from the eye one side to the other's: the stock rails 40 apart, the eyes on the first stud column past each, 56)
    const [x0, x1] = box(thr[0].positions);
    expect(x1 - x0).toBeGreaterThan(56);
    expect(b.info.warnings.filter((w) => !/experimental/.test(w))).toEqual([]);
  });
  for (const [name, more] of [['Left switch (LEGO)', {}], ['Right switch (LEGO)', { bladeStyle: 'sprung' as const }], ['Left switch (BrickTracks R104)', { legoTrack: 'print' as const }]] as const)
    it(`${name}${'bladeStyle' in more ? `, ${more.bladeStyle} blades` : ''} with the stand's eyes goes together`, async () => {
      const d = structuredClone(TEMPLATES[name]);
      await goesTogether(name, { ...d, options: { ...d.options, ...more, throwStyle: 'bricktracks' } });
    });
});
