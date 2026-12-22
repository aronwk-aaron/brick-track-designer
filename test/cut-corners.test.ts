// Where two cuts cross by a rail or a peg (a switch on a small print bed), no joint is shared out among three parts:
// cutter.ts cutPiece, between. Found: LEGO's switch on a 180 mm bed had rail-end tongues and pegs of one part in
// another, 85 to 590 mm3, in seven pairs of its six parts.
import { describe, expect, it } from 'vitest';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { type Design, OPTION_DEFAULTS, type PieceOptions, TEMPLATES } from '../src/app/design';
import { arena, kernel } from '../src/geom/kernel';
import { drop, mates, overlaps, parts } from './assembled.shared';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;

describe('cuts that cross', { timeout: 600000 }, () => {
  const cases: [string, Partial<PieceOptions>][] = [
    ['peg and clip', { printBedX: 180, printBedY: 180 }],
    ['on ballast, dovetails', { printBedX: 180, printBedY: 180, ballast: 'buddy', joint: 'dovetail' }],
    ['a 150 mm bed, tongues on rails square to the cut only', { printBedX: 150, printBedY: 150, tongueRails: 'square' }],
  ];
  for (const [name, options] of cases) it(`the LEGO switch cut for a small bed, ${name}: no part in another, and they go together`, async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const w = await kernel(), o = { ...APP, legoTrack: 'print' as const, ...options };
      clearBuildCache();
      const b = buildDesign(w, { ...structuredClone(TEMPLATES['Left switch (LEGO)']), options: o } as Design);
      clearBuildCache();
      const track = b.pieces.filter((p) => /-base\d*$/.test(p.name));
      expect(track.length).toBeGreaterThan(3);
      const ps = parts(w, track).parts;
      try { expect(arena(w, () => [...overlaps(w, ps, o), ...mates(w, ps, o)], () => []).join('; ')).toBe(''); } finally { for (const q of ps) drop(q.m); }
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
});
