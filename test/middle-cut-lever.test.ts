// A set of tracks too big for the print bed isn't cut across its middle through a lever or its slider (app/build.ts
// middleCut), as no other cut is. Found: 'Yard R40, three tracks, right' as it comes: the cut went through its second
// switch's lever, one of the lever's two ears and a corner of its housing a part of their own (879 mm3).
import { describe, expect, it } from 'vitest';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { OPTION_DEFAULTS, type PieceOptions, TEMPLATES } from '../src/app/design';
import { arena, kernel } from '../src/geom/kernel';
import { prints, railFaults, solid } from './assembled.shared';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;

describe('the cut across the middle of a set of tracks', { timeout: 600000 }, () => {
  it('Yard R40, three tracks, right: each lever in one part', async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const w = await kernel(), d = structuredClone(TEMPLATES['Yard R40, three tracks, right']), o = { ...APP, ...d.options };
      clearBuildCache();
      const b = buildDesign(w, d), track = b.pieces.filter((p) => /^track|-base/.test(p.name)), levers = b.pieces.filter((p) => p.hinge);
      clearBuildCache();
      expect(levers.length).toBe(2);
      // (at its pivot's height round it there's only its ears, both one part's)
      for (const l of levers) {
        const [x, y, z] = l.hinge!.at, by = track.filter((p) => arena(w, () => solid(w, p.positions)!.intersect(w.Manifold.cube([16, 16, 2], true).translate([x, y, z])).volume() > 1, () => []));
        expect(by.length, `${l.name}'s ears are in ${by.map((p) => p.name).join(' and ')}`).toBe(1);
      }
      expect(railFaults(w, track).filter((q) => /sliver/.test(q)).join('; ')).toBe('');
      expect(track.flatMap((p) => arena(w, () => prints(w, p, o.printBedX!, o.printBedY!), () => [])).join('; ')).toBe('');
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
});
