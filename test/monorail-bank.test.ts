// Monorail curves banked (Settings, Monorail banked curves): the tilt eases in and out inside each curve, level where
// it meets straight track; only the top tilts (about its inner edge), the sides upright, the footprint and underside
// the level part's; parts cut mid-curve meet face to face; and with the setting at 0 (the default) nothing is built differently.
import { describe, expect, it } from 'vitest';
import { kernel, type Wasm } from '../src/geom/kernel';
import { Scad, type Man } from '../src/geom/scad';
import { bankLift, bankRise, MONO, Mono, rackGaps } from '../src/geom/monorail';
import { buildDesign, clearBuildCache, type Piece } from '../src/app/build';
import { MONO_BANK_CLIMB, monoBankAt, monoBankZones, monoChains } from '../src/app/monobuild';
import { type Design, type DRoute, OPTION_DEFAULTS, toRoutes } from '../src/app/design';
import { poseToWorld, routePose, type Route } from '../src/route/route';

const mono = (r: Omit<DRoute, 'system'>): DRoute => ({ ...r, system: 'monorail' });
/** An oval: two straights of 32 studs, two half turns of R28. */
const loop = (options: Design['options'] = {}): Design => ({ version: 1, gaugeStuds: 4, options: { monoLabels: 'none', printBedX: 256, printBedY: 256, ...options }, routes: [
  mono({ name: 'Loop', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 32 }, { kind: 'curve', radius: 28, angle: 180 }, { kind: 'straight', studs: 32 }, { kind: 'curve', radius: 28, angle: 180 }] })] });
const S = 256, C = Math.PI * 224; // (a straight's length, a half turn's)
const manOf = (w: Wasm, p: Piece): Man => { const P = p.positions, mesh = new w.Mesh({ numProp: 3, vertProperties: new Float32Array(P), triVerts: new Uint32Array(P.length / 3).map((_, i) => i) }); mesh.merge(); return new w.Manifold(mesh); };
/** The top of what's solid over a point of the plan (mm; -1: nothing there). */
const topAt = (w: Wasm, m: Man, q: [number, number]) => { const x = m.intersect(w.Manifold.cube([0.05, 0.05, 60], true).translate([q[0], q[1], 20])); return x.isEmpty() ? -1 : x.boundingBox().max[2]; };
/** The beam's tilt at s along rt, measured off the parts: the running surface's height 9.5 mm either side of the ridge's middle (degrees, + the right side up). */
function tiltAt(w: Wasm, parts: Man[], rt: Route, s: number) {
  const P = routePose(rt, s);
  const at = (x: number) => { const q = poseToWorld(P, [x, 0]); return Math.max(...parts.map((m) => topAt(w, m, q))); };
  const l = at(-9.5), r = at(9.5);
  return { deg: (Math.atan2(r - l, 19) * 180) / Math.PI, low: Math.min(l, r) };
}
/**
 * A part's cross-section square to the track at s along rt (seen along it: x across, + right; y = -z), and its sides'
 * places across at each of the heights zs (mm; [left, right]: where the section is at that height).
 */
function sidesAt(w: Wasm, m: Man, rt: Route, s: number, zs: number[]) {
  const P = routePose(rt, s), sec = m.translate([-P[0], -P[1], 0]).rotate([0, 0, -P[2]]).rotate([90, 0, 0]).slice(0);
  return zs.map((z) => { const b = sec.intersect(w.CrossSection.square([200, 0.02], true).translate([0, -z])).bounds(); return [b.min[0], b.max[0]]; });
}
describe('monorail banked curves', { timeout: 600000 }, () => {
  it('the tilt along a loop: level on the straights and where they meet the curves, 10° mid-curve, eased, never steeper than the limit', () => {
    const c = monoChains(toRoutes(loop()))[0], z = monoBankZones(c, 10, 80);
    const at = (s: number) => monoBankAt(c, z, s);
    for (const s of [0, 100, S, S + C, S + C + 100, 2 * S + C, 2 * S + 2 * C]) expect(Math.abs(at(s)), `level at ${s}`).toBeLessThan(1e-9);
    expect(at(S + C / 2)).toBeCloseTo(10, 6);
    expect(at(2 * S + 1.5 * C)).toBeCloseTo(10, 6);
    // (the transition: 80 mm, half-way at its middle, the full tilt from its end on)
    expect(at(S + 40)).toBeCloseTo(5, 6);
    expect(at(S + 80)).toBeCloseTo(10, 6);
    expect(at(S + C - 40)).toBeCloseTo(5, 6);
    // (no kink, and the outer edge never climbs steeper than 1 in MONO_BANK_CLIMB)
    let steep = 0;
    for (let s = 0; s < c.L; s += 0.5) steep = Math.max(steep, Math.abs(bankRise(at(s + 0.5)) - bankRise(at(s))) / 0.5);
    expect(steep).toBeLessThan(1 / MONO_BANK_CLIMB + 1e-3);
    expect(steep).toBeGreaterThan(0.05);
    // (a right-hand curve leans the other way; too short a transition is lengthened to keep within the limit)
    const r = monoChains(toRoutes({ ...loop(), routes: [mono({ name: 'R', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 8 }, { kind: 'curve', radius: 28, angle: -90 }, { kind: 'straight', studs: 8 }] })] }))[0];
    const zr = monoBankZones(r, 10, 32);
    expect(monoBankAt(r, zr, 64 + (Math.PI * 224) / 4)).toBeCloseTo(-10, 6);
    expect(zr[0].ramp).toBeCloseTo(1.5 * MONO_BANK_CLIMB * bankRise(10), 6);
    // (a curve too short for both transitions tilts less, in proportion; an open beam's ends stay level for an end's length)
    const short = monoChains(toRoutes({ ...loop(), routes: [mono({ name: 'T', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 28, angle: 30 }] })] }))[0];
    const zs = monoBankZones(short, 10, 80), Ls = (Math.PI * 224) / 6;
    expect(zs[0].a).toBeCloseTo(MONO.endLen, 6);
    expect(zs[0].peak).toBeCloseTo((10 * (Ls - 2 * MONO.endLen)) / 2 / 80, 6);
    expect(monoBankAt(short, zs, 8)).toBe(0);
    // (a curve's own tilt, over the design's: 0 is level)
    const own = monoChains(toRoutes({ ...loop(), routes: [mono({ name: 'O', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 8 }, { kind: 'curve', radius: 28, angle: 90, bank: 0 }, { kind: 'curve', radius: 28, angle: -90, bank: 6 }, { kind: 'straight', studs: 8 }] })] }))[0];
    const zo = monoBankZones(own, 10, 80);
    expect(zo).toHaveLength(1);
    expect(monoBankAt(own, zo, 64 + 1.5 * ((Math.PI * 224) / 2))).toBeCloseTo(-6, 6);
  });

  it('a loop banked 10°: every part one solid on z = 0, its sides upright, level where curve meets straight, 10° mid-curve, cut faces alike', async () => {
    const w = await kernel(), d = loop({ monoBank: 10 }), b = buildDesign(w, d), keep = new Mono(new Scad(w)).bankKeep;
    expect(b.info.warnings).toEqual([]);
    const c = monoChains(toRoutes(d))[0], zones = monoBankZones(c, 10, 160); // (the default transition: 20 studs)
    const beams = b.pieces.filter((p) => p.monoBeam), mans = beams.map((p) => manOf(w, p));
    expect(beams.length).toBeGreaterThan(4);
    mans.forEach((m, k) => {
      expect(m.decompose().filter((q) => q.volume() > 0.01).length, beams[k].name).toBe(1);
      expect(m.boundingBox().min[2], beams[k].name).toBeCloseTo(0, 3);
    });
    // (the side walls upright: seen across the track anywhere along a part, each side as far out from top to bottom (where the level one's is), the inner up to the level top, the outer to the tilted one)
    let checked = 0;
    beams.forEach((p, k) => {
      const A = p.monoBeam!;
      for (let s = A.a + 20; s < A.b - 20; s += 23) {
        const deg = monoBankAt(c, zones, s), lift = 2 * MONO.beamHw * Math.tan((Math.abs(deg) * Math.PI) / 180);
        const zs = [0.5, 3, 6, 8, 9.5, MONO.beamTop - 0.3, MONO.beamTop + lift / 2, MONO.beamTop + lift - 0.4].filter((z, i) => i < 6 || lift > 1);
        const sides = sidesAt(w, mans[k], c.route, s, zs);
        for (const [l, r] of sides.slice(0, 6)) { expect(Math.abs(l - sides[0][0]), `${p.name} left side at ${s.toFixed(0)}`).toBeLessThan(0.01); expect(Math.abs(r - sides[0][1]), `${p.name} right side at ${s.toFixed(0)}`).toBeLessThan(0.01); }
        // (above the inner side's top, only the outer side: upright too)
        for (const [, r] of sides.slice(6)) expect(Math.abs(r - sides[0][1]), `${p.name} outer side high at ${s.toFixed(0)}`).toBeLessThan(0.01);
        expect(Math.abs(sides[0][1] - MONO.beamHw)).toBeLessThan(0.05);
        checked++;
      }
    });
    expect(checked).toBeGreaterThan(40);
    // (level: the running surface at the beam's own height both sides, on the straights and where they meet the curves)
    for (const s of [S / 2, S + C + S / 2]) { const t = tiltAt(w, mans, c.route, s); expect(Math.abs(t.deg), `straight at ${s}`).toBeLessThan(0.05); expect(t.low).toBeCloseTo(MONO.beamTop, 2); }
    for (const s of [S, S + C, 2 * S + C, 2 * S + 2 * C - 0.01]) { const t = tiltAt(w, mans, c.route, s); expect(Math.abs(t.deg), `curve meets straight at ${s}`).toBeLessThan(0.3); expect(t.low).toBeGreaterThan(MONO.beamTop - 0.05); }
    // (banked: 10° mid-curve within 0.2°, the right side (the outer) up on these left curves, the inner side at its level height; half-way up the transition half of it)
    for (const s of [S + C / 2, S + C / 4, 2 * S + 1.5 * C]) { const t = tiltAt(w, mans, c.route, s); expect(Math.abs(t.deg - 10), `mid-curve at ${s}: ${t.deg}`).toBeLessThan(0.2); }
    const tr = tiltAt(w, mans, c.route, S + 80);
    expect(Math.abs(tr.deg - 5)).toBeLessThan(0.3);
    // (the highest: the ridge's outer top corner, turned on the tilted top)
    expect(Math.max(...mans.map((m) => m.boundingBox().max[2]))).toBeCloseTo(bankLift(MONO.ridgeHw, MONO.ridgeTop, 10, keep)[1], 1);
    // (the transitions smooth: the tilt measured off the parts every 2 mm along one never jumps)
    let prev = tiltAt(w, mans, c.route, S + 4).deg, jump = 0;
    for (let s = S + 6; s < S + 180; s += 2) { const t = tiltAt(w, mans, c.route, s).deg; jump = Math.max(jump, Math.abs(t - prev)); prev = t; }
    expect(jump).toBeLessThan(0.5);
    // (each joint: the two parts' cut faces alike, 1 mm in from the joint either side, as seen along the track there)
    const section = (m: Man, s: number, h: number) => { const P = routePose(c.route, s); return m.translate([-P[0], -P[1], 0]).rotate([0, 0, -P[2]]).rotate([90, 0, 0]).slice(h); };
    let tilted = 0;
    for (let i = 0; i < beams.length; i++) for (let j = 0; j < beams.length; j++) {
      const A = beams[i].monoBeam!, B = beams[j].monoBeam!;
      if (i === j || ![0, c.L, -c.L].some((k) => Math.abs(A.b - B.a + k) < 1e-6)) continue;
      const a = section(mans[i], A.b, -1), z = section(mans[j], A.b, 1), deg = monoBankAt(c, zones, A.b);
      if (Math.abs(deg) > 5) tilted++;
      expect(a.area(), `${beams[i].name}'s end`).toBeGreaterThan(200);
      expect(a.subtract(z).area() + z.subtract(a).area(), `${beams[i].name} to ${beams[j].name} (tilt ${deg.toFixed(1)}°)`).toBeLessThan(12); // (a tab and its notch differ by about 9 mm² level too)
    }
    // (some of them mid-curve, tilted)
    expect(tilted).toBeGreaterThan(0);
    clearBuildCache();
  });

  it('a banked part of beam: the top tilted about its inner edge, the rack square to it, the sides upright, the underside and what joins parts as level', async () => {
    const w = await kernel(), m = new Mono(new Scad(w)), keep = m.bankKeep;
    const rt: Route = { id: 'C', start: [0, 0, 0], segments: [{ kind: 'arc', radius: 224, angle: 30 }] }, L = (Math.PI * 224) / 6, gaps = rackGaps(rt);
    const p = m.banked(rt, gaps, () => 10, [L / 2]);
    expect(p.decompose()).toHaveLength(1);
    expect(p.boundingBox().min[2]).toBeCloseTo(0, 6);
    const at = (s: number, x: number, z: number) => { const q = poseToWorld(routePose(rt, s), [x, 0]); return !p.intersect(w.Manifold.cube([0.2, 0.2, 0.2], true).translate([q[0], q[1], z])).isEmpty(); };
    const tilted = (s: number, x: number, z: number) => { const t = bankLift(x, z, 10, keep); return at(s, t[0], t[1]); };
    const tn = Math.tan(Math.PI / 18), hw = MONO.beamHw;
    // (the inner (left) top edge where the level one is; the outer W tan(bank) higher; both sides upright to them)
    expect(at(L / 3, -hw + 0.3, MONO.beamTop - 0.3)).toBe(true);
    expect(at(L / 3, -hw + 0.3, MONO.beamTop + 0.3)).toBe(false);
    expect(at(L / 3, hw - 0.3, MONO.beamTop + 2 * hw * tn - 0.4)).toBe(true);
    expect(at(L / 3, hw - 0.3, MONO.beamTop + 2 * hw * tn + 0.3)).toBe(false);
    for (const z of [1, 5, 9, 12, 15]) { expect(at(L / 3, hw - 0.3, z), `outer wall at ${z}`).toBe(true); expect(at(L / 3, hw + 0.3, z), `past it at ${z}`).toBe(false); }
    expect(at(L / 3, -hw - 0.3, 5)).toBe(false);
    // (the rack, square to the tilted top: a gap and a tooth where the level piece's are)
    const g = gaps.filter((q) => q.side === 1 && q.s > 20 && q.s < L - 20)[0];
    expect(tilted(g.s, 2.9, 12)).toBe(false);
    expect(tilted(g.s + MONO.rackPitch / 2, 2.9, 12)).toBe(true);
    expect(tilted(g.s, 0, MONO.ridgeTop - 0.3)).toBe(true);
    expect(tilted(g.s, 0, MONO.ridgeTop + 0.3)).toBe(false);
    // (an end's axle holes and side studs where the level one's are; its anti-studs and the support's sockets straight up from z = 0)
    expect(at(3, 4.5, 5.6)).toBe(false);
    expect(at(4, MONO.endHw + 1, MONO.pinZ + 1.9)).toBe(true);
    for (const [s, x] of [[4, 4], [4, -4], [L / 2 + 4, 4], [L / 2 - 4, -4]]) { const q = poseToWorld(routePose(rt, s), [x, 0]); expect(p.intersect(w.Manifold.cube([0.2, 0.2, 0.2], true).translate([q[0], q[1], 1])).isEmpty(), `a stud's place at ${s}, ${x}`).toBe(true); }
  });

  it('the transitions: 20 studs by default, the tilt\'s slope zero at both ends of each (no kink where it starts or reaches the full bank); a curve too short for both tilts less, as smoothly, and says so', async () => {
    const bend = (deg: number, options: Design['options'] = {}): Design => ({ ...loop(options), routes: [mono({ name: 'B', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 8 }, { kind: 'curve', radius: 28, angle: deg }, { kind: 'straight', studs: 8 }] })] });
    expect(OPTION_DEFAULTS.monoBankRampStuds).toBe(20);
    const c = monoChains(toRoutes(bend(90)))[0], z = monoBankZones(c, 10, 20 * MONO.stud), at = (s: number) => monoBankAt(c, z, s);
    expect(z).toHaveLength(1);
    expect(z[0].ramp).toBeCloseTo(160, 6);
    const a = z[0].a, b = z[0].b, h = 0.01, slope = (s: number) => (at(s + h) - at(s - h)) / (2 * h);
    expect(a).toBeCloseTo(64, 6);
    // (zero slope where each transition starts and ends: level to banked and banked to level, a hair inside each)
    for (const s of [a + h, a + 160, b - 160, b - h]) expect(Math.abs(slope(s)), `slope at ${s}`).toBeLessThan(2e-3);
    // (steepest mid-way, 1.5 x the mean (10° over 160 mm), never past it)
    expect(slope(a + 80)).toBeCloseTo((1.5 * 10) / 160, 4);
    let steep = 0;
    for (let s = 0; s < c.L; s += 0.5) steep = Math.max(steep, Math.abs(slope(s)));
    expect(steep).toBeLessThan((1.5 * 10) / 160 + 1e-4);
    // (a quarter turn's half, 176 mm: too short for two 160 mm transitions; each half of it, the peak less in proportion, still eased, and a warning)
    const cs = monoChains(toRoutes(bend(45)))[0], zs = monoBankZones(cs, 10, 160), L45 = (Math.PI * 224) / 4;
    expect(zs[0].ramp).toBeCloseTo(L45 / 2, 6);
    expect(zs[0].peak).toBeCloseTo((10 * L45) / 2 / 160, 6);
    const ats = (s: number) => monoBankAt(cs, zs, s);
    expect(ats(64 + L45 / 2)).toBeCloseTo(zs[0].peak, 6);
    for (const s of [64 + 0.01, 64 + L45 / 2, 64 + L45 - 0.01]) expect(Math.abs((ats(s + h) - ats(s - h)) / (2 * h)), `short curve's slope at ${s}`).toBeLessThan(2e-3);
    const w = await kernel(), bs = buildDesign(w, bend(45, { monoBank: 10 }));
    expect(bs.info.warnings.filter((x) => /too short for a transition in and one out/.test(x))).toHaveLength(1);
    expect(bs.info.warnings.join(' ')).toMatch(/tilts 5\.5°, not the 10° asked/);
    clearBuildCache();
  });

  it('the default (no bank) builds as before: the same parts as with the setting left out, and a tilt above 10° is warned of', async () => {
    const w = await kernel(), bend = (options: Design['options']): Design => ({ ...loop(options), routes: [mono({ name: 'B', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 8 }, { kind: 'curve', radius: 28, angle: 90 }, { kind: 'straight', studs: 8 }] })] });
    const sig = (d: Design) => { const b = buildDesign(w, d); clearBuildCache(); return b.pieces.map((p) => [p.name, p.stl.length, Array.from(p.stl.subarray(84, 2084)).reduce((h, v, i) => (h + v * (i + 1)) % 1000003, 0)]); };
    const plain = sig(bend({}));
    expect(sig(bend({ monoBank: 0 }))).toEqual(plain);
    expect(sig(bend({ monoBank: 0, monoBankRampStuds: 30 }))).toEqual(plain);
    const b = buildDesign(w, bend({ monoBank: 15 }));
    expect(b.info.warnings.filter((x) => /more than 10°/.test(x))).toHaveLength(1);
    expect(b.info.warnings.join(' ')).toMatch(/reference design/);
    expect(buildDesign(w, bend({ monoBank: 10 })).info.warnings).toEqual([]);
    clearBuildCache();
  });
});
