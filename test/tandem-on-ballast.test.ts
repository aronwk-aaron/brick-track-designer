// The tandem three-way on ballast: its first branch's rail runs between its second points' stock rails, and on ballast that
// rail's foot flares out above the bed, so the second points' plates and posts had no room beside it: a blade was built
// 86 to 96 mm3 in the track, and the build said the points couldn't work. Now the slider's moved a stud or two on from the
// toe, where that rail's further in (switch/network.ts); and the first points aren't said to have no room for a second
// set whose plates start further on than its toe.
import { describe, expect, it } from 'vitest';
import { type PieceOptions, TEMPLATES } from '../src/app/design';
import { goesTogether } from './assembled.shared';
import { warningsOf } from './warnings.shared';

const name = 'Three-way switch (tandem, two throws)';
describe('the tandem three-way on ballast', { timeout: 600000 }, () => {
  for (const options of [{ ballast: 'ballast', bladeStyle: 'simple' }, { ballast: 'ballast', bladeStyle: 'prototype' }, { ballast: 'ballast', bladeStyle: 'sprung' }, { ballast: 'buddy', bladeStyle: 'simple' }] as Partial<PieceOptions>[])
    it(`${options.bladeStyle} blades, ${options.ballast}: goes together, every blade clear of the track all the way over, and nothing said to be in their way`, async () => {
      const d = structuredClone(TEMPLATES[name]);
      d.options = { ...d.options, ...options };
      await goesTogether(name, d);
      const { warnings } = await warningsOf({ ...d, options: { ...d.options, printBedX: 400, printBedY: 400 } });
      expect(warnings.filter((q) => /between their stock rails|no room for their blades/.test(q))).toEqual([]);
    });
});
