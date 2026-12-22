// Calibrate (src/app/calibrate.ts): the test pieces it prints, the values it asks about (the very ones printed, as they're
// marked), what it says when the best is at an end, the next set, and the fits kept for new designs.
import { describe, expect, it } from 'vitest';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { atEnds, FINE_STEP, firstSet, nextSet, readFits, readTestSet, testDesign, testRows, withFits } from '../src/app/calibrate';
import { AXLE_LADDER, OPTION_DEFAULTS, readDesign } from '../src/app/design';
import { kernel } from '../src/geom/kernel';

describe('calibrate', { timeout: 120000 }, () => {
  it('asks about the values printed, each as marked, the app\'s own in the middle', () => {
    const t = firstSet(), rows = testRows(t), kit = testDesign(t).kit!;
    expect(rows.map((r) => r.key)).toEqual(['studFit', 'antistudFit', 'axleFit']);
    expect(rows[0].values.map((x) => x.v)).toEqual(kit.filter((k) => k.coupon).map((k) => k.options!.studFit));
    expect(rows[1].values.map((x) => x.v)).toEqual(kit.filter((k) => k.coupon).map((k) => k.options!.antistudFit));
    expect(rows[0].values[3].v).toBe(OPTION_DEFAULTS.studFit); expect(rows[1].values[3].v).toBe(OPTION_DEFAULTS.antistudFit);
    expect(rows[0].values[3].mark).toBe('S.18');
    expect(rows[2].values.map((x) => x.v)).toEqual(AXLE_LADDER);
  });
  it('the pieces build, eight of them, and fit one print bed; the design\'s own grip is used', async () => {
    const d = testDesign(firstSet(), { grip: 'cells', printBedX: 180, printBedY: 180, studFit: 0.4 });
    expect(d.options!.grip).toBe('cells'); expect(d.options!.studFit).toBeUndefined();
    expect(readDesign(JSON.parse(JSON.stringify(d))).kit).toEqual(d.kit);
    const b = buildDesign(await kernel(), d);
    expect(b.info.warnings).toEqual([]);
    expect(b.pieces.map((p) => p.name).filter((n) => /coupon/.test(n))).toHaveLength(7);
    expect(b.pieces.map((p) => p.name)).toContain('axle-fit-bar');
    clearBuildCache();
  });
  it('the next set: finer about the picks; as wide again where one was at an end; no axle bar', () => {
    const t = firstSet(), [s, a] = testRows(t);
    expect(atEnds(t, { studFit: s.values[2].v })).toEqual([]);
    expect(nextSet(t, { studFit: s.values[2].v })).toEqual({ stud: s.values[2].v, anti: t.anti, step: FINE_STEP, axles: false });
    const end = { studFit: s.values[2].v, antistudFit: a.values[6].v };
    expect(atEnds(t, end).map((r) => r.key)).toEqual(['antistudFit']);
    expect(nextSet(t, end)).toEqual({ stud: s.values[2].v, anti: a.values[6].v, step: t.step, axles: false });
    // (a hole with no clearance at all: there's nothing tighter to try; the loosest: said)
    expect(atEnds(t, { axleFit: 0 })).toEqual([]); expect(atEnds(t, { axleFit: 0.3 }).map((r) => r.key)).toEqual(['axleFit']);
    expect(testRows(nextSet(t, end)).map((r) => r.key)).toEqual(['studFit', 'antistudFit']);
  });
  it('what the browser kept is read with care, and new designs start with the fits but for their own', () => {
    expect(readFits({ studFit: 0.2, antistudFit: 'x', axleFit: 9, other: 1 })).toEqual({ studFit: 0.2 });
    expect(readFits(null)).toEqual({});
    expect(readTestSet(JSON.parse(JSON.stringify(firstSet())))).toEqual(firstSet());
    for (const bad of [null, {}, { ...firstSet(), step: 0 }, { ...firstSet(), axles: 'yes' }]) expect(readTestSet(bad)).toBeUndefined();
    const d = { version: 1 as const, gaugeStuds: 4, routes: [], options: { studFit: 0.1 } };
    expect(withFits({ studFit: 0.2, axleFit: 0.15 }, d).options).toEqual({ studFit: 0.1, axleFit: 0.15 });
    expect(withFits({}, d)).toBe(d);
  });
});
