// A switch's long tie past its branch's end reaches under the track that goes on, and no further (switch/base.ts pastEnd).
// Found: an R104 switch whose branch turns 33.75 degrees and ends, its other track going on: the next long tie, 42 mm past
// the branch's end, still reached out to where the branch would be: 481 mm3 of it in the part of the switch beside.
import { describe, expect, it } from 'vitest';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { type Design, OPTION_DEFAULTS, type PieceOptions, toRoutes } from '../src/app/design';
import { kernel } from '../src/geom/kernel';
import { railPoint, routeLength, routePose } from '../src/route/route';
import { drop, parts } from './assembled.shared';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;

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
        const band = new w.CrossSection([[...side(-32.5), ...side(32.5).reverse()]]), end = routePose(on, L);
        const past = w.CrossSection.union([band, w.CrossSection.square([80, 40], true).rotate(end[2]).translate([end[0], end[1]])]);
        const out = ps.map((q) => { const cs = q.m.slice(2.9).subtract(past).intersect(w.CrossSection.square([4000, 4000]).translate([-2000, top])); return { name: q.p.name, area: cs.area() }; }).filter((x) => x.area > 20);
        expect(out.map((x) => `${x.name}: ${x.area.toFixed(0)} mm2 of sleeper beside the track that goes on`).join('; ')).toBe('');
      } finally { for (const q of ps) drop(q.m); }
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
});
