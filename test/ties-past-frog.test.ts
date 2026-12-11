// Ties past the frog (PieceOptions.tiesPastFrog; switch/base.ts ownReach, geom/crossing.ts ownTie). 'long', the default:
// long ties square to the first route, as ever (the build is what it was). 'route': the long ties stop just past the frog,
// and each route has its own ties from there, square to it and cut short in whole studs towards the other route.
// The switch: a short-radius (R40) left one on sleepers, no ballast, its branch long enough past the frog for ties of its own.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { kernel } from '../src/geom/kernel';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { type Design, OPTION_DEFAULTS, type PieceOptions } from '../src/app/design';
import { BASE_DEFAULTS, switchPlan } from '../src/switch/base';
import type { Route } from '../src/route/route';
import { solid } from './assembled.shared';

// (the default build of this switch before the setting was added: its parts' triangles and the base's volume, mm3)
const PIN_PIECES = ['switch-base:59036', 'switch-points-a:536', 'switch-points-b:556', 'switch-throw:244', 'switch-lever:800'];
const PIN_VOLUME = 70572.005;
const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;
type Built = ReturnType<typeof buildDesign>;
type W = Awaited<ReturnType<typeof kernel>>;
const R = 320, TURN = 56.25, LEN = (R * TURN * Math.PI) / 180;
const sw = (options: Partial<PieceOptions> = {}): Design => ({ version: 1, gaugeStuds: 4, options: { legoTrack: 'print', sleepers: 'sleepers', ballast: 'none', printBedX: 500, printBedY: 500, ...options } as Design['options'],
  routes: [{ name: 'Straight', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 48 }] }, { name: 'Branch', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: TURN }], throwSide: 'left' }] });
const hashes = (b: Built) => b.pieces.map((p) => `${p.name}:${createHash('sha1').update(p.stl ?? new Uint8Array()).digest('hex')}`).sort();
const base = (w: W, b: Built) => { const p = b.pieces.find((q) => /base/.test(q.name))!; return solid(w, p.positions)!; };
/** The branch's centre line s mm along it: where, and how far it has turned (degrees). */
const onBranch = (s: number) => { const a = s / R; return { x: -R + R * Math.cos(a), y: R * Math.sin(a), turn: (a * 180) / Math.PI }; };
/** How much of a thin slab in a tie's top is solid there: len across by 12 along, turned by turn degrees, centred at (x, y). */
const filled = (w: W, m: ReturnType<typeof base>, x: number, y: number, turn: number, len: number) => {
  const probe = w.Manifold.cube([len, 12, 0.4], true).rotate([0, 0, turn]).translate([x, y, 2.8]), hit = m.intersect(probe);
  const f = hit.volume() / probe.volume();
  probe.delete(); hit.delete();
  return f;
};

describe('ties past the frog', { timeout: 900000 }, () => {
  it('the plan: long ties only to just past the frog; then each route\'s own, cut short in whole studs, clear of the other route', () => {
    const A: Route = { id: 'a', start: [0, 0, 0], segments: [{ kind: 'straight', length: 384 }] } as Route;
    const B: Route = { id: 'b', start: [0, 0, 0], segments: [{ kind: 'arc', radius: R, angle: TURN }] } as Route;
    const p = { ...BASE_DEFAULTS, printBedX: 500, printBedY: 500 };
    const long = switchPlan([A, B], [[0, 1, 12]], p, 1), route = switchPlan([A, B], [[0, 1, 12]], { ...p, tiesPastFrog: 'route' }, 1);
    const frogY = route.frogs[0].pt[1];
    expect(long.perRoute).toBe(false);
    expect(Math.max(...long.longTieYs)).toBeGreaterThan(frogY + 32);
    // (the last long tie: the one just past the frog, where a tie of a route's own would stop short of its own rail)
    expect(Math.max(...route.longTieYs)).toBeLessThan(frogY + 32);
    expect(route.longTieYs.length).toBeLessThan(long.longTieYs.length);
    expect(long.routeTieList[1].length).toBe(0);
    expect(route.routeTieList[1].length).toBeGreaterThanOrEqual(2);
    for (const [i, ss] of route.routeTieList.entries()) for (const s of ss) {
      const [lo, hi] = route.routeTieSpan(i, s);
      // (whole studs, and under both its own rails)
      expect(Math.abs((lo / 8) - Math.round(lo / 8)) + Math.abs((hi / 8) - Math.round(hi / 8))).toBeLessThan(1e-6);
      expect(lo).toBeLessThanOrEqual(-route.G - 3.9); expect(hi).toBeGreaterThanOrEqual(route.G + 3.9);
    }
    // (past the frog along the branch)
    for (const s of route.routeTieList[1]) expect(s).toBeGreaterThan(route.frogs[0].sj);
  });
  it('built: the branch\'s ties past the frog are square to the branch, no long tie under it there; one solid; the default as it was', async () => {
    const saved = { ...OPTION_DEFAULTS }; Object.assign(OPTION_DEFAULTS, APP, { antistudFit: 0.06 }); // (the fit it was measured at)
    try {
      const w = await kernel();
      clearBuildCache();
      const plain = buildDesign(w, sw()), long = buildDesign(w, sw({ tiesPastFrog: 'long' })), route = buildDesign(w, sw({ tiesPastFrog: 'route' }));
      expect(plain.info.warnings).toEqual([]); expect(route.info.warnings).toEqual([]);
      // (the default: the same files with the setting left out or set to it; and what it was before there was one)
      expect(hashes(long)).toEqual(hashes(plain));
      const mp = base(w, plain), mr = base(w, route);
      expect(plain.pieces.map((q) => `${q.name}:${q.positions.length / 9}`)).toEqual(PIN_PIECES);
      expect(mp.volume()).toBeCloseTo(PIN_VOLUME, 1);
      expect(hashes(route)).not.toEqual(hashes(plain));
      expect(mr.decompose().filter((q) => q.volume() > 0.01).length).toBe(1);
      // (the branch's own ties, counted back from its end as a route's are: a sleeper and a gap apart)
      for (const s of [LEN - 32, LEN - 64]) {
        const { x, y, turn } = onBranch(s);
        // (square to the branch: a slab across it there, turned as it has turned, is all tie)
        expect(filled(w, mr, x, y, turn, 60), `route: a tie square to the branch at ${s.toFixed(0)}`).toBeGreaterThan(0.97);
        // (and not square to the straight: the same slab unturned is mostly over the gaps)
        expect(filled(w, mr, x, y, 0, 60), `route: no tie square to the straight at ${s.toFixed(0)}`).toBeLessThan(0.7);
        expect(filled(w, mp, x, y, turn, 60), `default: no tie of the branch's own at ${s.toFixed(0)}`).toBeLessThan(0.7);
      }
      // (the default's long tie two past the frog, under the branch too, square to the straight: gone)
      const under = onBranch(R * Math.asin(208 / R));
      expect(filled(w, mp, under.x, 208, 0, 40), 'default: a long tie under the branch at y = 208').toBeGreaterThan(0.97);
      expect(filled(w, mr, under.x, 208, 0, 40), 'route: none there').toBeLessThan(0.7);
      mp.delete(); mr.delete();
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
});
