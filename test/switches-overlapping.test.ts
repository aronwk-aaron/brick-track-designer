// Two switches close by each other, or a switch by other track, are one piece where their beds run into each other
// (app/build.ts switchesMeet). Found: 'Yard R104, three tracks, right' with rigid blades: its two switches were built
// each on its own, 375 and 202 mm3 of one's base in the other's.
import { describe, expect, it } from 'vitest';
import { bedsMeet, buildDesign, clearBuildCache } from '../src/app/build';
import { type Design, OPTION_DEFAULTS, type PieceOptions, TEMPLATES, toRoutes } from '../src/app/design';
import { arena, kernel } from '../src/geom/kernel';
import { drop, overlaps, parts, prints } from './assembled.shared';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;

describe('switches whose beds run into each other', { timeout: 600000 }, () => {
  it('beds that lie over each other, and ones that only meet end to end or pass beside', () => {
    const at = (x: number, y: number, heading: number, studs: number) => toRoutes({ version: 1, gaugeStuds: 4, routes: [{ name: 'A', x, y, heading, segs: [{ kind: 'straight', studs }] }] } as Design)[0];
    const a = at(0, 0, 0, 32), meet = (b: ReturnType<typeof at>, L: number) => bedsMeet(a, 0, 256, b, 0, L, 32);
    expect(meet(at(0, 32, 0, 16), 128)).toBe(false); // (on from its end)
    expect(meet(at(8, 0, 0, 32), 256)).toBe(false); // (sleeper ends touching)
    expect(meet(at(7, 0, 0, 32), 256)).toBe(true);
    expect(meet(at(9, 0, 22.5, 16), 128)).toBe(true); // (leaning in over it)
  });
  for (const bladeStyle of ['prototype', 'simple'] as const) it(`the three-track R104 yard with ${bladeStyle} blades: no part in another, each one solid`, async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      // (with the template's own settings: its levers in cross-bar housings, whose blocks reach over the other track)
      const w = await kernel(), t = TEMPLATES['Yard R104, three tracks, right'], o = { ...APP, ...t.options, bladeStyle };
      clearBuildCache();
      const b = buildDesign(w, { ...structuredClone(t), options: o });
      clearBuildCache();
      const track = b.pieces.filter((p) => /^track|-base/.test(p.name)), ps = parts(w, track).parts;
      try {
        expect(arena(w, () => overlaps(w, ps, o), () => []).join('; ')).toBe('');
        expect(track.flatMap((p) => arena(w, () => prints(w, p, o.printBedX, o.printBedY), () => [])).join('; ')).toBe('');
      } finally { for (const q of ps) drop(q.m); }
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
});
