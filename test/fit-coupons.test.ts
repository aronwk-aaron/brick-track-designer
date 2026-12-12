// The fit coupons (design.ts: Test print 11; geom/coupon.ts): a row of small plates, each a rung of the stud ladder on
// top and the same rung of the anti-stud ladder underneath. The ladder is what the settings say (its middle values, its
// step, how many); each coupon builds, is one body, has its studs, tubes and pins at its own fits, is named for them, and
// prints as it lies with nothing hanging or floating (printable.shared.ts's check, nothing pinned).
import { describe, expect, it } from 'vitest';
import { kernel } from '../src/geom/kernel';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { COUPON_COUNTS, COUPON_LONG, couponLadder, couponText, type Design, hasCoupons, OPTION_DEFAULTS, type PieceOptions, readDesign, setCoupons, TEMPLATES } from '../src/app/design';
import { stlReadme } from '../src/app/exports';
import { optionForm } from '../src/app/settings';
import { designFacts, groupView } from '../src/app/settingsgroups';
import { COUPON_L, COUPON_TAB, COUPON_TAB_WALL, COUPON_TEXT_H, COUPON_W } from '../src/geom/coupon';
import { arena } from '../src/geom/kernel';
import { BOTTOM_WALL, CELL } from '../src/geom/underside';
import { solid } from './assembled.shared';
import { HANG, lookAt } from './printable.shared';
import { studFaults, studsOf } from './studs-apart.shared';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;
const NAME = 'Test print 11: fit coupons';
/** With the app's own defaults, as the app builds it. */
async function asApp<T>(f: (w: Awaited<ReturnType<typeof kernel>>) => T): Promise<T> {
  const saved = { ...OPTION_DEFAULTS };
  Object.assign(OPTION_DEFAULTS, APP);
  try { const w = await kernel(); clearBuildCache(); return f(w); } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
}
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

describe('fit coupons (Test print 11)', { timeout: 300000 }, () => {
  it('the ladder: centred on the middle values, a step apart, loosest first, 5, 7 or 9 coupons', () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      // (as it comes: seven, 0.05 mm apart, about the app's own stud fit and anti-stud fit)
      const l = couponLadder();
      expect(l.length).toBe(7);
      expect(l[3]).toEqual([APP.studFit, APP.antistudFit]);
      expect(l).toEqual([[0.03, 0.06], [0.08, 0.01], [0.13, -0.04], [0.18, -0.09], [0.23, -0.14], [0.28, -0.19], [0.33, -0.24]]);
      // (the template is that ladder)
      const kit = TEMPLATES[NAME].kit!;
      expect(kit.map((k) => [k.options!.studFit, k.options!.antistudFit])).toEqual(l);
      expect(kit.every((k) => k.coupon)).toBe(true);
      expect(kit[3].note).toContain('middle values');
      for (const n of COUPON_COUNTS) for (const [mid, amid, step] of [[0.18, -0.09, 0.05], [0.2, 0, 0.03], [0.1, -0.2, 0.1]]) {
        const ld = couponLadder({ couponCount: n, couponStudFit: mid, couponAntistudFit: amid, couponStep: step });
        expect(ld.length).toBe(n);
        expect(near(ld[(n - 1) / 2][0], mid) && near(ld[(n - 1) / 2][1], amid), `${n} about ${mid}, ${amid}`).toBe(true);
        // (tighter each rung: the studs bigger, the tubes and pins bigger)
        for (let k = 1; k < n; k++) { expect(ld[k][0] - ld[k - 1][0]).toBeCloseTo(step, 9); expect(ld[k - 1][1] - ld[k][1]).toBeCloseTo(step, 9); }
      }
      // (a count that isn't offered: seven; a step out of range: held to 0.01 to 0.1)
      expect(couponLadder({ couponCount: 6 }).length).toBe(7);
      expect(couponLadder({ couponStep: 5 })[4][0] - couponLadder({ couponStep: 5 })[3][0]).toBeCloseTo(0.1, 9);
      expect(COUPON_LONG).toBe(COUPON_L + COUPON_TAB);
      expect(couponText(0.18)).toBe('.18'); expect(couponText(-0.09)).toBe('-.09'); expect(couponText(0)).toBe('0');
    } finally { Object.assign(OPTION_DEFAULTS, saved); }
  });

  it('the settings set the coupons out again: their number, their fits, their names; in rows that fit the print bed; kept through a save', () => {
    let cur: Design = structuredClone(TEMPLATES[NAME]);
    const { form } = optionForm(() => cur), field = (key: string) => form.flatMap((s) => s.fields).find((f) => f.key === key)!;
    for (const key of ['couponStudFit', 'couponAntistudFit', 'couponStep', 'couponCount']) { expect(field(key).off?.({} as never), key).toBeUndefined(); expect(field(key).help || field(key).choices!.every((ch) => ch.tip), key).toBeTruthy(); }
    expect(field('couponCount').get!()).toBe(7);
    field('couponCount').set!(9);
    expect(cur.kit!.length).toBe(9); expect(cur.routes.length).toBe(9);
    field('couponStudFit').set!(0.2); field('couponAntistudFit').set!(-0.1); field('couponStep').set!(0.02);
    expect(cur.kit![4].options).toEqual({ studFit: 0.2, antistudFit: -0.1 });
    expect(cur.kit![0].options).toEqual({ studFit: 0.12, antistudFit: -0.02 });
    expect(cur.kit![0].name).toBe('fit1-stud0.12-anti-0.02');
    expect(new Set(cur.kit!.map((k) => k.name)).size).toBe(9);
    // (nine don't fit across a 256 mm bed 4 studs apart: two rows; five on a 150 mm one too)
    const rows = (d: Design) => new Set(d.routes.map((r) => r.y)).size, wide = (d: Design) => (Math.max(...d.routes.map((r) => r.x)) - Math.min(...d.routes.map((r) => r.x)) + COUPON_W) * 8;
    expect(rows(cur)).toBe(2); expect(wide(cur)).toBeLessThan(256);
    expect(rows(TEMPLATES[NAME])).toBe(1); expect(wide(TEMPLATES[NAME])).toBeLessThan(256);
    expect(wide(setCoupons({ version: 1, gaugeStuds: 2, routes: [], options: { printBedX: 150, couponCount: 5 } }))).toBeLessThan(150);
    // (other track in the design is left alone, and the coupons stay where the first was put)
    cur.routes.unshift({ name: 'Mine', x: 40, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 8 }] });
    cur.routes.find((r) => r.name === 'Coupon 1')!.x = 12;
    field('couponCount').set!(5);
    expect(cur.routes.map((r) => r.name)).toEqual(['Mine', 'Coupon 1', 'Coupon 2', 'Coupon 3', 'Coupon 4', 'Coupon 5']);
    expect(cur.routes[1].x).toBe(12);
    const back = readDesign(JSON.parse(JSON.stringify(cur)));
    expect(back.kit).toEqual(cur.kit); expect(hasCoupons(back)).toBe(true);
    // (a design without coupons: the settings are locked, saying why, and their group is marked unused)
    cur = { version: 1, gaugeStuds: 4, routes: [{ name: 'A', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 8 }] }] };
    expect(field('couponCount').off!({} as never)).toMatch(/Test print 11/);
    const o = { ...OPTION_DEFAULTS } as PieceOptions, ctx = { o, ballast: false, fdb: true, switches: false };
    expect(groupView(form, ctx, designFacts(cur, false)).find((g) => g.group.id === 'coupons')!.unused).toMatch(/no fit coupons/);
    cur = structuredClone(TEMPLATES[NAME]);
    expect(groupView(form, ctx, designFacts(cur, false)).find((g) => g.group.id === 'coupons')!.unused).toBeUndefined();
  });

  it('builds: a coupon for each rung, one body, small, its studs, tubes and pins at its own fits; named and listed by them; nothing hangs or floats', async () => {
    await asApp((w) => {
      const d = structuredClone(TEMPLATES[NAME]), t0 = performance.now(), b = buildDesign(w, d), ms = performance.now() - t0, kit = d.kit!;
      process.stdout.write(`FIT-COUPONS\tbuilt in ${ms.toFixed(0)} ms\n`);
      expect(ms).toBeLessThan(5000);
      expect(b.info.warnings).toEqual([]);
      expect(b.pieces.length).toBe(7);
      const L = (COUPON_L + COUPON_TAB) * 8, Wd = COUPON_W * 8;
      kit.forEach((k, i) => {
        const mine = b.pieces.filter((p) => p.kit === k.name);
        expect(mine.length, k.name).toBe(1);
        const p = mine[0], fits = { studD: 4.8, studFit: k.options!.studFit!, antistudFit: k.options!.antistudFit! };
        expect(p.name).toBe(`${k.name}-coupon`);
        arena(w, () => {
          const m = solid(w, p.positions)!;
          expect(m, `${p.name} is a closed solid`).toBeTruthy();
          expect(m.decompose().length, `${p.name}: one body`).toBe(1);
          // (3 x 5 studs with its 2-stud tab, a plate and its studs high, the text on the tab lower than the studs; under 3 g)
          const bb = m.boundingBox(), size = [0, 1, 2].map((c) => bb.max[c] - bb.min[c]);
          expect(size[0]).toBeCloseTo(Wd, 3); expect(size[1]).toBeCloseTo(L, 3); expect(size[2]).toBeCloseTo(5, 3);
          expect(m.volume() * 1.24 / 1000, `${p.name}: grams`).toBeLessThan(3);
          if (i === 3) process.stdout.write(`FIT-COUPONS\t${p.name}\t${m.volume().toFixed(0)} mm3\t${(m.volume() * 1.24 / 1000).toFixed(2)} g\t${size.map((v) => v.toFixed(1)).join(' x ')} mm\n`);
          // (the values: on the tab above the plate's top, 0.6 mm of it, big (two lines, fattened), and nothing there on the next coupon's)
          const studsA = 9 * 12 * Math.sin(Math.PI / 12) * ((4.8 + fits.studFit) / 2) ** 2;
          expect(m.slice(3.2 + COUPON_TEXT_H / 2).area() - studsA, `${p.name}: text`).toBeGreaterThan(40);
          expect(m.slice(3.2 + COUPON_TEXT_H + 0.05).area()).toBeCloseTo(studsA, 1);
          // (the walls: the outer one as thick as the track's; the tab's hollow between its own two)
          const low = m.slice(1), x0 = bb.min[0], y0 = bb.min[1];
          const solidAt = (x: number, y: number) => low.intersect(w.CrossSection.square([0.02, 0.02], true).translate([x0 + x, y0 + y])).area() > 1e-5;
          expect(solidAt(BOTTOM_WALL - 0.05, 4) && !solidAt(BOTTOM_WALL + 0.05, 4), 'outer wall').toBe(true);
          expect(solidAt(4, COUPON_L * 8 + COUPON_TAB_WALL - 0.05) && !solidAt(4, COUPON_L * 8 + COUPON_TAB_WALL + 0.05) && !solidAt(4, L - COUPON_TAB_WALL - 0.05) && solidAt(4, L - COUPON_TAB_WALL + 0.05), 'tab hollow').toBe(true);
          // (the wall between the hollow and the row: solid from one to the other)
          expect(solidAt(16 - BOTTOM_WALL + 0.05, 8) && solidAt(16 + 1.4, 8) && !solidAt(16 + 1.6, 8) && !solidAt(16 - BOTTOM_WALL - 0.05, 4), 'wall between').toBe(true);
          return [];
        }, () => []);
        // (studs on top at its stud fit: 3 x 3; tubes down the middle of the two-wide hollow and pins along the row, at its anti-stud fit)
        const st = studsOf(w, p, fits);
        // (seen from each flat top big enough: the studs' own, and the number's on the tab, the same nine from either)
        expect(st.studs.length && st.studs.every((c) => c.length === COUPON_W * COUPON_L), `${p.name}: studs`).toBeTruthy();
        expect(st.tubes.length, `${p.name}: tubes`).toBe(COUPON_L - 1);
        expect(st.pins.length, `${p.name}: pins`).toBe(COUPON_L - 1);
        // (and not at the next rung's: the tubes and pins follow the fit)
        const other = studsOf(w, p, { ...fits, antistudFit: fits.antistudFit + 0.05 });
        expect(other.tubes.length + other.pins.length, `${p.name}: tubes and pins at another fit`).toBe(0);
        expect(studFaults(w, [p], () => fits)).toEqual([]);
        // (as exported: studs up on the bed, nothing hanging (the hollows' roofs are bridges of under 10 mm), nothing floating)
        const f = arena(w, () => [lookAt(w, p)], () => [])[0]!;
        expect(f.hang, `${p.name} hangs ${f.hang.toFixed(1)} mm2 (${f.hangAt}; ${f.hangByHeight})`).toBeLessThanOrEqual(HANG);
        expect(f.islands, `${p.name}: islands at ${f.islandAt}`).toBe(0);
      });
      // (each rung a different file; side by side, clear of each other, on one bed)
      for (let i = 0; i < 7; i++) for (let j = i + 1; j < 7; j++) expect(b.pieces[i].stl.length === b.pieces[j].stl.length && b.pieces[i].stl.every((x, n) => x === b.pieces[j].stl[n])).toBe(false);
      const xs = b.pieces.map((p) => { let lo = Infinity, hi = -Infinity; for (let n = 0; n < p.positions.length; n += 3) { lo = Math.min(lo, p.positions[n]); hi = Math.max(hi, p.positions[n]); } return [lo, hi]; });
      for (let i = 1; i < 7; i++) expect(xs[i][0] - xs[i - 1][1]).toBeGreaterThan(5);
      expect(xs[6][1] - xs[0][0]).toBeLessThan(256);
      // (a plan-only build: the plan gets its (empty) trackwork, and nothing is built)
      let early: { items?: unknown[] } | undefined;
      expect(() => buildDesign(w, structuredClone(TEMPLATES[NAME]), undefined, (ov) => { early = ov as typeof early; }, { planOnly: true })).toThrow();
      expect(early!.items).toEqual([]);
      // (the zip's README lists each coupon with its values)
      const readme = stlReadme(b.pieces, 'test-11-fit-coupons', kit);
      for (const k of kit) { expect(readme).toContain(`${k.name}: `); expect(readme).toContain(`test-11-fit-coupons-${k.name}-coupon.stl`); }
      expect(readme).toContain('stud fit 0.18 mm, anti-stud fit -0.09 mm (the middle values)');
    });
  });

  it('with the Square cells grip, a cell for each stud under the studs, at its anti-stud fit; still one body that prints as it lies', async () => {
    await asApp((w) => {
      const d = structuredClone(TEMPLATES[NAME]);
      d.options = { ...d.options, grip: 'cells', couponCount: 5 };
      setCoupons(d);
      const b = buildDesign(w, d), tubes = buildDesign(w, setCoupons({ ...structuredClone(TEMPLATES[NAME]), options: { legoTrack: 'print', couponCount: 5 } }));
      expect(b.pieces.length).toBe(5);
      b.pieces.forEach((p, i) => {
        const fits = { studD: 4.8, studFit: d.kit![i].options!.studFit!, antistudFit: d.kit![i].options!.antistudFit! };
        const st = studsOf(w, p, fits);
        expect(st.studs.length && st.studs.every((c) => c.length === COUPON_W * COUPON_L)).toBeTruthy();
        expect(st.tubes.length + st.pins.length, 'no tubes or pins').toBe(0);
        arena(w, () => {
          const m = solid(w, p.positions)!, bb = m.boundingBox();
          expect(m.decompose().length).toBe(1);
          // (nine cells and the tab's two hollows: holes in the slice half way up the hollow; each cell's nubs nearer at a tighter fit)
          const low = m.slice(1);
          expect(low.toPolygons().length).toBe(1 + COUPON_W * COUPON_L + COUPON_TAB);
          const hole = (COUPON_W * 8 * (COUPON_L + COUPON_TAB) * 8 - low.area() - (COUPON_W * 8 - 2 * BOTTOM_WALL) * COUPON_TAB * (8 - 2 * COUPON_TAB_WALL)) / (COUPON_W * COUPON_L);
          expect(hole).toBeLessThan(CELL * CELL);
          expect(bb.max[2] - bb.min[2]).toBeCloseTo(5, 3);
          return [hole];
        }, () => []);
        const f = arena(w, () => [lookAt(w, p)], () => [])[0]!;
        expect(f.hang, `${p.name} hangs ${f.hang.toFixed(1)} mm2 (${f.hangAt}; ${f.hangByHeight})`).toBeLessThanOrEqual(HANG);
        expect(f.islands).toBe(0);
        expect(p.stl.length === tubes.pieces[i].stl.length && p.stl.every((x, n) => x === tubes.pieces[i].stl[n]), 'not the tubes\' underside').toBe(false);
      });
    });
  });
});
