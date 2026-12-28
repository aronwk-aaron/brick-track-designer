// Double slips found in plain routes (switch/dslip.ts), and their points, levers and check rails worked out as the
// reference R104 double slip's: the same as they were once set by hand in its template.
import { describe, expect, it } from 'vitest';
import { type Design, OPTION_DEFAULTS, slipCrossover, slipXYard, TEMPLATES, toRoutes } from '../src/app/design';
import { solve } from '../src/route/solver';
import { findDoubleSlips, slipTrackwork, underHand } from '../src/switch/dslip';
import { kernel } from '../src/geom/kernel';
import { Scad } from '../src/geom/scad';
import { BASE_DEFAULTS } from '../src/switch/base';
import { networkSplits } from '../src/switch/network';
import type { ThrowEdit } from '../src/switch/pieces';

// (solved as the build solves it: its check rails as long as the options make them)
const found = (d: Design) => { const o = { ...OPTION_DEFAULTS, ...d.options }, routes = toRoutes(d), sol = solve(routes, { gauge: 40, step: 0.5, flangeway: o.flangeway, checkRailLen: o.checkRailLen, checkRailW: o.checkRailW }), ds = findDoubleSlips(routes, sol); return { routes, ds, tw: slipTrackwork(routes, sol, ds), ref: slipTrackwork(routes, sol, ds, { reference: { edge: 32 } }) }; };
/** The R104 double slip's trackwork as it was set by hand (hand 1: the diagonal crossing to the left). */
const handR104 = (hand: 1 | -1) => {
  const side = (s: 'left' | 'right'): 'left' | 'right' => (hand === 1 ? s : s === 'left' ? 'right' : 'left'), th = (s: 'left' | 'right') => ({ side: side(s), leverOffset: 24, leverAt: 5.5 });
  const pt = (toe: number) => ({ toe, heel: 18, single: 'straight' });
  return { points: { '0,-160': pt(67), [`${64 * hand},-160`]: pt(78), [`${-64 * hand},160`]: pt(78), '0,160': pt(67) },
    throw: { '0,-160': th('left'), [`${64 * hand},-160`]: th('right'), [`${-64 * hand},160`]: th('right'), '0,160': th('left') },
    check: { [`${-15 * hand},-101`]: { d1: -9 }, [`${15 * hand},101`]: { d0: -9 }, [`${52 * hand},-88`]: { d1: -9 }, [`${-52 * hand},88`]: { d0: -9 } } };
};

describe('double slips found in plain routes', () => {
  for (const hand of [1, -1] as const) it(`the R104 double slip (${hand === 1 ? 'left' : 'right'}): one, at 21.75 degrees on R104, its trackwork as the reference's`, () => {
    const { ds, tw } = found(TEMPLATES[`Double slip R104 ${hand === 1 ? 'left' : 'right'}`]);
    expect(ds).toHaveLength(1);
    expect(ds[0].roads).toHaveLength(2);
    expect(ds[0].angle).toBeCloseTo(21.75, 1);
    expect(ds[0].radius / 8).toBeCloseTo(104, 3);
    expect(ds[0].bisector).toBeCloseTo(10.87 * hand, 1);
    expect(Math.hypot(...ds[0].centre)).toBeLessThan(0.5);
    expect(ds[0].sets.every((s) => !s.inner)).toBe(true);
    expect(tw).toEqual(handR104(hand));
  });
  it('a 45-degree R40 double slip: its points at its ends, before the frogs; nothing worked out (the build places its levers)', () => {
    const { ds, tw } = found(TEMPLATES['Double slip (45°, R40)']);
    expect(ds).toHaveLength(1);
    expect(ds[0].angle).toBeCloseTo(45, 3);
    expect(tw.points).toEqual({});
    expect(tw.throw).toEqual({});
  });
  it('the X yard: a full double slip at each of the eight places a diagonal crosses a track; the four by its centre with an inner end there', () => {
    const { ds, tw } = found(slipXYard());
    expect(ds).toHaveLength(8);
    expect(ds.every((x) => x.roads.length === 2 && x.sets.length === 4)).toBe(true);
    // (the diagonals cross between the third and fourth tracks, at (40, 144) studs: the slips on those tracks have their inner end there)
    const inner = ds.filter((x) => x.sets.some((st) => st.inner));
    expect(inner.map((x) => x.centre.map((v) => Math.round(v / 8)).join(',')).sort()).toEqual(['32,124', '32,164', '48,124', '48,164']);
    expect(inner.every((x) => x.sets.filter((st) => st.inner).length === 2)).toBe(true);
    // (32 sets; where two slips meet end to end along a diagonal, its two sets there share a toe, and so one hand edit's key)
    expect(ds.flatMap((x) => x.sets)).toHaveLength(32);
    expect(Object.keys(tw.points)).toHaveLength(23);
  });
  it('the double slip crossover: four double slips, each with its inner end where the diagonals cross', () => {
    const { ds } = found(slipCrossover());
    expect(ds).toHaveLength(4);
    expect(ds.map((x) => x.centre.map((v) => Math.round(v / 8)).join(',')).sort()).toEqual(['0,0', '0,40', '16,0', '16,40']);
    expect(ds.every((x) => x.sets.filter((st) => st.inner).length === 2)).toBe(true);
  });
  it('hand edits win: the points\' and check rails\' field by field, a lever\'s whole', () => {
    const { tw } = found(TEMPLATES['Double slip R104 left']);
    const m = underHand<Parameters<typeof underHand>[0]>({ throw: { '0,-160': { side: 'right' } }, points: { '0,160': { toe: 60 } } }, tw);
    expect(m.throw!['0,-160']).toEqual({ side: 'right' });
    expect(m.throw!['0,160']).toEqual(tw.throw['0,160']);
    expect(m.points!['0,160']).toEqual({ toe: 60, heel: 18, single: 'straight' });
    expect(m.check).toEqual(tw.check);
  });
  // (the reference's switch-motor points, 'tb switch r104 dslip left': (10, 7), (-10, -7) by the straight track and
  // (-6.5, 10.5), (6.5, -10.5) by the diagonal, its track along x: here the straight track runs up, so x and y swap)
  for (const hand of [1, -1] as const) it(`the R104 double slip (${hand === 1 ? 'left' : 'right'}), levers as the reference: on its switch-motor points, from the frogs, not set by hand`, () => {
    const { ds, ref } = found(TEMPLATES[`Double slip R104 ${hand === 1 ? 'left' : 'right'}`]);
    const side = (s: 'left' | 'right'): 'left' | 'right' => (hand === 1 ? s : s === 'left' ? 'right' : 'left');
    // (leverAt studs from where the routes part, leverOffset mm past the sleepers' ends (32 from the centre line))
    const tr = (s: 'left' | 'right') => ({ side: side(s), leverOffset: 24, leverAt: 10 }), dg = (s: 'left' | 'right') => ({ side: side(s), leverOffset: 27.81, leverAt: 11.516 });
    expect(ref.throw).toEqual({ '0,-160': tr('left'), [`${64 * hand},-160`]: dg('right'), [`${-64 * hand},160`]: dg('right'), '0,160': tr('left') });
    expect(ds[0].sets).toHaveLength(4);
  });
  it('the X yard: levers as the reference changes nothing where its housings face the next track\'s', () => {
    const { tw, ref } = found(slipXYard());
    const facing = Object.entries(tw.throw).filter(([, v]) => (v as { leverOffset?: number }).leverOffset === 8).map(([k]) => k);
    expect(facing.length).toBeGreaterThan(0);
    for (const k of facing) expect(ref.throw[k]).toEqual(tw.throw[k]);
  });
  // (without ballast no slider fits under other track: at the X's centre two of the four levers had no clear place on the
  // side worked out for them, and stood in the moving blades of the tracks' points beside them)
  it('the X yard without ballast: the centre levers stand between the diagonals; on a side set by hand with no room, it\'s said', { timeout: 300000 }, async () => {
    const w = await kernel(), routes = toRoutes(slipXYard(4)), o = { ...OPTION_DEFAULTS, ...slipXYard(4).options }, sol = solve(routes, { gauge: 40, step: 0.5, flangeway: o.flangeway, checkRailLen: o.checkRailLen, checkRailW: o.checkRailW });
    const tw = slipTrackwork(routes, sol, findDoubleSlips(routes, sol), { straight: true }), key = (q: [number, number]) => `${Math.round(q[0])},${Math.round(q[1])}`, centre = '192,832';
    const plan = (hand?: ThrowEdit) => networkSplits(new Scad(w), routes, sol, { ...BASE_DEFAULTS, pointBlades: 1, mechStyle: 'plates', bladeStyle: 'sprung' }, (q) => (tw.points[key(q)] as { toe?: number } | undefined)?.toe ?? 0,
      (q) => { const { toe: _toe, ...pt } = (tw.points[key(q)] ?? {}) as { toe?: number }; return { ...(tw.throw[key(q)] as ThrowEdit | undefined), ...(hand && key(q) === centre && hand), ...pt } as ThrowEdit; }, true, true);
    expect(tw.throw[centre]).toEqual({ side: 'right', either: true });
    const lever = /lever of the points/, own = plan(), at = own.levers.filter((l) => key(l.toe) === centre).map((l) => l.set.throwDir).sort();
    expect(own.warnings.filter((q) => lever.test(q))).toEqual([]);
    expect(at).toEqual([-1, -1, 1, 1]);
    const said = plan({ side: 'right', either: false }).warnings.filter((q) => lever.test(q));
    expect(said).toHaveLength(2);
    for (const q of said) expect(q).toMatch(/at 24, 104 \(studs\) .*It stands in the blade of the points at (16|32), 104 \(studs\) as built: the two can't be put together/);
  });
});
