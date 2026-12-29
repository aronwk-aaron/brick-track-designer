// Stepped cuts (pathsplit.ts) joined as the straight cuts are: axle holes, peg
// and clip, rail-end tongues along the path's straight runs; and
// the parts still go together (nothing of one inside its neighbour but the
// joints' own snap fit, which the straight cuts have too).
import { describe, expect, it } from 'vitest';
import { arena, kernel } from '../src/geom/kernel';
import { Scad, type Man } from '../src/geom/scad';
import { DEFAULTS, Track } from '../src/geom/track';
import { CROSSING_DEFAULTS, crossingPiece } from '../src/geom/crossing';
import { OPTION_DEFAULTS, type PieceOptions, TEMPLATES, toRoutes } from '../src/app/design';
import { pathSplit } from '../src/geom/pathsplit';
import { cutFrame, cutPiece, pathJoints, railCrossings, spreadSpots } from '../src/geom/cutter';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { crossover } from './assembly.shared';
import { drop, mates, overlaps, parts as solids, prints } from './assembled.shared';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;

// (a peg and clip's snap fit: 1.4 mm3 of the peg in the clip; a rail-end tongue's: 0.55)
const SNAP = { coupler: 1.45, tongue: 0.6 };

describe('stepped cuts are joined', { timeout: 120000 }, () => {
  for (const [joint, flatRails] of [['lego', true], ['lego', false]] as const)
    it(`${joint}${flatRails ? ', rails cut flat (axle holes)' : ''}`, async () => {
      const w = await kernel(), s = new Scad(w), routes = toRoutes(TEMPLATES['22.5° crossing']);
      const m = crossingPiece(s, routes, { ...CROSSING_DEFAULTS, ballast: 'buddy' });
      const t = new Track(s, { ...DEFAULTS, gaugeStuds: 4 });
      // (a keep-out on the straight way across: the cut steps round it)
      const keep: [number, number, number][] = [[16, 96, 12]];
      const got = pathSplit(s, m, routes, t.c.railOffset, keep, 1, 96, { join: { t, joint, flatRails } })!;
      const plain = pathSplit(s, m, routes, t.c.railOffset, keep, 1, 96)!;
      expect(got.parts).toHaveLength(2);
      expect(got.runs.filter((r) => r.d[0] === 0).length).toBeGreaterThan(0); // (a step in it)
      // (at least two axles across every split; a peg and clip at least one)
      expect(got.couplers).toBeGreaterThanOrEqual(flatRails ? 2 : 1);
      if (!flatRails) expect(got.tongues).toBeGreaterThan(0); else expect(got.tongues).toBe(0);
      const [a, b] = got.parts, vol = (ps: Man[]) => ps.reduce((v, p) => v + p.volume(), 0);
      const over = a.intersect(b).volume();
      if (flatRails) {
        expect(over).toBeLessThan(0.5);
        // (an axle hole each, two studs into each part: some 15 mm2 by 32 mm)
        expect(vol(plain.parts) - vol(got.parts)).toBeGreaterThan(300 * got.couplers);
      } else expect(over).toBeLessThan(got.couplers * SNAP.coupler + got.tongues * SNAP.tongue + 0.5);
    });
});

describe('a straight cut across two rails close beside each other', { timeout: 120000 }, () => {
  // (found: a compact corner on a 150 mm bed, cut just past a frog, the two rails 2.6 mm apart: a tongue joint each, the
  // one's tongues in the other's, 50 mm3 in two parts)
  it('both cut plain: nothing of one part in the other but the pegs in their clips', async () => {
    const w = await kernel(), s = new Scad(w), t = new Track(s, { ...DEFAULTS, gaugeStuds: 4 }), a = (10 * Math.PI) / 180, y = 128;
    for (const gap of [1, 2.6, 3.5]) {
      // (the second track's left rail that far from the first's right one where the cut crosses them)
      const x = 20 + gap + 20 / Math.cos(a), at = (v: number) => (x + (v - y) * Math.tan(a)) / 8;
      const routes = toRoutes({ version: 1, gaugeStuds: 4, routes: [{ name: 'A', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 32 }] }, { name: 'B', x: at(0), y: 0, heading: -10, segs: [{ kind: 'straight', studs: 32 }] }] });
      const m = crossingPiece(s, routes, { ...CROSSING_DEFAULTS, ballast: 'buddy' }), parts = cutPiece(s, t, m, routes, [{ p: [0, y], d: [1, 0] }]);
      expect(parts).toHaveLength(2);
      const bodies = parts[0].intersect(parts[1]).decompose().filter((q) => q.volume() > 0.01 && q.boundingBox().max[2] > 3.3);
      // (the other two rails' joints: a tongue's fit in the next one's)
      expect(bodies.reduce((v, q) => v + q.volume(), 0), `${gap} mm apart`).toBeLessThan(2 * SNAP.tongue);
    }
  });
});

describe('the rails crossing a cut', { timeout: 120000 }, () => {
  // (found: a dome crossing on ballast, a 150 mm bed, two blocks of it either side of a cut: a route ended 0.4 mm past where
  // its rail crossed the cut, and one block, its stretch of it 328.5 mm long, missed it: the other's tongue stood in its
  // rail, 79 mm3. Looked for a step of 0.5 mm at a time, the last step short of the end was left out)
  it('are found to the very end of a route, however long it is', async () => {
    const s = new Scad(await kernel()), all = s.w.CrossSection.square([400, 400], true), rail = (L: number, past = 0.1) => {
      const routes = toRoutes({ version: 1, gaugeStuds: 4, routes: [{ name: 'A', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: L / 8 }] }, { name: 'B', x: 0, y: L / 8, heading: 0, segs: [{ kind: 'straight', studs: 10 }] }] });
      return railCrossings(s, routes, 20, cutFrame([0, L - past], [1, 0]), all).map((r) => Math.round(r[0])).sort((p, q) => p - q);
    };
    for (const L of [100, 100.2, 100.4, 100.5]) expect(rail(L), `${L} mm`).toEqual([-20, 20]);
    // (a cut on the joint itself, to a rounding: neither route crosses it. Counted there, the compact switch sets' parts got
    // tongues at an angle to each other, and couldn't be brought together)
    for (const L of [100.2, 100.4]) expect(rail(L, 0.0005), `${L} mm, cut at its end`).toEqual([]);
  });
});

describe('a stepped cut after another cut', { timeout: 600000 }, () => {
  // (a cut may go down through a rail-end tongue joint an earlier one made. It was sent round them for a while, for a fault
  // that wasn't the cut's: the yard's below. It moved cuts in ten templates on a 256 mm bed that had nothing wrong with them)
  it('goes where it would have without: a rail-end tongue joint the first one made is no reason to go round', async () => {
    const w = await kernel(), s = new Scad(w), routes = toRoutes(TEMPLATES['22.5° crossing']), t = new Track(s, { ...DEFAULTS, gaugeStuds: 4 });
    const m = crossingPiece(s, routes, { ...CROSSING_DEFAULTS, ballast: 'buddy' }), join = { t, joint: 'lego' as const, flatRails: false };
    const first = pathSplit(s, m, routes, t.c.railOffset, [], 1, 96, { join })!, joint = first.path[Math.floor(first.path.length / 2)];
    expect(pathSplit(s, m, routes, t.c.railOffset, [], 1, 96, { join, taken: [joint] })!.path).toEqual(first.path);
  });
  /** A template's printed track, built for a bed (on ballast unless told). */
  const track = async (name: string, bed: number, ballast: PieceOptions['ballast'] = 'ballast') => {
    const w = await kernel(), d = structuredClone(TEMPLATES[name]), o = { ...APP, ...d.options, ballast, printBedX: bed, printBedY: bed };
    clearBuildCache();
    const ps = buildDesign(w, { ...d, options: o }).pieces.filter((p) => !p.lego && /^track|-base/.test(p.name));
    clearBuildCache();
    return { w, o, ps };
  };
  // (the frogs' part is cut again down the middle of a tongue of the first cut's, and half of it comes loose. Put back on
  // the part across, what fills the gap round it went to the third part too: 14 mm3 of rail in both (app/build.ts rehome))
  it('the two-track R40 yard on a 150 mm bed, cut down through one: nothing of one part in another, and nothing loose', async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const { w, o, ps } = await track('Yard R40, two tracks, right', 150), all = solids(w, ps).parts;
      try {
        expect(arena(w, () => [...overlaps(w, all, o), ...mates(w, all, o)], () => []).join('; ')).toBe('');
        expect(ps.flatMap((p) => arena(w, () => prints(w, p, 150, 150), () => [])).join('; ')).toBe('');
      } finally { for (const q of all) drop(q.m); }
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
  // (one of the ten: its cut at x 8, through a joint of the first cut's at 7.8, 384, with half the joint's room and tongue on
  // either side; sent round it, the part to its left ended at 2.4)
  it('a double turnout on ballast, a 256 mm bed: its cut is where it was', async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const { ps } = await track('Double turnout R72 and R56, left', 256), p = ps.find((q) => q.name === 'track3')!.positions;
      expect(p.reduce((v, x, k) => (k % 3 ? v : Math.max(v, x)), -Infinity)).toBeCloseTo(10.3, 1);
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
  // (cut through the joints, two of its parts are too big for the bed: 182 x 104 and 163 x 80 mm at their tightest)
  it('goes round them where a part is too big for the bed otherwise: the same turnout, a 150 mm bed', async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const { w, ps } = await track('Double turnout R72 and R56, left', 150);
      expect(ps.flatMap((p) => arena(w, () => prints(w, p, 150, 150), () => []))).toEqual([expect.stringMatching(/ over the 150 x 150 print bed/)]);
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
  // (half a tongue, one body with the part it's from, was counted as four with it, for skins back to back: it went to the
  // part across, 2.3 mm3 of it in the other's rail)
  it("puts half a tongue it cut off back on its own part: a T-junction without ballast, a 150 mm bed", async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const { w, o, ps } = await track('T-junction R40 and R56', 150, 'none'), all = solids(w, ps).parts;
      try { expect(arena(w, () => overlaps(w, all, o), () => []).join('; ')).toBe(''); } finally { for (const q of all) drop(q.m); }
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
});

describe('a stepped cut with room for pegs on runs that face different ways', { timeout: 120000 }, () => {
  // (two tracks side by side on ballast, all one bed; a cut across the first to its middle, along between its rails, and
  // on across the second: a peg goes into its clip one way only, so with pegs across and along both, the two parts
  // couldn't be pushed together at all)
  const two = (dy: number) => async () => {
    const w = await kernel(), s = new Scad(w), t = new Track(s, { ...DEFAULTS, gaugeStuds: 4 });
    const routes = toRoutes({ version: 1, gaugeStuds: 4, routes: [0, 8].map((x, k) => ({ name: `T${k}`, x, y: 0, heading: 0, segs: [{ kind: 'straight' as const, studs: 32 }] })) });
    const m = crossingPiece(s, routes, { ...CROSSING_DEFAULTS, ballast: 'buddy' });
    const runs = [{ p: [-60, 80], d: [1, 0], len: 60 }, { p: [0, 80], d: [0, Math.sign(dy)], len: Math.abs(dy) }, { p: [0, 80 + dy], d: [1, 0], len: 130 }] as { p: [number, number]; d: [number, number]; len: number }[];
    const j = pathJoints(s, t, m, routes, runs, 'lego', false), far = s.polygon([[-60, 80], [0, 80], [0, 80 + dy], [130, 80 + dy], [130, 400], [-60, 400]]);
    const solidOf = (cs: typeof far) => s.intersection(m, s.extrude(cs, 100).translate([0, 0, -50])), all = w.CrossSection.square([600, 900], true);
    const A = s.union([s.difference(solidOf(far), [j.cut!]), ...j.add[0]]), B = s.union([s.difference(solidOf(all.subtract(far)), [j.cut!]), ...j.add[1]]);
    expect(j.couplers).toBeGreaterThan(0);
    expect(j.tongues).toBeGreaterThan(1);
    // (drawn apart square to the runs across, the parts share no more than the pegs passing their clips)
    const worst = Math.max(...[0.5, 1, 1.5, 2, 3, 4, 6, 8, 12].map((v) => A.translate([0, v, 0]).intersect(B).volume()));
    expect(worst).toBeLessThan(0.5 + 4.5 * j.couplers);
  };
  it('a step up between the rails', two(48));
  it('a step down', two(-48));

  // (the same with LEGO axles across the cut, with the rails' tongues and with the rails cut flat: an axle's in both
  // parts, so they slide together along it and no other way, and axles across and along both let them go no way at all)
  for (const [dy, flat] of [[160, false], [-160, false], [160, true]] as const) it(`axles, a step ${dy > 0 ? 'up' : 'down'}${flat ? ', the rails cut flat' : ''}: the parts slide together along them all`, async () => {
    const w = await kernel(), s = new Scad(w), t = new Track(s, { ...DEFAULTS, gaugeStuds: 4 });
    const routes = toRoutes({ version: 1, gaugeStuds: 4, routes: [0, 8].map((x, k) => ({ name: `T${k}`, x, y: 0, heading: 0, segs: [{ kind: 'straight' as const, studs: 32 }] })) });
    const m = crossingPiece(s, routes, { ...CROSSING_DEFAULTS, ballast: 'buddy' });
    const y = 128 - dy / 2, runs = [{ p: [-60, y], d: [1, 0], len: 60 }, { p: [0, y], d: [0, Math.sign(dy)], len: Math.abs(dy) }, { p: [0, y + dy], d: [1, 0], len: 130 }] as { p: [number, number]; d: [number, number]; len: number }[];
    const j = pathJoints(s, t, m, routes, runs, 'axle', flat), far = s.polygon([[-60, y], [0, y], [0, y + dy], [130, y + dy], [130, 400], [-60, 400]]);
    const solidOf = (cs: typeof far) => s.intersection(m, s.extrude(cs, 100).translate([0, 0, -50])), all = w.CrossSection.square([600, 900], true);
    const A = s.union([s.difference(solidOf(far), [j.cut!]), ...j.add[0]]), B = s.union([s.difference(solidOf(all.subtract(far)), [j.cut!]), ...j.add[1]]);
    expect(j.couplers).toBeGreaterThan(1);
    if (!flat) expect(j.tongues).toBeGreaterThan(1);
    // (each axle's core, as thick as its arms, where its hole is: holes has 9 points along each, 32 mm)
    const z = (m.boundingBox().min[2] + DEFAULTS.studH + 0.2 + 3.2) / 2, axles = Array.from({ length: j.couplers }, (_, k) => {
      const [a, b] = [j.holes[9 * k], j.holes[9 * k + 8]];
      return s.cylinder(31, 0.8, 0.8, 16).rotate([-90, 0, 0]).rotate([0, 0, (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI - 90]).translate([a[0] + (b[0] - a[0]) / 64, a[1] + (b[1] - a[1]) / 64, z]);
    });
    const withAxles = s.union([A, ...axles]);
    expect(withAxles.intersect(B).volume()).toBeLessThan(0.5);
    // (drawn apart any of 16 ways: the best of them has nothing in the way but a tongue's snap)
    const best = Math.min(...Array.from({ length: 16 }, (_, k) => Math.max(...[1, 3, 8].map((v) => withAxles.translate([v * Math.cos((k * Math.PI) / 8), v * Math.sin((k * Math.PI) / 8), 0]).intersect(B).volume()))));
    expect(best, 'mm3 in the way').toBeLessThan(0.5 + SNAP.tongue * j.tongues);
  });
});

describe('a cut in track with no ballast, its bed hollow underneath, has its peg and clip', { timeout: 120000 }, () => {
  // (they had none anywhere: a peg asked for solid floor under the bed's roof, and since the undersides are hollow as LEGO's there's none)
  it('between the baseplate\'s studs, solid round them; none where the cut runs through studs', async () => {
    const w = await kernel(), s = new Scad(w), t = new Track(s, { ...DEFAULTS, gaugeStuds: 4, studGrid: [0, 0, 0] });
    const routes = toRoutes({ version: 1, gaugeStuds: 4, routes: [{ name: 'A', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 24 }] }] });
    const m = crossingPiece(s, routes, { ...CROSSING_DEFAULTS });
    // (a peg: 1.9 past the cut, down to the bottom)
    const peg = (ps: Man[], y: number) => ps.some((p) => p.slice(0.5).intersect(w.CrossSection.square([3, 0.5], true).translate([0, y - 1.5])).area() > 0.3 && p.boundingBox().max[1] > y + 20);
    const got = cutPiece(s, t, m, routes, [{ p: [0, 96], d: [1, 0] }]);
    expect(got).toHaveLength(2);
    expect(peg(got, 96)).toBe(true);
    // (each still one part, and nothing in a stud's room: every stud of the baseplate under it clear)
    for (const p of got) expect(p.decompose().filter((q) => q.volume() > 0.01).length).toBe(1);
    // (its underside flat: nothing of the solid round them under the rest, breakaway supports aside)
    for (const p of got) expect(p.slice(-0.005).area()).toBeLessThan(0.01);
    const studs = w.CrossSection.union([-28, -20, -12, -4, 4, 12, 20, 28].flatMap((x) => [84, 92, 100, 108].map((y) => w.CrossSection.circle(2.4, 32).translate([x, y]))));
    for (const p of got) expect(p.slice(0.9).intersect(studs).area()).toBeLessThan(m.slice(0.9).intersect(studs).area() + 0.05);
    expect(peg(cutPiece(s, t, m, routes, [{ p: [0, 92], d: [1, 0] }]), 92)).toBe(false);
  });
  it('a crossover with the app\'s own settings: a peg on each track across its middle cut, and the parts go together', async () => {
    const w = await kernel(), saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      clearBuildCache();
      const b = buildDesign(w, structuredClone(TEMPLATES['Crossover (R40)'])), ps = solids(w, b.pieces.filter((p) => /^track\d/.test(p.name))).parts;
      clearBuildCache();
      // (two sections, each cut in two, and joined to each other by ordinary ends, the only pegs there were: what a peg and its clip share, 1 to 3 mm3 each)
      const pegs = ps.flatMap((p, i) => ps.slice(i + 1).map((q) => p.m.intersect(q.m).decompose().filter((x) => x.volume() > 1).length)).filter((n) => n > 0);
      expect(pegs.length).toBe(3);
      for (const n of pegs) expect(n).toBeGreaterThan(1);
      expect([...overlaps(w, ps, APP), ...mates(w, ps, APP)].join('; ')).toBe('');
      // (each at an ordinary track end's press, 1.4 to 1.5 mm3: the rim a cut part gets had taken the taper off the peg and
      // its socket below the hollow's roof, 2.8 to 3 mm3 each)
      const press = ps.flatMap((p, i) => ps.slice(i + 1).flatMap((q) => p.m.intersect(q.m).decompose().map((x) => x.volume()).filter((v) => v > 1)));
      expect(press.length).toBeGreaterThan(5);
      expect(Math.max(...press), 'mm3 a peg shares with its clip').toBeLessThan(1.6);
    } finally { Object.assign(OPTION_DEFAULTS, saved); }
  });
});

describe('a crossover cut to a small bed', { timeout: 300000 }, () => {
  it('fits the bed, its parts go together, and no cut crosses a slider', async () => {
    const w = await kernel();
    const b = buildDesign(w, { ...crossover, options: { printBedX: 128, printBedY: 128, ballast: 'buddy', joint: 'flataxle' } });
    expect(b.info.warnings).toEqual([]);
    const man = (p: { positions: Float32Array }) => {
      const P = p.positions, mesh = new w.Mesh({ numProp: 3, vertProperties: new Float32Array(P), triVerts: new Uint32Array(P.length / 3).map((_, i) => i) });
      mesh.merge();
      return new w.Manifold(mesh);
    };
    const parts = b.pieces.filter((p) => /^track/.test(p.name)).map(man), problems: string[] = [];
    expect(parts.length).toBeGreaterThan(2);
    for (const [k, m] of parts.entries()) {
      const bb = m.boundingBox(), dx = bb.max[0] - bb.min[0], dy = bb.max[1] - bb.min[1];
      if (dx > 128 || dy > 128) problems.push(`part ${k + 1} is ${dx.toFixed(0)} x ${dy.toFixed(0)}`);
    }
    // (axle holes and plain rails: nothing of one part inside the next)
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
      const v = parts[i].intersect(parts[j]).volume();
      if (v > 0.5) problems.push(`parts ${i + 1} and ${j + 1} overlap by ${v.toFixed(1)} mm3`);
    }
    // (the slider lies in its tunnel in one part: no cut through it)
    const tops = parts.map((m) => m.project());
    for (const p of b.pieces.filter((q) => /throw/.test(q.name))) {
      const f = man(p).project(), on = tops.filter((tp) => tp.intersect(f).area() > 1).length;
      if (on !== 1) problems.push(`${p.name} lies over ${on} parts`);
    }
    expect(problems.join('; ')).toBe('');
  });

  it('a straight cut with the rails cut flat: at least two axles across it', async () => {
    const w = await kernel(), s = new Scad(w), t = new Track(s, { ...DEFAULTS, gaugeStuds: 4 });
    const routes = toRoutes({ version: 1, gaugeStuds: 4, routes: [{ name: 'A', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 24 }] }] });
    const m = crossingPiece(s, routes, { ...CROSSING_DEFAULTS, ballast: 'buddy' });
    const parts = cutPiece(s, t, m, routes, [{ p: [0, 96], d: [1, 0] }], 'lego', true);
    expect(parts).toHaveLength(2);
    // (each axle hole takes about 490 mm3 out: a cross 4.9 x 1.9, 32.4 long)
    expect(m.volume() - parts.reduce((a, p) => a + p.volume(), 0)).toBeGreaterThan(2 * 400);
  });

  it('axles go as far apart as they will, more in wide gaps, each stretch between other cuts on its own', () => {
    expect(spreadSpots(0, 100, () => true)).toEqual([0, 50, 100]);
    expect(spreadSpots(0, 60, () => true)).toEqual([0, 60]);
    expect(spreadSpots(0, 100, () => true, [50])).toEqual([0, 46, 54, 100]);
    // (kept an axle's length clear of a crossing cut, so as not to run into the axles across it)
    expect(spreadSpots(0, 100, () => true, [50], 20)).toEqual([0, 30, 70, 100]);
    expect(spreadSpots(0, 100, (u) => u >= 30 && u <= 34)).toEqual([32]); // (too short a stretch for two a stud apart)
  });

  it('a baseplate edge on ballast: axles across it (and the rails\' tongues), at least two', async () => {
    const w = await kernel(), s = new Scad(w), t = new Track(s, { ...DEFAULTS, gaugeStuds: 4 });
    const routes = toRoutes({ version: 1, gaugeStuds: 4, routes: [{ name: 'A', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 24 }] }] });
    const m = crossingPiece(s, routes, { ...CROSSING_DEFAULTS, ballast: 'buddy' });
    const parts = cutPiece(s, t, m, routes, [{ p: [0, 96], d: [1, 0], joint: 'axle' }], 'lego', false);
    expect(parts).toHaveLength(2);
    // (through the axles' middle: each takes out its cross's bar, 4.9 wide and 32.4 long, about 159 mm2)
    const z = (m.boundingBox().min[2] + DEFAULTS.studH + 0.2 + 3.2) / 2, gone = m.slice(z).area() - parts.reduce((a, p) => a + p.slice(z).area(), 0);
    expect(gone / 159).toBeGreaterThan(1.8);
  });
});
