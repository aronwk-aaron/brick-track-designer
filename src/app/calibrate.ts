// Calibrate: find the printer's fits for LEGO studs, anti-studs and axles from one small print. The test pieces are the
// fit coupons and the axle-fit bar (Test prints 11 and 12), each marked with its value; once they're printed and tried,
// the values that fit best are picked and set. What was printed is kept in the browser, for the picking is hours later
// and the design may have changed; so are the fits found, for new designs to start with. Pure: calibrateui.ts draws it.
import { AXLE_LADDER, COUPON_STEP, couponLadder, couponText, type Design, OPTION_DEFAULTS, type PieceOptions, setCoupons } from './design';

export type FitKey = 'studFit' | 'antistudFit' | 'axleFit';
/** A printer's fits: the ones found (the others are the app's defaults). */
export type Fits = Partial<Pick<PieceOptions, FitKey>>;
/** A set of test pieces: the middle coupon's two fits, the step between coupons (mm), and whether the axle bar is with them (its ladder is always the same). */
export interface TestSet { stud: number; anti: number; step: number; axles: boolean }
/** The step of a second, finer print. */
export const FINE_STEP = 0.02;

const fin = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
/** Fits read back from the browser: numbers in the settings' ranges; the rest left out. */
export function readFits(v: unknown): Fits {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return { ...(fin(o.studFit, -0.3, 0.5) && { studFit: o.studFit }), ...(fin(o.antistudFit, -0.3, 0.5) && { antistudFit: o.antistudFit }), ...(fin(o.axleFit, 0, 0.5) && { axleFit: o.axleFit }) };
}
/** A test set read back; undefined where it's not one. */
export function readTestSet(v: unknown): TestSet | undefined {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return fin(o.stud, -0.3, 0.5) && fin(o.anti, -0.3, 0.5) && fin(o.step, 0.01, 0.1) && typeof o.axles === 'boolean' ? { stud: o.stud, anti: o.anti, step: o.step, axles: o.axles } : undefined;
}
/** The first set: about the app's own fits, wide enough for most printers. */
export const firstSet = (): TestSet => ({ stud: OPTION_DEFAULTS.studFit, anti: OPTION_DEFAULTS.antistudFit, step: COUPON_STEP, axles: true });

const coupons = (t: TestSet): Partial<PieceOptions> => ({ couponStudFit: t.stud, couponAntistudFit: t.anti, couponStep: t.step });
/** The test pieces as a design to build: the coupons, and the axle bar; with the design's own grip and print bed. */
export function testDesign(t: TestSet, o: Partial<PieceOptions> = {}): Design {
  const d = setCoupons({ version: 1, gaugeStuds: 2, name: 'calibrate-fits', routes: [], options: { legoTrack: 'print', ...(o.grip && { grip: o.grip }), ...(o.printBedX && { printBedX: o.printBedX }), ...(o.printBedY && { printBedY: o.printBedY }), ...coupons(t) } });
  if (t.axles) {
    d.routes.push({ name: 'Axle bar', x: Math.min(...d.routes.map((r) => r.x)) - 8, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 10.5 }] });
    d.kit!.push({ name: 'axle-fit', routes: ['Axle bar'], axleBar: true, note: `the number over each hole is its Axle hole fit: ${AXLE_LADDER.join(', ')} mm` });
  }
  return d;
}

/** What's asked about one fit: how to try it, and the values printed, loosest first, each as it's marked on the piece. */
export interface Row { key: FitKey; title: string; how: string; values: { v: number; mark: string }[] }
export function testRows(t: TestSet): Row[] {
  const ladder = couponLadder(coupons(t));
  return [
    { key: 'studFit', title: 'Studs', how: 'Press a LEGO plate or brick onto each coupon\'s studs and pull it off. The best one goes on with a thumb and stays on when you turn it over.', values: ladder.map(([v]) => ({ v, mark: `S${couponText(v)}` })) },
    { key: 'antistudFit', title: 'Underside', how: 'Press each coupon onto a LEGO baseplate and pull it off. The best one goes on with a thumb and stays on when you turn the baseplate over.', values: ladder.map(([, v]) => ({ v, mark: `A${couponText(v)}` })) },
    ...(t.axles ? [{ key: 'axleFit' as const, title: 'Axle holes', how: 'Push a LEGO axle into each hole in the bar, loose end first. The best one goes in with a firm push and stays put when you shake it.', values: AXLE_LADDER.map((v) => ({ v, mark: couponText(v) })) }] : []),
  ];
}
/** The fits picked at an end of what was printed: the right value may be past it. */
export function atEnds(t: TestSet, picked: Fits): Row[] {
  return testRows(t).filter((r) => { const v = picked[r.key]; return v !== undefined && (v === r.values[0].v || v === r.values[r.values.length - 1].v) && !(r.key === 'axleFit' && v === 0); });
}
/** The next set to print after these picks: about them; finer, or as wide again where one was at an end. The axle bar's ladder can't move, so it isn't printed again. */
export function nextSet(t: TestSet, picked: Fits): TestSet {
  const wide = atEnds(t, picked).some((r) => r.key !== 'axleFit');
  return { stud: picked.studFit ?? t.stud, anti: picked.antistudFit ?? t.anti, step: wide ? t.step : Math.min(t.step, FINE_STEP), axles: false };
}
/** A new design's settings: the printer's fits, but for any it comes with. */
export const withFits = (fits: Fits, d: Design): Design => (Object.keys(fits).length ? { ...d, options: { ...fits, ...d.options } } : d);
