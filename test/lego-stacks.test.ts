// Raised track on LEGO bricks and plates, on a grade of less than a plate every 16 studs: LEGO goes up in whole plates,
// so a stack there was up to half a plate (1.6 mm) higher or lower than the track (build.ts graded). Where that's more
// than 0.5 mm, a low support printed at the exact height takes its place (geom/lowsupport.ts), on the baseplate or on the
// whole plates under it. Under track less than a brick up it's the same with printed pillars.
import { describe, expect, it } from 'vitest';
import { hangingAt, islandsOf, stlSolid } from '../scripts/printability';
import { buildDesign, clearBuildCache, legoParts } from '../src/app/build';
import { type Design, type DRoute, type PieceOptions, TEMPLATES, toRoutes } from '../src/app/design';
import { plainKind, printedKinds, stlReadme } from '../src/app/exports';
import { arena, kernel } from '../src/geom/kernel';
import { lowSupport } from '../src/geom/lowsupport';
import { Scad } from '../src/geom/scad';
import { DEFAULTS, Track } from '../src/geom/track';
import { type Pose, routeLength, routePose, routeSOf } from '../src/route/route';
import { drop, solid } from './assembled.shared';

const raise = async (routes: Partial<DRoute>[], options: Partial<PieceOptions>) => {
  clearBuildCache();
  const b = buildDesign(await kernel(), { version: 1, gaugeStuds: 4, options: { legoTrack: 'print', ...options }, routes: routes.map((r, k) => ({ name: 'ABC'[k], x: 0, y: 0, heading: 0, ...r })) } as Design);
  clearBuildCache();
  return b;
};
type Built = Awaited<ReturnType<typeof raise>>;
const up = (h0: number, h1: number, studs: number, more: Partial<DRoute> = {}): Partial<DRoute> => ({ monoHeight: h0, monoHeightEnd: h1, segs: [{ kind: 'straight', studs }], ...more });
const low = (b: Built) => b.pieces.filter((p) => /^track-low-support/.test(p.name));
const qty = (b: Built) => Object.fromEntries(legoParts(b.pieces).map((p) => [p.part, p.qty]));
const box = (v: ArrayLike<number>, from = 0, to = v.length) => { const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]; for (let i = from; i < to; i++) { b[i % 3] = Math.min(b[i % 3], v[i]); b[i % 3 + 3] = Math.max(b[i % 3 + 3], v[i]); } return b; };
/** The LEGO under the track, each stack a box (12 triangles). */
const stacks = (b: Built) => { const v = b.pieces.find((p) => p.name === 'risers-bought')?.positions ?? new Float32Array(); return Array.from({ length: v.length / 108 }, (_, k) => box(v, k * 108, (k + 1) * 108)); };
/** How far a stack or a support's top is over an even grade at its middle, for a straight up y from h0 to h1 plates (stud: its studs' height off its top). */
const off = (b: number[], stud: number, h0: number, h1: number, studs: number) => b[5] - stud - 3.2 * (h0 + ((h1 - h0) * (b[1] + b[4])) / 2 / (studs * 8));

describe('raised track on LEGO stacks', { timeout: 120000 }, () => {
  for (const [what, h0, h1, studs, raisedOn, plates, lows, lego] of [
    ['1.25%, on LEGO bricks', 2, 5, 96, 'lego', 4, 3, { 3007: 4, 3034: 7 }], ['0.83%, on LEGO bricks', 1, 3, 96, 'lego', 3, 4, { 3007: 1, 3034: 3 }],
    ['0.63%, printed pillars but under a brick up', 0, 2, 128, 'printed', 2, 5, { 3034: 3 }],
  ] as const) it(`${what}: every place at the track's height, whole plates where they fit it, printed where they don't`, async () => {
    const b = await raise([up(h0, h1, studs)], { raisedOn }), ls = low(b), st = stacks(b), slope = (3.2 * (h1 - h0)) / (studs * 8);
    expect(ls).toHaveLength(lows);
    // (the LEGO on its own, and under a printed one: those have the printed one's bottom on their top)
    const under = st.filter((q) => ls.some((p) => { const t = box(p.positions); return Math.abs(t[1] + t[4] - q[1] - q[4]) < 1; }));
    expect(st.length - under.length).toBe(plates);
    for (const q of st) if (!under.includes(q)) expect(Math.abs(off(q, 0, h0, h1, studs))).toBeLessThan(0.5);
    for (const p of ls) {
      const t = box(p.positions), h = 3.2 * (h0 + ((h1 - h0) * (t[1] + t[4])) / 2 / (studs * 8)), stud = h - (t[2] || 0) < 3 ? 0 : 1.8;
      // (its highest: its upper edge, or a stud's top there)
      expect(off(t, stud, h0, h1, studs), p.name).toBeGreaterThan(-0.01);
      expect(off(t, stud, h0, h1, studs), p.name).toBeLessThan(8 * slope + 0.02);
      const on = under.find((q) => Math.abs(t[1] + t[4] - q[1] - q[4]) < 1);
      expect(t[2], p.name).toBeCloseTo(on?.[5] ?? 0, 4);
      if (on) expect(h - t[2]).toBeLessThan(6.3);
    }
    // (nothing's off any more, so nothing's said; but the place 0.8 mm up, too low to print anything for)
    expect(b.info.warnings.filter((w) => /LEGO stacks/.test(w))).toEqual([]);
    expect(b.info.warnings.filter((w) => /nothing put there/.test(w))).toHaveLength(raisedOn === 'printed' ? 1 : 0);
    // (the parts list and the counts: whole plates only in LEGO, the rest printed)
    expect(qty(b)).toEqual(lego);
    expect(b.info.pieces).toBe(b.pieces.length);
    expect(printedKinds(b.pieces).find(([k]) => k === 'track-low-support')).toEqual(['track-low-support', lows]);
    const w = await kernel(), vol = b.pieces.filter((p) => !p.lego).reduce((v, p) => { const m = solid(w, p.positions)!, x = m.volume(); drop(m); return v + x; }, 0);
    expect(Math.abs(b.info.volume - vol) / vol).toBeLessThan(0.02);
  });
  it('nothing printed where each is at the track\'s height: a plate every 16 studs, or level', async () => {
    for (const [h0, h1] of [[1, 7], [4, 4]]) {
      const b = await raise([up(h0, h1, 96)], { raisedOn: 'lego' }), st = stacks(b);
      expect(st).toHaveLength(7);
      for (const q of st) expect(Math.abs(off(q, 0, h0, h1, 96))).toBeLessThan(0.01);
      expect(low(b)).toEqual([]);
      expect(b.info.warnings).toEqual([]);
    }
  });
  it('over other raised track, on 2 x 14 plates: on the beam, whose bricks are whole plates', async () => {
    const b = await raise([up(4, 4, 64), up(36, 38, 64)], { raisedOn: 'lego' }), ls = low(b).map((p) => box(p.positions)), st = stacks(b);
    // (36.5 and 37.5 plates up: at 35 and 36 plates of LEGO, 4.8 mm printed)
    expect(ls).toHaveLength(2);
    ls.forEach((t, k) => { expect(t[2]).toBeCloseTo([112, 115.2][k], 4); expect(t[5] - 1.8).toBeCloseTo([116.85, 120.05][k], 2); });
    for (const t of ls) expect(st.some((q) => Math.abs(q[5] - t[2]) < 0.01 && q[3] - q[0] > 111 && Math.abs(q[1] + q[4] - t[1] - t[4]) < 0.1)).toBe(true);
    expect(b.info.warnings.filter((w) => /LEGO stacks/.test(w))).toEqual([]);
    expect(qty(b)['91988']).toBe(20);
  });
  it('under other raised track, too low for a beam: on the baseplate, nothing below it, the pillars for the upper track alone', async () => {
    // (3.2, 4.8 and 6.4 mm up; the beam under the first two was up to a plate below the baseplate)
    for (const raisedOn of ['printed', 'lego'] as const) {
      const b = await raise([up(1, 2, 32), up(36, 36, 32)], { raisedOn }), all = b.pieces.filter((p) => /support/.test(p.name)).map((p) => box(p.positions));
      for (const q of [...all, ...stacks(b)]) expect(q[2]).toBeGreaterThan(-1e-6);
      expect(low(b)).toHaveLength(1);
      expect(box(low(b)[0].positions)[5]).toBeCloseTo(4.8 + 1.8 + 0.05, 2);
      expect(qty(b)['3034']).toBe(1);
      expect(b.info.warnings).toEqual([]);
    }
  });
  it('on ballast, climbing from the baseplate: what holds it stands on the baseplate and reaches the ballast\'s underside', async () => {
    // (the ballast's bottom is on the baseplate where the grade starts, so the supports are as high as under track alone:
    // they were the ballast's height short, 3.2 or 6.4 mm)
    const kinds = (b: Built) => b.pieces.filter((p) => /^track-(low-)?support/.test(p.name)).map((p) => { const t = box(p.positions); return +(t[5] - t[2]).toFixed(2); }).sort((p, q) => p - q);
    for (const raisedOn of ['printed', 'lego'] as const) {
      const plain = await raise([up(0, 5, 64)], { raisedOn });
      for (const [ballast, h] of raisedOn === 'lego' ? [['ballast', 3.2]] as const : [['ballast', 3.2], ['buddy', 6.4]] as const) {
        const b = await raise([up(0, 5, 64)], { raisedOn, ballast }), sup = b.pieces.filter((p) => /^track-(low-)?support/.test(p.name)).map((p) => box(p.positions));
        expect(kinds(b), `${raisedOn}, ${ballast}`).toEqual(kinds(plain));
        expect(qty(b), `${raisedOn}, ${ballast}`).toEqual(qty(plain));
        // (the baseplate: under the ballast at the grade's foot, the lowest there is)
        const lowest = Math.min(...b.pieces.map((p) => box(p.positions)[2]));
        expect(lowest).toBeGreaterThan(-h - 0.2);
        const feet = [...sup.filter((q) => !stacks(b).some((s2) => Math.abs(s2[5] - q[2]) < 0.01)), ...stacks(b).filter((q) => q[2] < 3)];
        expect(feet.length).toBeGreaterThan(3);
        for (const q of feet) expect(q[2]).toBeCloseTo(-h, 4);
      }
    }
    // (all of it raised, none on the baseplate: its Height is from the baseplate, as it was)
    for (const q of stacks(await raise([up(4, 4, 32)], { raisedOn: 'lego', ballast: 'ballast' }))) { expect(q[2]).toBeCloseTo(0, 5); expect(q[5]).toBeCloseTo(9.6, 4); }
  });
  it('the helix on LEGO: every stack at its height', async () => {
    const d = structuredClone(TEMPLATES['Helix (R104, two turns)']);
    const b = await raise(d.routes, { ...d.options, legoTrack: 'lego', raisedOn: 'lego' });
    expect(low(b).length).toBeGreaterThan(40);
    expect(b.info.warnings.filter((w) => /LEGO stacks/.test(w))).toEqual([]);
  });
  it('steep: its top follows the grade; too low to print at the grade\'s foot, it\'s said', async () => {
    // (8%: a flat top would lift the track 0.6 mm at one edge)
    const b = await raise([up(0, 13, 64)], { raisedOn: 'lego' }), w = await kernel(), slope = (13 * 3.2) / 512;
    expect(low(b)).toHaveLength(3);
    for (const p of low(b)) {
      const m = solid(w, p.positions)!, t = box(p.positions), y = (t[1] + t[4]) / 2, top = (dy: number) => { const c = w.Manifold.cube([0.1, 0.1, 100], true).translate([0, y + dy, 50]).intersect(m), z = c.boundingBox().max[2]; drop(c); return z; };
      for (const dy of [-7.5, 0, 7.5]) expect(top(dy), `${p.name} ${dy}`).toBeCloseTo(slope * (y + dy), 1);
      drop(m);
    }
    const foot = await raise([up(0, 1, 64)], {});
    expect(foot.info.warnings).toEqual(['1 of the places under raised track has nothing put there: the track is only about 1 mm up, too low for a support that prints']);
    expect(low(foot).map((p) => +box(p.positions)[5].toFixed(1))).toEqual([1.6, 2.4]);
  });
  it('none in the bed of other track on the baseplate', async () => {
    const b = await raise([up(0, 3, 96), { x: 4, segs: [{ kind: 'straight', studs: 96 }] }], {});
    for (const p of low(b)) expect(box(p.positions)[5] - 1.8).toBeGreaterThan(3.2);
  });
  it('too big for the print bed: said, each ringed where it stands', async () => {
    const b = await raise([up(2, 5, 96)], { raisedOn: 'lego', printBedX: 45, printBedY: 45 });
    expect(b.info.warnings.filter((w) => /low supports/.test(w))).toEqual(['the printed low supports under raised track don\'t fit the 45 x 45 print bed: they aren\'t cut']);
    expect(b.overlay.issues.filter((q) => /^A part 64 x 16 mm/.test(q.text))).toHaveLength(3);
    const fits = await raise([up(2, 5, 96)], { raisedOn: 'lego', printBedX: 100, printBedY: 100 });
    expect(fits.info.warnings.filter((w) => /low supports/.test(w))).toEqual([]);
  });
  it('the README in the download says each one\'s height and what goes under it; the parts list its kind in plain words', async () => {
    expect(plainKind('track-low-support')).toBe('Low support under raised track (at its exact height)');
    const txt = stlReadme((await raise([up(2, 5, 96)], { raisedOn: 'lego' })).pieces, 'x').split('\n').filter((l) => /low-support/.test(l));
    expect(txt).toEqual([[8, 'the baseplate'], [4.8, '2 plates of LEGO'], [4.8, '3 plates of LEGO']].map(([h, on], k) => `  x-track-low-support${k + 1}.stl: Low support under raised track (at its exact height) (${k + 1} of 3) [${(h as number).toFixed(1)} mm high without its studs, on ${on}]`));
  });
});

describe('a printed low support', { timeout: 300000 }, () => {
  const arc = (h0: number, h1: number, radius: number, angle: number) => ({ monoHeight: h0, monoHeightEnd: h1, segs: [{ kind: 'curve' as const, radius, angle }] });
  for (const [what, routes, options] of [
    ['a curve, off the baseplate\'s rows', [arc(1, 3, 40, 180)], {}],
    ['a curve on ballast, on LEGO bricks', [arc(2, 5, 56, 180)], { ballast: 'ballast', raisedOn: 'lego' }],
    ['a curve on ballast with a flat underside', [arc(3, 4.5, 56, 90)], { ballast: 'buddy', bottomStyle: 'float' }],
    ['a straight, a square cell for each stud', [up(1, 3, 96)], { grip: 'cells' }],
    ['a curve, its underside lined up with the track', [arc(1, 3, 40, 180)], { undersideGrid: 'track' }],
    ['bought curves', [arc(1, 3, 40, 180)], { legoTrack: 'lego' }],
  ] as [string, Partial<DRoute>[], Partial<PieceOptions>][]) it(`${what}: the track lies on it, its studs up into the underside`, async () => {
    const w = await kernel(), b = await raise(routes, { splitTrack: 'lengths', ...options }), ls = low(b);
    expect(ls.length).toBeGreaterThan(2);
    const others = b.pieces.filter((p) => !ls.includes(p) && p.positions.length && p.name !== 'risers-bought');
    const over = ls.flatMap((p) => arena(w, () => {
      const m = solid(w, p.positions)!;
      return others.flatMap((q) => { const v = solid(w, q.positions)!.intersect(m).volume(); return v > 3.5 ? [`${p.name} in ${q.name}: ${v.toFixed(1)} mm3`] : []; });
    }, () => []));
    // (the studs' own press in the tubes, and a curve's tilt: a stud in a wall is 10 mm3 and more)
    expect(over).toEqual([]);
    // (and against the track's underside all along its middle: no gap there over 0.1 mm)
    const rt = toRoutes({ version: 1, gaugeStuds: 4, routes: routes.map((r) => ({ name: 'A', x: 0, y: 0, heading: 0, ...r })) } as Design)[0], L = routeLength(rt), bed = options.ballast === 'buddy' ? 6.4 : options.ballast ? 3.2 : 0;
    for (const p of ls) {
      const t = box(p.positions), sv = routeSOf(rt, [(t[0] + t[3]) / 2, (t[1] + t[4]) / 2]), h = 3.2 * (routes[0].monoHeight! + ((routes[0].monoHeightEnd! - routes[0].monoHeight!) * sv) / L) - bed, q = routePose(rt, sv);
      const m = solid(w, p.positions)!, c = w.Manifold.cube([0.1, 0.1, 100], true).translate([q[0], q[1], 0]).intersect(m);
      // (there, or on the stud that's there)
      const z = c.boundingBox().max[2];
      expect(Math.min(Math.abs(z - h), Math.abs(z - h - 1.8)), p.name).toBeLessThan(0.05);
      drop(c); drop(m);
    }
  });
  it('prints as it stands: one part, flat on the bed, nothing hanging, no islands, whichever way the studs under it run', async () => {
    const w = await kernel(), s = new Scad(w), t = new Track(s, { ...DEFAULTS, gaugeStuds: 4 }), bad: string[] = [];
    const at: [number, Pose][] = [[1, [0, 0, 0]], [2.6, [0, 0, 0]], [3.7, [0, 0, 0]], [9.4, [0, 0, 0]], [4, [0, 4, 0]], [1, [1.3, 2.1, 20]], [4, [1.3, 2.1, 20]], [4, [2.9, 7.2, 33.75]], [6, [6.1, 3.7, 45]], [4, [4, 0, 78.75]], [4, [6.1, 3.7, 11.25]], [4, [6.1, 3.7, 39.375]], [4, [1.3, 2.1, 67.5]]];
    for (const [h, on] of at) for (const slope of [[0, 0], [0.025, 0]] as [number, number][]) bad.push(...arena(w, () => {
      const m = lowSupport(s, t, h, slope, on, on)!, bb = m.boundingBox(), g = m.getMesh(), P = new Float32Array(g.triVerts.length * 3), n = `${h} mm, studs at ${on.join(' ')}, ${slope.join(' then ')}`, out: string[] = [];
      for (let i = 0; i < g.triVerts.length; i++) for (let k = 0; k < 3; k++) P[i * 3 + k] = g.vertProperties[g.triVerts[i] * g.numProp + k];
      if (m.decompose().length !== 1) out.push(`${n}: in ${m.decompose().length} bodies`);
      if (Math.abs(bb.min[2]) > 1e-6 || m.slice(0.1).area() < 250) out.push(`${n}: ${m.slice(0.1).area().toFixed(0)} mm2 on the bed`);
      // (level: its studs whole, none cut into)
      if (!slope[0]) { const st = m.slice(h + 0.9).decompose().map((c) => c.area()).filter((x) => x > 0), whole = Math.PI * 2.49 ** 2; if (h > 3 ? !st.length || st.some((x) => Math.abs(x - whole) > 0.5) : st.length) out.push(`${n}: studs of ${st.map((x) => x.toFixed(1)).join(', ')} mm2`); }
      const hang = hangingAt(w, m).area, isl = islandsOf(w, m).length;
      if (hang > 1 || isl) out.push(`${n}: hangs ${hang.toFixed(1)} mm2, ${isl} islands`);
      return out;
    }, () => []));
    expect(bad).toEqual([]);
    // (too low: none; steep, its lower edge counts)
    expect(lowSupport(s, t, 0.9, [0, 0], [0, 0, 0])).toBeUndefined();
    expect(lowSupport(s, t, 1.1, [0.1, 0.1], [0, 0, 0])).toBeUndefined();
  });
  it('its file is the part as it stands, on the bed', async () => {
    const w = await kernel();
    for (const p of low(await raise([up(2, 5, 96)], { raisedOn: 'lego' }))) {
      const m = stlSolid(w, p.stl)!, a = box(p.positions), bb = m.boundingBox();
      expect(bb.min[2]).toBeCloseTo(0, 5); expect(bb.max[2]).toBeCloseTo(a[5] - a[2], 3);
      drop(m);
    }
  });
});
