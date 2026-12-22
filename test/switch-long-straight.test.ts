// A switch with one track drawn on past the other's end is cut for the bed where only the tracks that reach the cut are
// (switch/base.ts baseCuts, cutRails). Found: past the branch's end each cut gave the branch's rails tongues too, a peg
// and a clip, loose in the air at the branch's end.
import { describe, expect, it } from 'vitest';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { type Design, OPTION_DEFAULTS, type PieceOptions, TEMPLATES } from '../src/app/design';
import { arena, kernel } from '../src/geom/kernel';
import { drop, mates, overlaps, parts, prints } from './assembled.shared';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;
const LEGO = [{ kind: 'curve' as const, radius: 40, angle: 36.8699 }, { kind: 'curve' as const, radius: 40, angle: -14.3699 }];

describe('a switch with one track longer than the other', { timeout: 600000 }, () => {
  const cases: [string, number, Design['routes'][number]['segs'], Partial<PieceOptions>][] = [
    ['the straight on to 96 studs', 96, LEGO, {}], ['the same on ballast', 96, LEGO, { ballast: 'ballast' }],
    ['the branch 48 studs longer', 32, [...LEGO, { kind: 'straight', studs: 48 }], {}],
  ];
  // (two templates no assembly test builds: narrow gauge, and an R56 switch, each with a curve on from its branch: pegs, clips
  // and a corner of an end connector loose at the cut by the straight's end)
  for (const name of ['Narrow-gauge switch R48 left with its turnout curve', 'Switch R56 left with its turnout curve']) it(`${name}: every part one solid, none in another`, async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const w = await kernel(), d = structuredClone(TEMPLATES[name]), o = { ...APP, ...d.options };
      clearBuildCache();
      const b = buildDesign(w, d);
      clearBuildCache();
      const track = b.pieces.filter((p) => /^track|-base/.test(p.name)), ps = parts(w, track).parts;
      try {
        expect(track.flatMap((p) => arena(w, () => prints(w, p, o.printBedX, o.printBedY), () => [])).join('; ')).toBe('');
        expect(arena(w, () => overlaps(w, ps, o), () => []).join('; ')).toBe('');
      } finally { for (const q of ps) drop(q.m); }
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
  for (const [name, studs, branch, more] of cases) it(`${name}: every part one solid, none in another, and they go together`, async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const w = await kernel(), o = { ...APP, legoTrack: 'print' as const, ...more };
      clearBuildCache();
      const b = buildDesign(w, { version: 1, gaugeStuds: 4, options: o, routes: [{ name: 'Straight', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs }] }, { name: 'Branch', x: 0, y: 0, heading: 0, segs: branch }] });
      clearBuildCache();
      const track = b.pieces.filter((p) => /^track|-base/.test(p.name)), ps = parts(w, track).parts;
      try {
        expect(track.flatMap((p) => arena(w, () => prints(w, p, o.printBedX, o.printBedY), () => [])).join('; ')).toBe('');
        expect(arena(w, () => [...overlaps(w, ps, o), ...mates(w, ps, o)], () => []).join('; ')).toBe('');
      } finally { for (const q of ps) drop(q.m); }
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
});
