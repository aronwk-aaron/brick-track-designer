// A three-way worked by one lever (threeWayLevers 1): one slider under both blades, three positions. In the middle, the
// straight route, both blades are shut; from there it goes on either way to open one, the other staying shut, its spring
// taking up what the slider goes on. The blades on top were moved as if each opened by a throw either way from the
// middle: there both stood 2 to 3 mm off their stock rails, and no train could pass straight on. Rigid blades have
// no spring to take it up (their post in a plain hole; a prototype blade "can't follow its slider", 2.4 mm3): sprung ones are built, and said.
import { describe, expect, it } from 'vitest';
import { kernel } from '../src/geom/kernel';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { OPTION_DEFAULTS, type PieceOptions, TEMPLATES } from '../src/app/design';
import { goesTogether, solid } from './assembled.shared';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!, name = 'Three-way switch (one throw)';
const said = /a three-way switch with one lever has sprung blades, not rigid ones/;

describe('a three-way worked by one lever', { timeout: 600000 }, () => {
  for (const ballast of ['none', 'ballast'] as const) for (const bladeStyle of ['sprung', 'simple', 'prototype'] as const)
    it(`${bladeStyle} blades, ballast ${ballast}: goes together; in the middle both blades are pressed shut, at each end one's open`, async () => {
      const saved = { ...OPTION_DEFAULTS }, d = structuredClone(TEMPLATES[name]);
      d.options = { ...d.options, ballast, bladeStyle };
      await goesTogether(name, d);
      Object.assign(OPTION_DEFAULTS, APP);
      try {
        const w = await kernel();
        clearBuildCache();
        const b = buildDesign(w, d), slider = b.pieces.find((p) => p.slide)!, bar = solid(w, slider.positions)!, blades = b.pieces.filter((p) => p.turn?.swing);
        expect(b.info.warnings.some((q) => said.test(q))).toBe(bladeStyle !== 'sprung');
        expect(blades).toHaveLength(2);
        /**
         * Where a blade is at rest with the slider f of the way over: its springs either side of the post touch it no more,
         * and would further open and further shut (degrees from shut). None: pressed shut (or, past its open end, open).
         */
        const rests = (p: (typeof blades)[number], f: number) => {
          const { at, by, swing } = p.turn!, m = solid(w, p.positions)!, sl = slider.slide!, there = bar.translate([sl.dir[0] * sl.by * f, sl.dir[1] * sl.by * f, 0]);
          // (from shut (0) on past open: shut as assembled (by), or at its other end)
          const open = by !== 0 ? swing! : -swing!, shut = by !== 0 ? 0 : swing!, v = Array.from({ length: 61 }, (_, k) => m.translate([-at[0], -at[1], 0]).rotate([0, 0, shut + (open * k) / 48]).translate([at[0], at[1], 0]).intersect(there).volume());
          return v.flatMap((x, k) => (x < 0.05 && v.slice(0, k).some((y) => y > 0.2) && v.slice(k + 1).some((y) => y > 0.2) ? [(Math.abs(open) * k) / 48] : []));
        };
        for (const p of blades) {
          const shutAt = p.turn!.by !== 0 ? 0 : 1;
          expect(rests(p, 0.5), `${p.name} in the middle rests open (degrees)`).toEqual([]);
          const r = rests(p, 1 - shutAt), mid = r.reduce((t, x) => t + x, 0) / r.length;
          expect(mid, `${p.name} at its open end (degrees)`).toBeGreaterThan(0.9 * Math.abs(p.turn!.swing!));
        }
      } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
    });
});
