// Throw: BrickTracks switch stand (base.ts btEyes): no lever; the slider runs out both sides to an eye in the
// sleeper end's middle row by the stock rail, for BrickTracks' Removable Switch Stand (bought) to sit over, on the
// two studs either side, its peg down in the eye.
import { describe, expect, it } from 'vitest';
import { buildDesign } from '../src/app/build';
import { TEMPLATES } from '../src/app/design';
import { kernel } from '../src/geom/kernel';
import { BT_TAB } from '../src/switch/context';
import { goesTogether, solid } from './assembled.shared';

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
  // (a round peg just under the set size goes through each eye; one a little over it is held all the way round)
  for (const [name, more] of [['Left switch (LEGO)', {}], ['Left switch (LEGO)', { ballast: 'ballast' as const, btEyeHole: 3.8 }], ['Three-way R40', {}], ['Three-way R40', { ballast: 'ballast' as const }]] as const)
    it(`${name}${'ballast' in more ? ' on ballast' : ''}${'btEyeHole' in more ? `, eye hole ${more.btEyeHole}` : ''}: each eye's hole is round, the set size across`, async () => {
      const w = await kernel(), d = structuredClone(TEMPLATES[name]), hole = 'btEyeHole' in more ? more.btEyeHole : BT_TAB.hole;
      const thr = buildDesign(w, { ...d, options: { ...d.options, ...more, throwStyle: 'bricktracks' } }).pieces.filter((p) => /-throw$/.test(p.name));
      const three = name.startsWith('Three-way');
      expect(thr).toHaveLength(three ? 2 : 1);
      for (const p of thr) {
        const m = solid(w, p.positions)!, b = m.boundingBox(), y = (b.min[1] + b.max[1]) / 2;
        expect(m.decompose()).toHaveLength(1);
        // (an eye at each end; a three-way's sliders, one each, at the end away from the middle)
        const ends = [b.min[0] + BT_TAB.eyeX, b.max[0] - BT_TAB.eyeX], eyes = three ? [Math.abs(ends[0]) > Math.abs(ends[1]) ? ends[0] : ends[1]] : ends;
        expect(m.genus()).toBe(eyes.length);
        for (const x of eyes) {
          const peg = (dia: number) => w.Manifold.cylinder(b.max[2] - b.min[2] + 2, dia / 2, dia / 2, 64).translate([x, y, b.min[2] - 1]);
          expect(m.intersect(peg(hole - 0.03)).volume()).toBeLessThan(0.001);
          const held = m.intersect(peg(hole + 0.15)), free: number[] = [];
          for (let a = 0; a < 360; a += 15) {
            const at = (a * Math.PI) / 180, r = hole / 2;
            if (held.intersect(w.Manifold.cube([0.3, 0.3, 40], true).translate([x + r * Math.cos(at), y + r * Math.sin(at), b.min[2]])).volume() < 0.01) free.push(a);
          }
          expect(free).toEqual([]);
        }
      }
    });
  for (const [name, more] of [['Left switch (LEGO)', {}], ['Right switch (LEGO)', { bladeStyle: 'sprung' as const }], ['Left switch (BrickTracks R104)', { legoTrack: 'print' as const }],
    // (on ballast the slider goes in over the ballast's step; simple blades' tall posts along their groove out to an eye)
    ['Left switch (LEGO)', { bladeStyle: 'simple' as const, ballast: 'ballast' as const }], ['Left switch (BrickTracks R104)', { legoTrack: 'print' as const, bladeStyle: 'simple' as const }], ['Left switch (BrickTracks R104)', { legoTrack: 'print' as const, bladeStyle: 'simple' as const, ballast: 'buddy' as const }]] as const)
    it(`${name}${'bladeStyle' in more ? `, ${more.bladeStyle} blades` : ''}${'ballast' in more ? `, on ${more.ballast}` : ''} with the stand's eyes goes together`, async () => {
      const d = structuredClone(TEMPLATES[name]);
      await goesTogether(name, { ...d, options: { ...d.options, ...more, throwStyle: 'bricktracks' } });
    });
  // (a stand has two positions: a three-way's blades each on a slider of their own, whatever Three-way switches worked by
  // says, each out to an eye on its own side: a stand each side)
  for (const [what, more] of [['two levers set', {}], ['one lever set', { threeWayLevers: 1 as const }], ['rigid blades', { bladeStyle: 'simple' as const }], ['on ballast', { ballast: 'ballast' as const }]] as const)
    it(`a three-way, ${what}: a slider to each side's eye, no levers, and it goes together`, async () => {
      const t = structuredClone(TEMPLATES['Three-way R40']), d = { ...t, options: { ...t.options, ...more, throwStyle: 'bricktracks' as const } };
      const b = buildDesign(await kernel(), structuredClone(d));
      expect(b.pieces.map((p) => p.name).filter((n) => /lever|bracket|-spring$/.test(n))).toEqual([]);
      const thr = b.pieces.filter((p) => /-throw$/.test(p.name)).map((p) => box(p.positions)).sort((a, c) => a[0] - c[0]);
      expect(thr).toHaveLength(2);
      expect(b.info.warnings.filter((w) => !/experimental/.test(w))).toEqual([]);
      await goesTogether(`three-way, ${what}`, d);
    });
  // (a nail switch, and so this: no arm, so none of an arm's hollow's tubes loose beside the ballast)
  for (const throwStyle of ['nail', 'bricktracks'] as const) it(`Three-way R104 on ballast, ${throwStyle}: nothing loose`, async () => {
    const t = structuredClone(TEMPLATES['Three-way R104']);
    await goesTogether('Three-way R104', { ...t, options: { ...t.options, throwStyle, ballast: 'ballast' } });
  });
});
