// A track cut in two down its middle to fit the bed has half its end connector on either side of the cut. On sleepers the
// half between the rails is held by one of them only, so one half came out loose, 371 mm3: it goes with the other half,
// on the part across the cut (app/build.ts cutContext rehome), which has what holds it.
import { describe, expect, it } from 'vitest';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { OPTION_DEFAULTS, type PieceOptions, TEMPLATES } from '../src/app/design';
import { arena, kernel } from '../src/geom/kernel';
import { drop, mates, overlaps, parts, prints } from './assembled.shared';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;

describe('a track cut down its middle through its end connector', { timeout: 600000 }, () => {
  it('Three-way switch on a 150 mm bed: nothing loose in its parts, and they go together', async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const w = await kernel(), d = structuredClone(TEMPLATES['Three-way switch']), o = { ...APP, ...d.options, printBedX: 150, printBedY: 150 };
      clearBuildCache();
      const track = buildDesign(w, { ...d, options: o }).pieces.filter((p) => /-base/.test(p.name));
      clearBuildCache();
      const ps = parts(w, track).parts;
      try {
        // (its frogs' part doesn't fit a bed this small, as the build says)
        expect(track.flatMap((p) => arena(w, () => prints(w, p, 256, 256), () => [])).join('; ')).toBe('');
        expect(arena(w, () => [...overlaps(w, ps, o), ...mates(w, ps, o)], () => []).join('; ')).toBe('');
      } finally { for (const q of ps) drop(q.m); }
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
});
