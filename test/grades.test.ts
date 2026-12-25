import { describe, expect, it } from 'vitest';
import { buildDesign, gradeOf, legoParts } from '../src/app/build';
import { type Design, OPTION_DEFAULTS, type PieceOptions } from '../src/app/design';
import { kernel } from '../src/geom/kernel';
import { solid } from './assembled.shared';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;

describe('train track on a grade', { timeout: 300000 }, () => {
  it('2.5%: a plate a 16-stud straight; lifted in the view, printed level, risers in the parts list', async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const d: Design = { version: 1, gaugeStuds: 4, options: { raisedOn: 'lego' } as Design['options'], routes: [{ name: 'Up', x: 0, y: 0, heading: 0, monoHeight: 0, monoHeightEnd: 4, segs: [{ kind: 'straight', studs: 64 }] }] };
      expect(gradeOf(d.routes[0])).toBeCloseTo(2.5, 6);
      const b = buildDesign(await kernel(), d);
      expect(b.info.warnings).toEqual([]);
      // (the four straights: each a plate higher than the last, in the view)
      const tops = b.pieces.filter((p) => p.positions.length && p.lego?.[0].part === '53401').map((p) => { let z = -Infinity; for (let i = 2; i < p.positions.length; i += 3) z = Math.max(z, p.positions[i]); return z; }).sort((a, c) => a - c);
      expect(tops).toHaveLength(4);
      for (let k = 1; k < 4; k++) expect(tops[k] - tops[k - 1]).toBeCloseTo(3.2, 1);
      // (risers every 16 studs: 0, 1, 2, 3, 4 plates: 3 + 1 plates, one brick each for 3 and 4)
      const q = Object.fromEntries(legoParts(b.pieces).map((p) => [p.part, p.qty]));
      expect([q['3007'], q['3034']]).toEqual([2, 4]);
      // (printed supports instead: one part each where it's a brick up or more (3 and 4 plates), LEGO plates lower)
      const pr = buildDesign(await kernel(), { ...d, options: { raisedOn: 'printed' } as Design['options'] });
      expect(pr.pieces.filter((p) => /^track-support/.test(p.name))).toHaveLength(2);
      expect(Object.fromEntries(legoParts(pr.pieces).map((p) => [p.part, p.qty]))['3034']).toBe(3);
      // (steeper: a warning)
      const steep = buildDesign(await kernel(), { ...d, routes: [{ ...d.routes[0], monoHeightEnd: 8 }] });
      expect(steep.info.warnings.some((s) => /climbs 5\.0%: too steep/.test(s))).toBe(true);
    } finally { Object.assign(OPTION_DEFAULTS, saved); }
  });

  // (a part of track on the baseplate whose middle was within 40 mm of raised track was lifted with it in the view, and
  // the pillars stood in that track: 3630 mm3 of them in track 8 studs beside, printed)
  const st = (studs: number) => [{ kind: 'straight' as const, studs }];
  const over = { name: 'High', x: 0, y: 0, heading: 0, monoHeight: 36, monoHeightEnd: 36, segs: st(64) }, beside = { ...over, monoHeight: 12, monoHeightEnd: 12, segs: st(48) };
  for (const [what, routes] of [
    ['crossing over a part\'s middle', [over, { name: 'Low', x: 24, y: 32, heading: 90, segs: st(48) }]],
    ['over a switch', [over, { name: 'Low', x: 16, y: 32, heading: 90, segs: st(32) }, { name: 'Branch', x: 16, y: 32, heading: 90, segs: [{ kind: 'curve' as const, radius: 40, angle: 22.5 }] }]],
    ['8 studs beside', [beside, { name: 'Low', x: 8, y: 0, heading: 0, segs: st(48) }]],
  ] as [string, Design['routes']][]) for (const raisedOn of ['printed', 'lego'] as const) it(`track on the baseplate by raised track (${what}, on ${raisedOn === 'lego' ? 'LEGO' : 'printed supports'}) stays there, and nothing that holds the raised track up stands in it`, async () => {
    const w = await kernel(), b = buildDesign(w, { version: 1, gaugeStuds: 4, options: { ...APP, legoTrack: 'print', raisedOn }, routes }), H = routes[0].monoHeight! * 3.2;
    const alone = buildDesign(w, { version: 1, gaugeStuds: 4, options: { ...APP, legoTrack: 'print', raisedOn }, routes: routes.slice(1) });
    const low = (p: { positions: Float32Array }) => { let z = Infinity; for (let i = 2; i < p.positions.length; i += 3) z = Math.min(z, p.positions[i]); return z; };
    const held = b.pieces.filter((p) => /support|risers/.test(p.name)), parts = b.pieces.filter((p) => !held.includes(p)), ground = parts.filter((p) => low(p) < H - 1);
    expect(ground.map((p) => +low(p).toFixed(2)).sort()).toEqual(alone.pieces.map((p) => +low(p).toFixed(2)).sort());
    expect(held.length).toBeGreaterThan(0);
    for (const h of held) { const m = solid(w, h.positions)!; for (const g of ground) expect(m.intersect(solid(w, g.positions)!).volume(), `${h.name} in ${g.name}`).toBeLessThan(0.5); }
    expect(b.info.warnings).toEqual([]);
  });
});
