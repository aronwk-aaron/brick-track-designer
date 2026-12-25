// Raised train track stands on pillars, as the reference's: a beam across under the track on two pillars beside it.
// Round the helix the upper turn's beam is on the lower turn's pillars, carried on up: every place held up, and
// nothing in the lower track's trains' way (6 studs wide, as tall as a LEGO train and some).
import { describe, expect, it } from 'vitest';
import { buildDesign, clearBuildCache, gradeAt, trainPillars } from '../src/app/build';
import { type Design, OPTION_DEFAULTS, type PieceOptions, TEMPLATES, toRoutes } from '../src/app/design';
import { arena, kernel } from '../src/geom/kernel';
import { routeLength, routePose } from '../src/route/route';
import { Scad } from '../src/geom/scad';
import { drop, mates, overlaps, parts, prints, solid } from './assembled.shared';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;
/** Half a LEGO train's width and a little, and how tall it is over its track's bottom (mm). */
const TRAIN_HW = 28, TRAIN_H = 100;

describe('raised train track on pillars', { timeout: 600000 }, () => {
  for (const name of ['Helix (R104, two turns)', 'Grade up at 2.5%'])
    for (const raisedOn of ['printed', 'lego'] as const)
      it(`${name}, ${raisedOn}: every place held up, nothing in the lower track's way`, async () => {
        const saved = { ...OPTION_DEFAULTS };
        Object.assign(OPTION_DEFAULTS, APP);
        try {
          clearBuildCache();
          const d = structuredClone(TEMPLATES[name]);
          d.options = { ...d.options, raisedOn };
          const b = buildDesign(await kernel(), d);
          expect(b.info.warnings.filter((w) => /hold it up/.test(w))).toEqual([]);
          const sup = b.pieces.filter((p) => /^track-support/.test(p.name));
          if (raisedOn === 'printed') expect(sup.length).toBeGreaterThan(0);
          else expect(sup.length).toBe(0);
          // (the size said: as it stands, lifted onto its grade, with what it stands on)
          expect(b.info.size[2]).toBeGreaterThan(/Helix/.test(name) ? 250 : 15);
          expect(b.info.pieces).toBe(b.pieces.length);
          // (the track's centre line, every 4 mm, at its height (its bottom))
          const line: [number, number, number][] = [];
          for (const r of d.routes) {
            const rt = toRoutes({ ...d, routes: [r] })[0];
            if (!rt) continue;
            const L = routeLength(rt);
            for (let s = 0; s <= L; s += 4) { const p = routePose(rt, s); line.push([p[0], p[1], gradeAt(r, L, s)]); }
          }
          for (const p of sup) {
            const v = p.positions;
            // (the part fits the bed: 256 square)
            let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
            for (let i = 0; i < v.length; i += 3) { x0 = Math.min(x0, v[i]); x1 = Math.max(x1, v[i]); y0 = Math.min(y0, v[i + 1]); y1 = Math.max(y1, v[i + 1]); }
            expect(Math.hypot(x1 - x0, y1 - y0)).toBeLessThan(256);
            // (none of it where a train on track below runs, above its rails: no corner there, and no tall side (a
            // pillar's) up through there)
            const bad: string[] = [];
            const segDist = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
              const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
              return Math.hypot(px - ax - t * dx, py - ay - t * dy);
            };
            for (const [lx, ly, lh] of line) {
              if (lx < x0 - TRAIN_HW || lx > x1 + TRAIN_HW || ly < y0 - TRAIN_HW || ly > y1 + TRAIN_HW) continue;
              const z0 = lh + 10, z1 = lh + TRAIN_H;
              for (let i = 0; i < v.length; i += 9) {
                const zs = [v[i + 2], v[i + 5], v[i + 8]], lo = Math.min(...zs), hi = Math.max(...zs);
                if ((hi <= z0 || lo >= z1) && !(lh < 3.2 && lo < 12)) continue;
                // (the triangle's footprint: its corners, and for a tall side the line along its foot)
                const near = [0, 3, 6].some((k) => Math.hypot(v[i + k] - lx, v[i + k + 1] - ly) < TRAIN_HW)
                  || [[0, 3], [3, 6], [6, 0]].some(([a, c]) => segDist(lx, ly, v[i + a], v[i + a + 1], v[i + c], v[i + c + 1]) < TRAIN_HW);
                // (and by track on the baseplate, nothing on its sleepers (32 either side), up to its rails' top)
                const onBed = lh < 3.2 && lo < 12 && [0, 3, 6].some((k) => v[i + k + 2] < 12 && Math.hypot(v[i + k] - lx, v[i + k + 1] - ly) < 33);
                if (near || onBed) { bad.push(`${p.name} over ${lx.toFixed(0)}, ${ly.toFixed(0)} (height ${lh.toFixed(0)}): ${lo.toFixed(0)} to ${hi.toFixed(0)}`); break; }
              }
              if (bad.length) break;
            }
            expect(bad.slice(0, 5).join('; ')).toBe('');
          }
        } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
      });
  it('on ballast printed apart from its track: the pillars stand under the ballast, as tall as with the two in one', async () => {
    const w = await kernel(), top = (p: { positions: Float32Array }, lowest = false) => { let z = lowest ? Infinity : -Infinity; for (let i = 2; i < p.positions.length; i += 3) z = lowest ? Math.min(z, p.positions[i]) : Math.max(z, p.positions[i]); return z; };
    for (const ballast of ['ballast', 'buddy'] as const) {
      const at = (trackBallast: 'together' | 'apart') => {
        clearBuildCache();
        const b = buildDesign(w, { version: 1, gaugeStuds: 4, options: { legoTrack: 'print', splitTrack: 'lengths', ballast, trackBallast }, routes: [{ name: 'A', x: 0, y: 0, heading: 0, monoHeight: 9, segs: [{ kind: 'straight', studs: 32 }] }] });
        return { sup: b.pieces.filter((p) => /^track-support/.test(p.name)), under: Math.min(...b.pieces.filter((p) => /^track(?!-support)/.test(p.name)).map((p) => top(p, true))) };
      };
      const one = at('together'), apart = at('apart');
      expect(apart.sup.length).toBe(one.sup.length);
      expect(apart.sup.length).toBeGreaterThan(0);
      // (the beam's top, less its studs, is the ballast's underside: they were a ballast's height into it, 3.2 or 6.4 mm)
      for (const p of apart.sup) expect(top(p) - 1.8, `${ballast}: ${p.name}`).toBeCloseTo(apart.under, 1);
      expect(apart.sup.map((p) => top(p))).toEqual(one.sup.map((p) => top(p)));
    }
    clearBuildCache();
  });
  it('on a bed a pillar part fits only corner to corner (119.8 x 31.8 mm), its file lies turned to fit it', async () => {
    const w = await kernel(), turned = (bed: number) => {
      clearBuildCache();
      const b = buildDesign(w, { version: 1, gaugeStuds: 4, options: { legoTrack: 'print', printBedX: bed, printBedY: bed }, routes: [{ name: 'A', x: 0, y: 0, heading: 0, monoHeight: 9, segs: [{ kind: 'straight', studs: 32 }] }] });
      const sup = b.pieces.filter((p) => /^track-support/.test(p.name));
      expect(sup.length).toBeGreaterThan(0);
      // (none too big for the bed, by the build's own word; and each file within it as it lies)
      expect(b.info.warnings.filter((q) => /printed pillars/.test(q))).toEqual([]);
      for (const p of b.pieces) expect(prints(w, p, bed, bed), `${p.name}, ${bed} mm`).toEqual([]);
      expect(b.info.turned).toBe(b.pieces.filter((p) => p.bedTurn).length);
      return sup.map((p) => !!p.bedTurn);
    };
    for (const bed of [108, 112, 119]) expect(turned(bed), `${bed} mm`).not.toContain(false);
    // (one it fits as it is: not turned)
    expect(turned(120)).not.toContain(true);
    clearBuildCache();
  });
  // (the pillars that go up past track below, or stand beside it, off its bed: they stood 3.9 mm in ballast one stud past
  // the sleepers, 82 mm3 a pillar and turn, and in the sleepers of track crossing 36 mm from their middle)
  const st = (studs: number) => [{ kind: 'straight' as const, studs }], at = (h: number, segs: Design['routes'][number]['segs'], more = {}) => ({ name: `${h} up`, x: 0, y: 0, heading: 0, ...(h && { monoHeight: h, monoHeightEnd: h }), segs, ...more });
  const turns = [0, 1, 2, 3].map(() => ({ kind: 'curve' as const, radius: 40, angle: 180 }));
  const past: [string, Design['routes'], Partial<PieceOptions>, number][] = [
    ['a helix on ballast', [at(0, turns, { monoHeight: 0, monoHeightEnd: 32 })], { ballast: 'ballast' }, 127.8 + 0.8],
    ['one along another on ballast', [at(12, st(32)), at(48, st(32))], { ballast: 'ballast' }, 128.6],
    ['one along another on ballast with its buddy layer', [at(12, st(32)), at(48, st(32))], { ballast: 'buddy' }, 144.6],
    ['along track on the baseplate, on ballast', [at(0, st(32)), at(36, st(32))], { ballast: 'ballast' }, 128.6],
    ['across another on ballast', [at(48, st(64)), at(12, st(48), { x: 24, y: 37, heading: 90 })], { ballast: 'ballast' }, 119.8],
    ['across another on sleepers', [at(48, st(64)), at(12, st(48), { x: 24, y: 37, heading: 90 })], {}, 119.8],
  ];
  for (const [what, routes, options, wide] of past) for (const raisedOn of ['printed', 'lego'] as const) it(`raised track over raised track (${what}, on ${raisedOn === 'lego' ? 'LEGO' : 'printed pillars'}): what holds the upper one up stands clear of the lower one`, async () => {
    const w = await kernel();
    clearBuildCache();
    const b = buildDesign(w, { version: 1, gaugeStuds: 4, options: { ...APP, legoTrack: 'print', raisedOn, ...options }, routes }), sup = b.pieces.filter((p) => /^track-support/.test(p.name));
    clearBuildCache();
    expect(b.info.warnings.filter((q) => !/climbs|built as if level/.test(q))).toEqual([]);
    // (LEGO's bricks and plates a box each, 12 triangles)
    const lego = b.pieces.filter((p) => p.name === 'risers-bought').flatMap((p) => Array.from({ length: p.positions.length / 108 }, (_, k) => ({ name: `LEGO ${k + 1}`, positions: p.positions.slice(108 * k, 108 * (k + 1)) })));
    const held = [...sup, ...lego], parts2 = b.pieces.filter((p) => p.positions.length && !/support|risers/.test(p.name)).map((p) => ({ p, m: solid(w, p.positions)! })), bad: string[] = [];
    expect(held.length).toBeGreaterThan(3);
    for (const h of held) {
      const m = solid(w, h.positions)!;
      // (its beam in the track tilted on it aside: mayShare's)
      for (const { p, m: q } of parts2) { const v = arena(w, () => m.intersect(q).volume(), () => []), tilt = p.lift ? 64 * 32 * Math.abs(p.lift.slope) : 0; if (v > tilt + 0.5) bad.push(`${h.name} in ${p.name}: ${v.toFixed(1)} mm3`); }
      drop(m);
    }
    for (const { m } of parts2) drop(m);
    expect(bad).toEqual([]);
    // (no wider than clears that)
    for (const p of sup) { const xs = [0, 1].map((k) => p.positions.filter((_, i) => i % 3 === k)), a = xs.map((v) => v.reduce((t, x) => Math.max(t, x), -Infinity) - v.reduce((t, x) => Math.min(t, x), Infinity)); if (what !== 'a helix on ballast') expect(Math.max(...a)).toBeCloseTo(wide, 1); }
  });
  it('where pillars have no room past the lower track, nothing is put there and the build says so', async () => {
    // (on LEGO, ballast 4 studs past the sleepers: pillars clear of it stand further apart than a plate is long)
    clearBuildCache();
    const b = buildDesign(await kernel(), { version: 1, gaugeStuds: 4, options: { ...APP, legoTrack: 'print', raisedOn: 'lego', ballast: 'ballast', ballastLeftStuds: 4 }, routes: [at(12, st(32)), at(48, st(32))] });
    clearBuildCache();
    expect(b.info.warnings.filter((q) => /^3 of the places .*nothing's put there to hold it up/.test(q))).toHaveLength(1);
  });
  it('a beam\'s top is tilted to its track\'s grade (its underside level), so the track sits flat on it; level track\'s as it was', async () => {
    const s = new Scad(await kernel());
    const X = 44, SIDE = 15.8, BEAM = 6.4, H = 32, K = 0.025;
    /** the beam's top at (0, y): the highest point there under the studs' tops (between the studs, at x 0) */
    const topAt = (m: ReturnType<typeof trainPillars>, y: number) => {
      const col = s.intersection(m, s.cube([0.2, 0.2, 200], true).translate([0, y, 0]));
      return col.boundingBox().max[2];
    };
    const level = trainPillars(s, [H], X, SIDE, BEAM), tilted = trainPillars(s, [H], X, SIDE, BEAM, [K]);
    expect(Array.from(trainPillars(s, [H], X, SIDE, BEAM, [0]).getMesh().vertProperties)).toEqual(Array.from(level.getMesh().vertProperties));
    for (const y of [-7.5, 0, 7.5]) {
      expect(topAt(level, y)).toBeCloseTo(H, 3);
      // (the track's bottom there: H at the middle, climbing K a mm)
      expect(topAt(tilted, y)).toBeCloseTo(H + K * y, 2);
    }
    // (0.4 mm from edge to edge on a 2.5% grade, as the track over it)
    expect(topAt(tilted, 7.8) - topAt(tilted, -7.8)).toBeCloseTo(K * 15.6, 2);
    // (its underside level, on the pillars: the beam's lowest point between them where it was)
    const under = (m: ReturnType<typeof trainPillars>) => s.intersection(m, s.cube([40, 40, 12], true).translate([0, 0, H - 3])).boundingBox().min[2];
    expect(under(tilted)).toBeCloseTo(under(level), 6);
    expect(under(level)).toBeCloseTo(H - BEAM, 6);
    // (one solid, studs and all, and a little more or less of it than level: the same on average)
    expect(tilted.decompose()).toHaveLength(1);
    expect(Math.abs(tilted.volume() - level.volume())).toBeLessThan(5);
    // (two levels: each to its own track's climb, the upper one running back the other way)
    const two = trainPillars(s, [H, H + 60], X, SIDE, BEAM, [K, -K]);
    expect(topAt(s.intersection(two, s.cube([200, 200, H + 10]).translate([-100, -100, 0])), 7.5)).toBeCloseTo(H + K * 7.5, 2);
    expect(topAt(two, 7.5)).toBeCloseTo(H + 60 - K * 7.5, 2);
    // (where a grade meets level track over the beam: its top climbs to its middle and is level from there, as the two pieces on it)
    const bent = trainPillars(s, [H], X, SIDE, BEAM, [[K, 0]]);
    for (const y of [-7.5, -4, 0]) expect(topAt(bent, y)).toBeCloseTo(H + K * y, 2);
    for (const y of [4, 7.5]) expect(topAt(bent, y)).toBeCloseTo(H, 2);
    expect(bent.decompose()).toHaveLength(1);
    // (a plain top: no studs, the beam as it was under them)
    const bare = trainPillars(s, [H], X, SIDE, BEAM, [], [true]);
    expect(bare.boundingBox().max[2]).toBeCloseTo(H, 6);
    expect(level.boundingBox().max[2]).toBeCloseTo(H + 1.8 - 0.01, 6);
  });
  // (bought track is held where studs go up into it: under a sleeper's middle or a joint, square to the track there;
  // a beam's studs anywhere else stood in the sleepers, which lie at their own angles round a curve. Not the
  // templates' designs: other radii, level and climbing, and a grade's two ends)
  const raised: [string, Design['routes']][] = [
    ['LEGO R40 curves, level, 5 bricks up', [{ name: 'A', x: 0, y: 0, heading: 0, monoHeight: 15, monoHeightEnd: 15, segs: [{ kind: 'straight', studs: 16 }, { kind: 'curve', radius: 40, angle: 90 }, { kind: 'straight', studs: 16 }] }]],
    ['R56 curves climbing to the right, 2.2%', [{ name: 'A', x: 8, y: 4, heading: 30, monoHeight: 6, monoHeightEnd: 12, segs: [{ kind: 'curve', radius: 56, angle: -90 }] }]],
    ['level, a grade, level again (each a route)', [
      { name: 'A', x: 0, y: 0, heading: 0, monoHeight: 6, monoHeightEnd: 6, segs: [{ kind: 'straight', studs: 32 }] },
      { name: 'B', x: 0, y: 32, heading: 0, monoHeight: 6, monoHeightEnd: 10, segs: [{ kind: 'straight', studs: 64 }] },
      { name: 'C', x: 0, y: 96, heading: 0, monoHeight: 10, monoHeightEnd: 10, segs: [{ kind: 'curve', radius: 104, angle: 22.5 }] }]],
  ];
  for (const [what, routes] of raised) it(`bought track raised (${what}): its beams under its sleepers or joints, their studs up into them; on LEGO risers too`, async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const w = await kernel();
      clearBuildCache();
      const d: Design = { version: 1, gaugeStuds: 4, routes };
      const b = buildDesign(w, d);
      clearBuildCache();
      expect(b.info.warnings.filter((q) => !/climbs/.test(q))).toEqual([]);
      const sup = b.pieces.filter((p) => /^track-support/.test(p.name)), seats = b.pieces.flatMap((p) => p.seats ?? []);
      expect(sup.length).toBeGreaterThan(1);
      expect(seats.length).toBeGreaterThan(4);
      // (each support's middle (its two pillars' feet either side of it) on a seat)
      for (const p of sup) {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (let i = 0; i < p.positions.length; i += 3) { x0 = Math.min(x0, p.positions[i]); x1 = Math.max(x1, p.positions[i]); y0 = Math.min(y0, p.positions[i + 1]); y1 = Math.max(y1, p.positions[i + 1]); }
        expect(Math.min(...seats.map((q) => Math.hypot(q[0] - (x0 + x1) / 2, q[1] - (y0 + y1) / 2))), p.name).toBeLessThan(0.5);
      }
      // (nothing of a beam in the track on it, nor of the track in the next piece; and they come apart)
      const { parts: ps } = parts(w, b.pieces);
      try {
        const o = { ...APP, ...d.options };
        expect(arena(w, () => overlaps(w, ps, o), () => []).join('; ')).toBe('');
        expect(arena(w, () => mates(w, ps, o), () => []).join('; ')).toBe('');
      } finally { for (const q of ps) drop(q.m); }
      // (on LEGO bricks and plates: the same places, nothing said)
      const lg = buildDesign(w, { ...d, options: { raisedOn: 'lego' } as Design['options'] });
      expect(lg.info.warnings.filter((q) => !/climbs/.test(q))).toEqual([]);
      expect(lg.pieces.some((p) => p.name === 'risers-bought')).toBe(true);
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
});
