// A long tie, square to its own track, stops where another track has come to its end in that part (geom/crossing.ts
// longTie). Found: on the double turnout of R104 and R120 a straight's sleeper ran on to where the curve beside it
// would have been, past the curve's end, and stood in the next part's sleeper there: 480 mm3 of one part in another.
import { describe, expect, it } from 'vitest';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { OPTION_DEFAULTS, type PieceOptions, TEMPLATES } from '../src/app/design';
import { arena, kernel } from '../src/geom/kernel';
import { drop, overlaps, parts } from './assembled.shared';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;

describe('long ties and the ends of the tracks beside', { timeout: 900000 }, () => {
  for (const name of ['Double turnout R104 and R120, right', 'T-junction R104 and R120']) it(`${name}: no sleeper of one part in another's`, async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const w = await kernel(), d = structuredClone(TEMPLATES[name]), o = { ...APP, ...d.options };
      clearBuildCache();
      const b = buildDesign(w, d);
      clearBuildCache();
      const ps = parts(w, b.pieces.filter((p) => /^track|-base/.test(p.name))).parts;
      try {
        const found = arena(w, () => overlaps(w, ps, o), () => []);
        // (a sleeper's end in another's is hundreds of mm3; these templates have a few corners and joints up to some tens
        // yet, each a fault of its own: said, not checked here)
        if (found.length) console.warn(`${name}: ${found.join('; ')}`);
        expect(found.filter((q) => Number(/overlap: ([\d.]+) mm3/.exec(q)![1]) > 100)).toEqual([]);
      } finally { for (const q of ps) drop(q.m); }
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
});
