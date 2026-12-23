// A switch with one track drawn on past the other's end is cut for the bed where only the tracks that reach the cut are
// (switch/base.ts baseCuts, cutRails). Found: past the branch's end each cut gave the branch's rails tongues too, a peg
// and a clip, loose in the air at the branch's end. And where the whole of it is cut to fit the bed, no cut is so near the
// shorter track's end that its end connector is a part of its own (app/build.ts endsInside).
import { describe, expect, it } from 'vitest';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { type Design, OPTION_DEFAULTS, type PieceOptions, TEMPLATES } from '../src/app/design';
import { arena, kernel } from '../src/geom/kernel';
import { drop, mates, overlaps, parts, prints, railFaults } from './assembled.shared';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;
const LEGO = [{ kind: 'curve' as const, radius: 40, angle: 36.8699 }, { kind: 'curve' as const, radius: 40, angle: -14.3699 }];

describe('a switch with one track longer than the other', { timeout: 600000 }, () => {
  const cases: [string, number, Design['routes'][number]['segs'], Partial<PieceOptions>][] = [
    ['the straight on to 96 studs', 96, LEGO, {}], ['the same on ballast', 96, LEGO, { ballast: 'ballast' }],
    ['the branch 48 studs longer', 32, [...LEGO, { kind: 'straight', studs: 48 }], {}],
    // (cut to fit the bed 16 mm before the straight's end: its end connector a part of its own, in two pieces, 1379 and 625 mm3)
    ['the R56 switch with its turnout curve', 32, [{ kind: 'curve', radius: 56, angle: 31.891 }, { kind: 'curve', radius: 56, angle: 58.109 }], {}],
    ['the branch a quarter circle', 40, [{ kind: 'curve', radius: 72, angle: 90 }], {}],
  ];
  for (const [name, studs, branch, more] of cases) it(`${name}: every part one solid, none in another, and they go together`, async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const w = await kernel(), o = { ...APP, legoTrack: 'print' as const, ...more };
      clearBuildCache();
      const b = buildDesign(w, { version: 1, gaugeStuds: 4, options: o, routes: [{ name: 'Straight', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs }] }, { name: 'Branch', x: 0, y: 0, heading: 0, segs: branch }] });
      clearBuildCache();
      const track = b.pieces.filter((p) => /^track|-base/.test(p.name));
      expect(b.info.warnings.filter((q) => /print bed/.test(q)).join('; ')).toBe('');
      const ps = parts(w, track).parts;
      try {
        expect(track.flatMap((p) => arena(w, () => prints(w, p, o.printBedX, o.printBedY), () => [])).join('; ')).toBe('');
        expect(arena(w, () => [...overlaps(w, ps, o), ...mates(w, ps, o)], () => []).join('; ')).toBe('');
      } finally { for (const q of ps) drop(q.m); }
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
});

// (the same in a section, a set of tracks built together: one connector of the set was two parts of its own, 821 mm3 and
// less, held to the rest by its rails' tongues alone)
describe('a set of tracks cut to fit the bed', { timeout: 600000 }, () => {
  it('Compact corner R56 left: no part a sliver, none loose', async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const w = await kernel(), d = structuredClone(TEMPLATES['Compact corner R56 left']), o = { ...APP, ...d.options };
      clearBuildCache();
      const track = buildDesign(w, d).pieces.filter((p) => /^track|-base/.test(p.name));
      clearBuildCache();
      expect(track.flatMap((p) => arena(w, () => prints(w, p, o.printBedX!, o.printBedY!), () => [])).join('; ')).toBe('');
      expect(railFaults(w, track).filter((q) => /sliver/.test(q)).join('; ')).toBe('');
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
});
