// Two parts beside each other share no corner of bed, nor two levers' housings back to back (app/build.ts cornersGiven).
// Found, in templates as they come: a narrow-gauge curve's sleeper with its corner in the end of the standard track beside
// it (5 mm3), two connectors' corners in each other where two tracks part (9 mm3), and the housings of two switches 15.94
// studs apart half a mm in each other all along their ends (38 mm3): the parts couldn't both go down on the baseplate.
import { describe, expect, it } from 'vitest';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { OPTION_DEFAULTS, type PieceOptions, TEMPLATES } from '../src/app/design';
import { arena, kernel } from '../src/geom/kernel';
import { drop, overlaps, parts, prints } from './assembled.shared';
import { partStuds } from './studs-apart.shared';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;

describe('corners of bed between two parts', { timeout: 600000 }, () => {
  for (const name of ['Narrow-gauge crossing 45° left over one standard track', 'Double turnout R56 and R40, right']) it(`${name}: no part's bed in another's`, async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const w = await kernel(), d = structuredClone(TEMPLATES[name]), o = { ...APP, ...d.options };
      clearBuildCache();
      const track = buildDesign(w, d).pieces.filter((p) => /^track/.test(p.name));
      clearBuildCache();
      const ps = parts(w, track).parts;
      try { expect(arena(w, () => overlaps(w, ps, o), () => []).join('; ')).toBe(''); } finally { for (const q of ps) drop(q.m); }
      // (each still one solid, and no stud left in part where a corner's gone)
      expect(track.flatMap((p) => arena(w, () => prints(w, p, o.printBedX!, o.printBedY!), () => [])).join('; ')).toBe('');
      expect(track.flatMap((p) => partStuds(w, p, { studD: 4.8, studFit: 0.18 })).join('; ')).toBe('');
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
});
