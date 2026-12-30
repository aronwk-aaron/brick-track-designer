// A big layout is built in blocks (app/build.ts tiled), each from the track near it, and two blocks either side of an edge
// each put their own half of the joints on it: they have to come to the same ones. They go by the sleepers at the edge,
// and a piece with an end connector partway along its track had other sleepers in one block than in the next: one block's
// peg stood in the other's bed, no clip there.
import { describe, expect, it } from 'vitest';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { OPTION_DEFAULTS, type PieceOptions, TEMPLATES } from '../src/app/design';
import { arena, kernel } from '../src/geom/kernel';
import { drop, overlaps, parts, prints } from './assembled.shared';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;

describe('the parts of a big section either side of a block\'s edge', { timeout: 600000 }, () => {
  // (and a piece built so gives up the corners of its bed that lie in the next piece's, as one built whole does: the crossing's
  // two, 5 mm3 each, were in the ends of the standard track beside it)
  for (const [name, was] of [['Wide switched triple parallel curve section', 'a peg was, 29.5 mm3'], ['Narrow-gauge crossing 45° left over two standard tracks', 'corners of its bed were, 5 mm3']]) it(`${name} on a 150 mm bed: no part in another (${was})`, async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const w = await kernel(), d = structuredClone(TEMPLATES[name]), o = { ...APP, ...d.options, printBedX: 150, printBedY: 150 };
      clearBuildCache();
      const track = buildDesign(w, { ...d, options: o }).pieces.filter((p) => /^track/.test(p.name));
      clearBuildCache();
      const ps = parts(w, track).parts;
      try { expect(arena(w, () => overlaps(w, ps, o), () => []).join('; ')).toBe(''); } finally { for (const q of ps) drop(q.m); }
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
  // (a corner of its bed one block's cuts left loose, 121 mm3, one with the next block's part: neither block saw the other)
  it('the double pass-through crossover R40, right, on a 150 mm bed: nothing loose in any part, and none in another', async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const w = await kernel(), d = structuredClone(TEMPLATES['Double pass-through crossover R40, right']), o = { ...APP, ...d.options, printBedX: 150, printBedY: 150 };
      clearBuildCache();
      const track = buildDesign(w, { ...d, options: o }).pieces.filter((p) => /^track[\d-]*$/.test(p.name));
      clearBuildCache();
      const ps = parts(w, track).parts;
      try {
        expect(track.flatMap((p) => arena(w, () => prints(w, p, 150, 150), () => [])).join('; ')).toBe('');
        expect(arena(w, () => overlaps(w, ps, o), () => []).join('; ')).toBe('');
      } finally { for (const q of ps) drop(q.m); }
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
});
