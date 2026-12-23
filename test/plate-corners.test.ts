// Where two baseplate cuts cross, no peg or rail-end tongue is shared out among three or four parts (geom/cutter.ts
// cutPiece, between). Found: on ballast, cut at 32-stud baseplates, a peg stood right on the corner where four parts
// meet: 38 mm3 of the one part's peg in another, and 9 of it in each of the other two.
import { describe, expect, it } from 'vitest';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { type Design, OPTION_DEFAULTS, type PieceOptions, TEMPLATES } from '../src/app/design';
import { arena, kernel } from '../src/geom/kernel';
import { drop, mates, overlaps, parts } from './assembled.shared';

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
