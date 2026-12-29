// A switch cut across for a small print bed is cut once at each tie (switch/base.ts baseCuts). Found: LEGO's switch on a
// 180 mm bed, asked for in six parts with only two ties to cut at, was cut at each of them two or three times: six files
// where there are three parts, the other three nothing but loose rail tongues, a peg and a clip, standing in the real
// parts' joints (85 to 590 mm3 in each other).
import { describe, expect, it } from 'vitest';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { type Design, OPTION_DEFAULTS, type PieceOptions, TEMPLATES } from '../src/app/design';
import { arena, kernel } from '../src/geom/kernel';
import { drop, mates, overlaps, parts, prints } from './assembled.shared';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;

describe('a switch on a small print bed', { timeout: 600000 }, () => {
  const cases: [string, number, Partial<PieceOptions>][] = [['180 mm', 180, {}], ['180 mm, on ballast', 180, { ballast: 'buddy' }], ['150 mm', 150, {}]];
  for (const [name, bed, options] of cases) it(`the LEGO switch, ${name}: every part one solid, none in another, and they go together`, async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const w = await kernel(), o = { ...APP, legoTrack: 'print' as const, printBedX: bed, printBedY: bed, ...options };
      clearBuildCache();
      const b = buildDesign(w, { ...structuredClone(TEMPLATES['Left switch (LEGO)']), options: o } as Design);
      clearBuildCache();
      const track = b.pieces.filter((p) => /-base\d*$/.test(p.name));
      expect(track.length).toBeGreaterThan(1);
      const ps = parts(w, track).parts;
      try {
        expect(arena(w, () => [...overlaps(w, ps, o), ...mates(w, ps, o)], () => []).join('; ')).toBe('');
        expect(track.flatMap((p) => arena(w, () => prints(w, p, bed, bed), () => [])).filter((q) => !/print bed/.test(q)).join('; ')).toBe('');
        // (each has track in it: a file of tongues and pegs alone was 1000 mm3 or so)
        for (const q of ps) expect(q.m.volume(), q.p.name).toBeGreaterThan(5000);
      } finally { for (const q of ps) drop(q.m); }
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
  // (the stepped cuts that fit it to the bed cut two bits off with a gap round them, 136 and 6 mm3, loose in two of its
  // parts' files: they go back on the part across the gap. It's built in blocks: what fills the gap keeps clear of the next
  // block's rail, 62 mm3 of it once)
  for (const name of ['Single pass-through crossover R40, left']) it(`${name}, 150 mm: nothing loose in any part, and none in another`, async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const w = await kernel(), o = { ...APP, ...TEMPLATES[name].options, printBedX: 150, printBedY: 150 };
      clearBuildCache();
      const track = buildDesign(w, { ...structuredClone(TEMPLATES[name]), options: o } as Design).pieces.filter((p) => /^track|-base/.test(p.name));
      clearBuildCache();
      const ps = parts(w, track).parts;
      try {
        // (some of them don't fit a bed this small, as the build says)
        expect(track.flatMap((p) => arena(w, () => prints(w, p, 150, 150), () => [])).filter((q) => !/print bed/.test(q)).join('; ')).toBe('');
        expect(arena(w, () => overlaps(w, ps, o), () => []).join('; ')).toBe('');
      } finally { for (const q of ps) drop(q.m); }
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
});
