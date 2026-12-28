// A long tie isn't made longer away from the track beside it, whichever way that track is drawn (geom/crossing.ts
// longTie). Found: on the double turnout of R104 and R120 and its T-junction, a straight's sleepers were made longer away
// from the curve beside it, which is drawn the other way, and stood in the next part's: 480 to 727 mm3.
import { describe, expect, it } from 'vitest';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { type Design, OPTION_DEFAULTS, type PieceOptions, TEMPLATES, toRoutes } from '../src/app/design';
import { CROSSING_DEFAULTS, crossingPiece } from '../src/geom/crossing';
import { arena, kernel } from '../src/geom/kernel';
import { Scad } from '../src/geom/scad';
import { railPoint, routeLength, routePose } from '../src/route/route';
import { drop, overlaps, parts } from './assembled.shared';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;

describe('long ties and the tracks beside them', { timeout: 900000 }, () => {
  it('beside a track drawn the same way or the other way, no sleeper runs out on the free side', async () => {
    const w = await kernel(), sc = new Scad(w);
    // (a straight and one leaning out from it at 10 degrees, their long ties across both)
    const build = (back: boolean) => {
      const a = (10 * Math.PI) / 180, L = 32, x = 6, B = back ? { name: 'B', x: x + L * Math.sin(a), y: L * Math.cos(a), heading: 170, segs: [{ kind: 'straight' as const, studs: L }] } : { name: 'B', x, y: 0, heading: -10, segs: [{ kind: 'straight' as const, studs: L }] };
      const rts = toRoutes({ version: 1, gaugeStuds: 4, routes: [{ name: 'A', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 32 }] }, B] });
      const m = crossingPiece(sc, rts, { ...CROSSING_DEFAULTS, sleepers: 'sleepers', supports: false }).slice(2.6), b = m.bounds();
      return { area: m.area(), left: b.min[0], right: b.max[0] };
    };
    const one = build(false), other = build(true);
    // (nothing of either sleeper out on the straight's free side: its own end's 32 mm)
    expect(one.left).toBeCloseTo(-32, 1);
    expect(other.left).toBeCloseTo(-32, 1);
    // (and the track beside has sleepers under it either way, out to its own ends)
    expect(other.right).toBeCloseTo(one.right, 0);
    expect(other.area).toBeGreaterThan(0.7 * one.area);
  });
  // (found: the T-junction of R40 and R56 cut for a 150 mm bed, its middle's straight, on long ties with the track on its
  // other side: the curve leaning out from it ends there, the rest of it the next part, and the straight's next tie ran on
  // out under it: 1565 mm3 of it in that part)
  it('past the end of a track leaning out from it, no sleeper runs out to where that track would be', async () => {
    const w = await kernel(), sc = new Scad(w), a = (30 * Math.PI) / 180;
    for (const side of [1, -1]) {
      // (the track beside ends 11 studs out from the straight, 23 along it)
      const L = 12, x = 11, y = 23, x0 = x - L * Math.sin(a), y0 = y - L * Math.cos(a);
      const st = (name: string, at: number, y2: number, heading: number, studs: number) => ({ name, x: side * at, y: y2, heading: side * heading, segs: [{ kind: 'straight' as const, studs }] });
      const rts = toRoutes({ version: 1, gaugeStuds: 4, routes: [st('A', 0, 0, 0, 40), st('B', x0, y0, -30, L), st('C', -7, 0, 0, 40)] });
      const m = crossingPiece(sc, rts, { ...CROSSING_DEFAULTS, sleepers: 'sleepers', supports: false }).slice(2.6);
      // (past the end of its base, 4 studs either side of its middle, and its connector's peg and clip)
      const past = m.intersect(w.CrossSection.square([1000, 1000]).translate([-500, y * 8 + 32 * Math.sin(a) + 10])).bounds();
      expect(side > 0 ? past.max[0] : -past.min[0], side > 0 ? 'right' : 'left').toBeCloseTo(32, 1);
      // (the ties under the other two are as they were)
      expect(side > 0 ? -past.min[0] : past.max[0]).toBeCloseTo(88, 1);
    }
  });
  for (const name of ['Double turnout R104 and R120, right', 'T-junction R104 and R120']) it(`${name}: no sleeper of one part in another's`, async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const w = await kernel(), d = structuredClone(TEMPLATES[name]), o = { ...APP, ...d.options };
      clearBuildCache();
      const b = buildDesign(w, d);
      clearBuildCache();
      const ps = parts(w, b.pieces.filter((p) => /^track|-base/.test(p.name))).parts;
      try {
        const found = arena(w, () => overlaps(w, ps, o), () => []);
        // (a sleeper's end in another's is hundreds of mm3; these templates have a few corners and joints up to some tens
        // yet, each a fault of its own: said, not checked here)
        if (found.length) console.warn(`${name}: ${found.join('; ')}`);
        expect(found.filter((q) => Number(/overlap: ([\d.]+) mm3/.exec(q)![1]) > 100)).toEqual([]);
      } finally { for (const q of ps) drop(q.m); }
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
});

// A switch's long tie past its branch's end reaches under the track that goes on, and no further (switch/base.ts pastEnd).
// Found: an R104 switch whose branch turns 33.75 degrees and ends, its other track going on: the next long tie, 42 mm past
// the branch's end, still reached out to where the branch would be: 481 mm3 of it in the part of the switch beside.
describe('long ties past a branch\'s end', { timeout: 600000 }, () => {
  it('reach under the track that goes on only', async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const w = await kernel(), d: Design = { version: 1, gaugeStuds: 4, options: { legoTrack: 'print' }, routes: [
        { name: 'On', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 16 }, { kind: 'curve', radius: 104, angle: 56.25 }] },
        { name: 'Branch', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 104, angle: 33.75 }], throwSide: 'left' }] };
      const [on, branch] = toRoutes(d);
      clearBuildCache();
      const b = buildDesign(w, structuredClone(d)), ps = parts(w, b.pieces.filter((p) => /^track|-base/.test(p.name))).parts;
      clearBuildCache();
      try {
        // (past the branch's end, its connector's corners and joints too: only the other track's own bed, a sleeper wide)
        const top = Math.max(...[-32, 0, 32].map((o) => railPoint(branch, routeLength(branch), o)[1])) + 12, L = routeLength(on), n = 200;
        const side = (o: number) => Array.from({ length: n + 1 }, (_, k) => railPoint(on, (L * k) / n, o));
        const band = new w.CrossSection([[...side(-32.5), ...side(32.5).reverse()]], 'NonZero'), end = routePose(on, L);
        const past = w.CrossSection.union([band, w.CrossSection.square([80, 40], true).rotate(end[2]).translate([end[0], end[1]])]);
        // (a long tie lies square to the switch, not to this track, which has turned 30 degrees there: its corner out past the
        // band, 49 mm2, is as it should be; the tie made too long had 700 and more)
        const out = ps.map((q) => { const cs = q.m.slice(2.9).subtract(past).intersect(w.CrossSection.square([4000, 4000]).translate([-2000, top])); return { name: q.p.name, area: cs.area() }; }).filter((x) => x.area > 100);
        expect(out.map((x) => `${x.name}: ${x.area.toFixed(0)} mm2 of sleeper beside the track that goes on`).join('; ')).toBe('');
      } finally { for (const q of ps) drop(q.m); }
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
});
