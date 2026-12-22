// Monorail: the beam (monorail_straight.scad, monorail_curve.scad), its
// rack, ends and supports; monorail routes in a design, cut for the bed; a
// design with train track and monorail both.
import { describe, expect, it } from 'vitest';
import { kernel } from '../src/geom/kernel';
import { Scad, type Man } from '../src/geom/scad';
import { MONO, Mono, rackGaps, supportPart } from '../src/geom/monorail';
import { leverTravel, POINTS, pointsMove } from '../src/geom/monoswitch';
import { buildDesign } from '../src/app/build';
import { monoChains, planCuts } from '../src/app/monobuild';
import { type Design, type DRoute, TEMPLATES, toRoutes } from '../src/app/design';
import { stlReadme } from '../src/app/exports';
import type { Route } from '../src/route/route';
import { stlSolid } from '../scripts/printability';

/** Is there solid at (x, y) at height z (a 0.2 mm square round it)? */
const solidAt = (w: Awaited<ReturnType<typeof kernel>>, m: Man, x: number, y: number, z: number) =>
  m.slice(z).intersect(w.CrossSection.square([0.2, 0.2], true).translate([x, y])).area() > 0.03;
/** A part's footprint on the bed (its STL). */
function footprint(stl: Uint8Array) {
  const d = new DataView(stl.buffer, stl.byteOffset), n = d.getUint32(80, true);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) {
    const x = d.getFloat32(84 + t * 50 + 12 + k * 12, true), y = d.getFloat32(84 + t * 50 + 16 + k * 12, true);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  return [x1 - x0, y1 - y0];
}
const mono = (r: Omit<DRoute, 'system'>): DRoute => ({ ...r, system: 'monorail' });

describe('monorail', { timeout: 120000 }, () => {
  it('a straight 8 studs long: as monorail_straight.scad, one body, 40 rack gaps a flank from 1.55 mm, its ends', async () => {
    const w = await kernel(), m = new Mono(new Scad(w));
    const rt: Route = { id: 'S', start: [0, 0, 0], segments: [{ kind: 'straight', length: 64 }] };
    const gaps = rackGaps(rt);
    expect(gaps.filter((g) => g.side === 1).map((g) => g.s.toFixed(2)).slice(0, 3)).toEqual(['1.55', '3.15', '4.75']);
    expect(gaps.filter((g) => g.side === 1)).toHaveLength(40);
    expect(gaps.filter((g) => g.side === -1)).toHaveLength(40);
    const p = m.piece(rt, 0, 64, gaps);
    expect(p.decompose()).toHaveLength(1);
    // (OpenSCAD's render of monorail_straight.scad, labels off: 18617.33 mm3; 34.41 more here, each end's two studs' places
    // underneath a 1 x 2 plate's channel and pin, not the .scad's two square sockets)
    expect(p.volume()).toBeCloseTo(18617.33 + 34.41, 0);
    // rack: a gap at 1.55 on each flank, a tooth between gaps
    expect(solidAt(w, p, 2.9, 1.55, 12)).toBe(false);
    expect(solidAt(w, p, -2.9, 1.55, 12)).toBe(false);
    expect(solidAt(w, p, 2.9, 2.35, 12)).toBe(true);
    // ends: anti-studs (4 in, 4 either side), axle holes (4.5 out, 5.6 up), the tab past the end, the notch, side studs
    for (const [x, y] of [[4, 4], [-4, 4], [4, 60], [-4, 60]]) expect(solidAt(w, p, x, y, 1), `anti-stud at ${x}, ${y}`).toBe(false);
    expect(solidAt(w, p, 4.5, 3, 5.6)).toBe(false);
    expect(solidAt(w, p, -4.5, 61, 5.6)).toBe(false);
    expect(solidAt(w, p, 9.7, -0.3, 5)).toBe(true);
    expect(solidAt(w, p, -9.7, 0.4, 5)).toBe(false);
    expect(solidAt(w, p, -9.7, 64.3, 5)).toBe(true);
    expect(solidAt(w, p, 14, 2, 6)).toBe(true);
    expect(solidAt(w, p, 15, 30, 5)).toBe(true); // (the full width between the narrow ends)
    expect(solidAt(w, p, 15, 8, 5)).toBe(false);
  });
  it('a curve R28 45°: one body, the rack spaced along each flank (111 and 108 gaps), its ends', async () => {
    const w = await kernel(), m = new Mono(new Scad(w));
    const L = (224 * Math.PI) / 4, rt: Route = { id: 'C', start: [0, 0, 0], segments: [{ kind: 'arc', radius: 224, angle: 45 }] };
    const gaps = rackGaps(rt);
    expect(gaps.filter((g) => g.side === 1)).toHaveLength(111); // (outside: R 227.2)
    expect(gaps.filter((g) => g.side === -1)).toHaveLength(108);
    const p = m.piece(rt, 0, L, gaps);
    expect(p.decompose()).toHaveLength(1);
    expect(solidAt(w, p, 2.9, 1.55 * 224 / 227.2, 12)).toBe(false);
    expect(solidAt(w, p, 4, 4, 1)).toBe(false);
    expect(solidAt(w, p, 9.7, -0.3, 5)).toBe(true);
  });
  it('the support: as monorail_support.scad, one body', async () => {
    const sp = supportPart(new Scad(await kernel()));
    expect(sp.decompose()).toHaveLength(1);
    expect(sp.volume()).toBeCloseTo(5053.15, 0);
  });
  it('a long monorail loop on a 200 bed: cut square across into parts that fit, the rack in step across every cut', async () => {
    const d: Design = { version: 1, gaugeStuds: 4, options: { printBedX: 200, printBedY: 200, monoLabels: 'none' }, routes: [
      mono({ name: 'L', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 48 }, { kind: 'curve', radius: 28, angle: 180 }, { kind: 'straight', studs: 48 }, { kind: 'curve', radius: 28, angle: 180 }] }),
    ] };
    const chains = monoChains(toRoutes(d));
    expect(chains).toHaveLength(1);
    const c = chains[0];
    expect(c.closed).toBe(true);
    // in step all round: each flank's gaps the same distance apart along that flank (a hair off 1.6 so a whole number go round), across every cut too
    const flankS = (s: number, side: number) => {
      let f = 0, at = 0;
      for (const sg of c.route.segments) {
        const l = sg.kind === 'straight' ? sg.length : (Math.abs(sg.angle) * Math.PI * sg.radius) / 180, k = sg.kind === 'straight' ? 1 : 1 + (side * MONO.ridgeHw * Math.sign(sg.angle)) / sg.radius;
        if (s <= at + l) return f + (s - at) * k;
        f += l * k; at += l;
      }
      return f;
    };
    const cuts = planCuts(c.route, 0, c.L, 200, 200, 8, () => false);
    expect(cuts.length).toBeGreaterThan(3);
    for (const cut of cuts) expect(cut % 8).toBe(0);
    for (const side of [1, -1]) {
      const fs = c.gaps.filter((g) => g.side === side).map((g) => flankS(g.s, side));
      const steps = fs.slice(1).map((f, k) => f - fs[k]);
      expect(Math.max(...steps) - Math.min(...steps)).toBeLessThan(1e-6);
      expect(Math.abs(steps[0] - 1.6)).toBeLessThan(0.01);
      // (and a gap's flank either side of each cut a pitch apart)
      for (const cut of cuts) {
        const before = fs.filter((f) => f <= flankS(cut, side)).pop()!, after = fs.find((f) => f > flankS(cut, side))!;
        expect(after - before).toBeCloseTo(steps[0], 6);
      }
    }
    const b = buildDesign(await kernel(), d);
    expect(b.info.warnings).toEqual([]);
    const parts = b.pieces.filter((p) => p.name.startsWith('monorail'));
    expect(parts.length).toBeGreaterThan(4);
    for (const p of parts) { const [x, y] = footprint(p.stl); expect((x <= 200 && y <= 200) || (x <= 200 && y <= 200), `${p.name}: ${x.toFixed(0)} x ${y.toFixed(0)}`).toBe(true); }
  });
  it('two monorail beams crossing at 90°: a level crossing part of its own, flat in the middle, the beams cut either side of it', async () => {
    const d: Design = { version: 1, gaugeStuds: 4, options: { printBedX: 256, printBedY: 256 }, routes: [
      { name: 'A', x: 0, y: -24, heading: 0, system: 'monorail', segs: [{ kind: 'straight', studs: 48 }] },
      { name: 'B', x: 24, y: 0, heading: 90, system: 'monorail', segs: [{ kind: 'straight', studs: 48 }] },
    ] };
    const b = buildDesign(await kernel(), d);
    expect(b.pieces.map((p) => p.name).sort()).toEqual(['monorail-A-1', 'monorail-A-2', 'monorail-B-1', 'monorail-B-2', 'monorail-crossing']);
    expect(b.info.warnings.some((wn) => /beams run over/.test(wn))).toBe(false);
    // (the crossing: nothing above the beam's top in its middle, the racks on its arms)
    const x = b.pieces.find((p) => p.name === 'monorail-crossing')!.positions;
    let midTop = 0, armTop = 0;
    for (let i = 0; i < x.length; i += 3) {
      const ax = Math.abs(x[i]), ay = Math.abs(x[i + 1]);
      if (ax < 14 && ay < 14) midTop = Math.max(midTop, x[i + 2]);
      if (ax < 3 && ay > 22) armTop = Math.max(armTop, x[i + 2]);
    }
    expect(midTop).toBeCloseTo(MONO.beamTop, 1);
    expect(armTop).toBeCloseTo(MONO.ridgeTop, 1);
  });
  it('a monorail route raised (its own height): it passes over another beam and over train track, on supports that tall', async () => {
    const d: Design = { version: 1, gaugeStuds: 4, options: { printBedX: 256, printBedY: 256, monoSupportStuds: 16 }, routes: [
      { name: 'A', x: 0, y: -24, heading: 0, system: 'monorail', monoHeight: 0, segs: [{ kind: 'straight', studs: 48 }] },
      { name: 'B', x: 24, y: 0, heading: 90, system: 'monorail', monoHeight: 20, segs: [{ kind: 'straight', studs: 48 }] },
      { name: 'T', x: 12, y: -24, heading: 0, segs: [{ kind: 'straight', studs: 48 }] },
    ] };
    const b = buildDesign(await kernel(), d);
    expect(b.pieces.some((p) => /crossing/.test(p.name))).toBe(false);
    expect(b.info.warnings.filter((wn) => /monorail beam runs into train|beams run over|cross at/.test(wn).valueOf())).toEqual([]);
    // (B's parts up at 20 plates; its supports that tall)
    const top = (name: RegExp) => Math.max(...b.pieces.filter((p) => name.test(p.name)).map((p) => { let z = -1e9; for (let i = 2; i < p.positions.length; i += 3) z = Math.max(z, p.positions[i]); return z; }));
    expect(top(/^monorail-B/)).toBeCloseTo(20 * 3.2 + MONO.ridgeTop, 1);
  });
  it('a monorail ramp: the beam eases up from one level to the next (LEGO\'s ramp curve), its parts print lying (lower than built), a warning when steeper than LEGO\'s', async () => {
    const lay = (rampStuds: number): Design => ({ version: 1, gaugeStuds: 4, options: { printBedX: 256, printBedY: 256, monoSupportStuds: 16 }, routes: [
      { name: 'G', x: 0, y: 0, heading: 0, system: 'monorail', monoHeight: 0, segs: [{ kind: 'straight', studs: 16 }] },
      { name: 'Rp', x: 0, y: 16, heading: 0, system: 'monorail', monoHeight: 0, monoHeightEnd: 10, segs: [{ kind: 'straight', studs: rampStuds }] },
      { name: 'U', x: 0, y: 16 + rampStuds, heading: 0, system: 'monorail', monoHeight: 10, segs: [{ kind: 'straight', studs: 16 }] },
    ] });
    const w = await kernel(), b = buildDesign(w, lay(48));
    expect(b.info.warnings).toEqual([]);
    const zs = (p: { positions: Float32Array }) => { let lo = 1e9, hi = -1e9; for (let i = 2; i < p.positions.length; i += 3) { lo = Math.min(lo, p.positions[i]); hi = Math.max(hi, p.positions[i]); } return [lo, hi]; };
    const beams = b.pieces.filter((p) => /^monorail-G/.test(p.name));
    // (from the baseplate up to 10 plates: the top of the last part's ridge 32 mm up)
    expect(Math.min(...beams.map((p) => zs(p)[0]))).toBeCloseTo(0, 1);
    expect(Math.max(...beams.map((p) => zs(p)[1]))).toBeCloseTo(32 + MONO.ridgeTop, 1);
    // (a ramp part printed tilted: its STL lower than it stands)
    for (const p of beams) {
      const d = new DataView(p.stl.buffer, p.stl.byteOffset), n = d.getUint32(80, true); let top = 0;
      for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) top = Math.max(top, d.getFloat32(84 + t * 50 + 12 + (k * 3 + 2) * 4, true));
      expect(top).toBeLessThan(zs(p)[1] - zs(p)[0] + 0.5);
    }
    // (steeper than LEGO's own ramps, 21°: 10 plates up over 12 studs)
    expect(buildDesign(w, lay(12)).info.warnings.some((wn) => /steeper than LEGO/.test(wn))).toBe(true);
  });
  it('a ramp part\'s breakaway ribs are its supports: said in the zip\'s README, shown apart in the view, all its file\'s loose bodies, and 0.2 mm clear of the part at least, steep as it is', async () => {
    const w = await kernel(), b = buildDesign(w, structuredClone(TEMPLATES['Monorail ramp, 5 bricks up']));
    const readme = stlReadme(b.pieces, 'x').split('\n'), ramps = b.pieces.filter((p) => /^monorail-Ramp/.test(p.name));
    expect(ramps.length).toBe(2);
    for (const p of ramps) {
      expect(p.supports?.length, p.name).toBeGreaterThan(0);
      expect(readme.find((l) => l.includes(`-${p.name}.stl`))).toContain('[has break-out supports]');
      const [part, ...ribs] = stlSolid(w, p.stl)!.decompose().sort((x, y) => y.volume() - x.volume());
      expect(ribs.length).toBeGreaterThan(10);
      expect(Math.min(...ribs.map((r) => part.minGap(r, 1))), `${p.name}: the closest rib`).toBeGreaterThan(0.2);
      // (each stands on the bed)
      for (const r of ribs) expect(r.boundingBox().min[2]).toBeCloseTo(0, 2);
    }
  });
  it('supports under a ramp: each a plain column (whole plates, its top level, its studs straight up), the beam\'s pad level on it; LEGO\'s ramp uncut: its pads 5 and 27 plates up, as 2677 and 2678', { timeout: 600000 }, async () => {
    const w = await kernel();
    const ramp = (bed: number, every: number, studs = 64, plates = 30): Design => ({ version: 1, gaugeStuds: 4, options: { printBedX: bed, printBedY: bed, monoSupportStuds: every }, routes: [
      { name: 'Low', x: 0, y: 0, heading: 0, system: 'monorail', monoHeight: 0, segs: [{ kind: 'straight', studs: 16 }] },
      { name: 'Ramp', x: 0, y: 16, heading: 0, system: 'monorail', monoHeight: 0, monoHeightEnd: plates, segs: [{ kind: 'straight', studs }] },
      { name: 'High', x: 0, y: 16 + studs, heading: 0, system: 'monorail', monoHeight: plates, segs: [{ kind: 'straight', studs: 16 }] },
    ] });
    /** the supports of a design, each checked: [along the track (studs), plates tall] */
    const supports = (d: Design, straight = true) => {
      const b = buildDesign(w, d), beams = b.pieces.filter((p) => /^monorail-Low/.test(p.name)), out: [number, number][] = [];
      expect(b.info.warnings).toEqual([]);
      for (const sp of b.pieces.filter((p) => /^monorail-support/.test(p.name))) {
        const P = sp.positions; let top = -Infinity, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        for (let i = 0; i < P.length; i += 3) { top = Math.max(top, P[i + 2]); x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); y0 = Math.min(y0, P[i + 1]); y1 = Math.max(y1, P[i + 1]); }
        const H = top - 1.79, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
        // (whole plates tall)
        expect(Math.abs(H / 3.2 - Math.round(H / 3.2)), `${sp.name}: ${(H / 3.2).toFixed(3)} plates`).toBeLessThan(1e-3);
        // (its top plate and studs: every face level or upright; its top face at H all over, the studs' tops all at one height)
        let tops = 0;
        for (let i = 0; i < P.length; i += 9) {
          const z = [P[i + 2], P[i + 5], P[i + 8]];
          if (Math.min(...z) < H - 3.2 - 1e-3) continue;
          const u = [P[i + 3] - P[i], P[i + 4] - P[i + 1], P[i + 5] - P[i + 2]], v = [P[i + 6] - P[i], P[i + 7] - P[i + 1], P[i + 8] - P[i + 2]];
          const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], len = Math.hypot(...n);
          if (len < 1e-9) continue;
          const nz = Math.abs(n[2] / len);
          expect(nz < 5e-3 || nz > 1 - 1e-5, `${sp.name}: a face of its top leans (${nz.toFixed(4)})`).toBe(true);
          for (const q of z) {
            if (q > H + 1) { expect(q).toBeCloseTo(top, 3); tops++; }
            else if (q > H - 1) expect(Math.abs(q - H)).toBeLessThan(0.03);
          }
        }
        expect(tops).toBeGreaterThan(4 * 32);
        // (the beam over it: level at H round the support's top (its pad's rim, or a level beam's underside), nothing of it
        // lower over the top; and its studs' places cut straight up from there, their walls upright)
        let rim = 0, low = 0, lean = 0;
        if (straight) for (const bp of beams) for (let i = 0, Q = bp.positions; i < Q.length; i += 9) {
          const t = [0, 3, 6].map((k) => [Q[i + k] - cx, Q[i + k + 1] - cy, Q[i + k + 2]]);
          if (t.some((q) => Math.abs(q[0]) > 8.15 || Math.abs(q[1]) > 8.15)) continue;
          for (const q of t) { if (Math.abs(q[2] - H) < 1e-3) rim++; if (q[2] < H - 1e-3 && Math.abs(q[0]) < 7.9 && Math.abs(q[1]) < 7.9) low++; }
          if (t.every((q) => q[2] < H + 1.8 + 1e-3 && Math.abs(q[0]) < 6.6 && Math.abs(q[1]) < 6.6)) {
            const u = t[1].map((c, k) => c - t[0][k]), v = t[2].map((c, k) => c - t[0][k]);
            const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], len = Math.hypot(...n), nz = Math.abs(n[2] / (len || 1));
            if (len > 1e-9 && nz > 1e-3 && nz < 1 - 1e-6) lean++;
          }
        }
        if (straight) expect(rim, `${sp.name}: the beam level on its top`).toBeGreaterThan(8);
        expect(low, `${sp.name}: the beam below its top`).toBe(0);
        expect(lean, `${sp.name}: its studs' places lean`).toBe(0);
        // (and it's clear of the beam as it stands: its top in the pad, its studs in their places)
        const solid = (Q: Float32Array) => { const mesh = new w.Mesh({ numProp: 3, vertProperties: Q, triVerts: new Uint32Array(Q.length / 3).map((_, i) => i) }); mesh.merge(); return new w.Manifold(mesh); };
        const col = solid(sp.positions);
        expect(col.status()).toBe('NoError');
        for (const bp of beams) expect(col.intersect(solid(bp.positions)).volume(), `${sp.name} in ${bp.name}`).toBeLessThan(0.2);
        out.push([Math.round(cy / 8), Math.round(H / 3.2)]);
      }
      return out;
    };
    // (LEGO's ramp in one piece, a support under the middle of each half (16 and 48 studs up it), where 2677 and 2678 have
    // their pads: 5 plates up, and a brick below the top (27); the one between, where it's steepest, half in the beam, half under it)
    expect(supports(ramp(900, 16))).toEqual([[32, 5], [48, 15], [64, 27], [80, 30], [96, 30]]);
    // (cut for the bed at its supports: each under a joint, the two ends' pads under the beam (their axle holes just above))
    expect(supports(ramp(256, 32))).toEqual([[32, 3], [64, 25], [96, 30]]);
    // (Ramp joint over a support: no axle holes in the two ends there, the half pads up in the beam: LEGO's 5 and 27; or
    // never cut over a support, every pad mid-part: the same)
    const opt = (d: Design, v: 'noaxles' | 'apart') => ({ ...d, options: { ...d.options, monoRampJoint: v } });
    expect(supports(opt(ramp(256, 32), 'noaxles'))).toEqual([[32, 5], [64, 27], [96, 30]]);
    expect(supports(opt(ramp(256, 32), 'apart'))).toEqual([[32, 5], [64, 27], [96, 30]]);
    // (a short steep one, a support every 8 studs)
    expect(supports(ramp(256, 8, 24, 10)).length).toBeGreaterThanOrEqual(4);
    // (a ramp round a curve, raised at both ends: the supports turned with it, clear of the beam)
    const round: Design = { version: 1, gaugeStuds: 4, options: { printBedX: 256, printBedY: 256, monoSupportStuds: 12 }, routes: [
      { name: 'Low', x: 0, y: 0, heading: 0, system: 'monorail', monoHeight: 6, monoHeightEnd: 20, segs: [{ kind: 'curve', radius: 40, angle: 90 }] }] };
    expect(supports(round, false).length).toBeGreaterThanOrEqual(5);
  });
  it('a design with train track and monorail: the train built as on its own; a warning where the beam runs into it, none on supports', async () => {
    const train: DRoute = { name: 'T', x: 0, y: -12, heading: 0, segs: [{ kind: 'straight', studs: 24 }] };
    const beam = mono({ name: 'M', x: 12, y: 0, heading: 90, segs: [{ kind: 'straight', studs: 24 }] });
    const opts = { printBedX: 500, printBedY: 500 };
    const w = await kernel();
    const alone = buildDesign(w, { version: 1, gaugeStuds: 4, options: opts, routes: [train] });
    const both = buildDesign(w, { version: 1, gaugeStuds: 4, options: opts, routes: [train, beam] });
    const tr = both.pieces.filter((p) => !p.name.startsWith('monorail'));
    expect(tr.map((p) => p.name)).toEqual(alone.pieces.map((p) => p.name));
    tr.forEach((p, k) => expect(p.stl).toEqual(alone.pieces[k].stl));
    expect(both.pieces.filter((p) => p.name.startsWith('monorail'))).toHaveLength(1);
    expect(both.info.warnings.some((t) => /runs into train track/.test(t))).toBe(true);
    const up = buildDesign(w, { version: 1, gaugeStuds: 4, options: { ...opts, monoSupportStuds: 12 }, routes: [train, beam] });
    expect(up.info.warnings.filter((t) => /runs into train track/.test(t))).toEqual([]);
    expect(up.pieces.filter((p) => /support/.test(p.name)).length).toBeGreaterThanOrEqual(2);
  });
  // (how they move, hold and go together, both hands: assembled.shared.ts monoPoints, over the Monorail templates)
  const points = (angle: number, main = 44): Design => ({ version: 1, gaugeStuds: 4, options: { monoLabels: 'none' }, routes: [
    mono({ name: 'Main', x: 0, y: -4, heading: 0, segs: [{ kind: 'straight', studs: main }] }),
    mono({ name: 'Branch', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 2.8873016 }, { kind: 'curve', radius: 22, angle }, { kind: 'straight', studs: 2.2010101 }, { kind: 'straight', studs: 8 }] }),
  ] });
  for (const [hand, angle] of [['right', -45], ['left', 45]] as const)
    it(`monorail points where a branch leaves the main route, to the ${hand}: LEGO's points (base, deck, slide, wheel, the links, lever, the two teeth), the rest plain beam`, async () => {
      const w = await kernel(), b = buildDesign(w, points(angle));
      expect(b.info.warnings).toEqual([]);
      const names = b.pieces.map((p) => p.name);
      expect(names.filter((n) => n.startsWith('monorail-points'))).toEqual(['base', 'deck', 'slide', 'wheel', 'link', 'lever', 'linkb', 'tootha', 'toothb'].map((n) => `monorail-points-${n}`));
      expect(b.info.switches).toBe(1);
      const man = (n: string) => { const P = b.pieces.find((q) => q.name === n)!.positions, mesh = new w.Mesh({ numProp: 3, vertProperties: new Float32Array(P), triVerts: new Uint32Array(P.length / 3).map((_, i) => i) }); mesh.merge(); return new w.Manifold(mesh); };
      // (each one solid; LEGO's size: 32 studs long from the toe, the branch's end 8 studs across at 20 on; the slide's breakaway supports in its file only)
      for (const n of names.filter((q) => q.startsWith('monorail-points'))) expect(man(n).decompose().filter((q) => q.volume() > 0.01).length, n).toBe(1);
      const bb = man('monorail-points-base').boundingBox();
      expect(bb.max[1] - bb.min[1]).toBeCloseTo(POINTS.mainLen + 2 * MONO.tabOut, 1);
      expect(hand === 'right' ? bb.max[0] : -bb.min[0]).toBeGreaterThan(POINTS.exit[0]);
      const sl = b.pieces.find((q) => q.name === 'monorail-points-slide')!;
      expect(sl.supports!.length).toBeGreaterThan(0);
      expect(sl.stl.length).toBeGreaterThan(84 + (sl.positions.length / 9) * 50);
      expect(b.pieces.filter((q) => q.monoPoints).map((q) => q.monoPoints!.part)).toEqual([undefined, undefined, 'slide', 'wheel', 'link', 'lever', 'linkb', 'tootha', 'toothb']);
      // (the plain beam: the main before the toe and after the points, the branch after its end)
      expect(names.filter((n) => !n.startsWith('monorail-points')).length).toBe(3);
      expect(MONO.rackPitch).toBe(1.6);
    });
  it('the points\' sizes are LEGO\'s: the slide crosses 27.8 mm as the wheel turns 87.6 degrees, the lever goes 25 mm', () => {
    expect(pointsMove('slide', 1).move[0]).toBeCloseTo(-POINTS.travel, 6);
    expect(pointsMove('wheel', 1).deg).toBeCloseTo(-87.6, 6);
    expect(leverTravel()).toBeCloseTo(24.92, 1);
    expect(pointsMove('lever', 0.5).move[1]).toBeGreaterThan(0.4 * leverTravel());
  });
});
