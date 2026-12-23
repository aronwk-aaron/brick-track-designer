// Where two baseplate cuts cross, no peg or rail-end tongue is shared out among three or four parts (geom/cutter.ts
// cutPiece, between). Found: on ballast, cut at 32-stud baseplates, a peg stood right on the corner where four parts
// meet: 38 mm3 of the one part's peg in another, and 9 of it in each of the other two.
import { describe, expect, it } from 'vitest';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { type Design, OPTION_DEFAULTS, type PieceOptions, TEMPLATES } from '../src/app/design';
import { arena, kernel } from '../src/geom/kernel';
import { drop, mates, overlaps, parts, prints } from './assembled.shared';
import { partStuds } from './studs-apart.shared';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;

const straight = { name: 'A', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight' as const, studs: 48 }] };
const curve = { name: 'B', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight' as const, studs: 24 }, { kind: 'curve' as const, radius: 40, angle: 45 }] };

describe('baseplate cuts that cross', { timeout: 600000 }, () => {
  // (long track in parts that fill the bed: cut at every baseplate edge it crosses, and along the one it lies on)
  const cases: [string, Design['routes'], Partial<PieceOptions>][] = [
    ['a straight along a baseplate\'s edge, on ballast', [straight], { ballast: 'ballast' }], ['the same, with the buddy layer and axles', [straight], { ballast: 'buddy', joint: 'axle' }],
    ['the same, dovetails', [straight], { ballast: 'ballast', joint: 'dovetail' }], ['a curve off the edge, on ballast', [curve], { ballast: 'ballast' }], ['the switch on ballast', TEMPLATES['Left switch (LEGO)'].routes, { ballast: 'ballast' }],
  ];
  for (const [name, routes, more] of cases) it(`${name}: no part in another, and they go together`, async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const w = await kernel(), o = { ...APP, legoTrack: 'print' as const, splitTrack: 'bed' as const, baseplate: 32, ...more };
      clearBuildCache();
      const b = buildDesign(w, { version: 1, gaugeStuds: 4, routes: structuredClone(routes), options: o });
      clearBuildCache();
      const track = b.pieces.filter((p) => /^track|-base/.test(p.name));
      expect(track.length).toBeGreaterThan(3);
      const ps = parts(w, track).parts;
      try { expect(arena(w, () => [...overlaps(w, ps, o), ...mates(w, ps, o)], () => []).join('; ')).toBe(''); } finally { for (const q of ps) drop(q.m); }
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
});

// Two parts beside each other share no corner of bed, nor two levers' housings back to back (app/build.ts cornersGiven).
// Found, in templates as they come: a narrow-gauge curve's sleeper with its corner in the end of the standard track beside
// it (5 mm3), two connectors' corners in each other where two tracks part (9 mm3), and the housings of two switches 15.94
// studs apart half a mm in each other all along their ends (38 mm3): the parts couldn't both go down on the baseplate.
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
