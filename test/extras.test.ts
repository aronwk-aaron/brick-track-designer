// The OpenSCAD library's extras in the app: buffer stops (buffer.scad), axle
// holes and the peg and clip on ballast (straight.scad), the track and
// ballast printed apart (generate_track / generate_ballast), labels (name,
// label_*), and the switches' throw_ballast and blade_disc_d.
import { describe, expect, it } from 'vitest';
import { kernel } from '../src/geom/kernel';
import { buildDesign, clearBuildCache, sizeOf, switchSize } from '../src/app/build';
import { BUFFER_DEFAULTS, bufferStop, LEGO_BUFFER } from '../src/geom/extras';
import { Scad } from '../src/geom/scad';
import { DEFAULTS, Track } from '../src/geom/track';
import { type Design, type DRoute, OPTION_DEFAULTS, type PieceOptions, TEMPLATES, toRoutes } from '../src/app/design';
import { drop, overlaps, parts, solid } from './assembled.shared';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;

const BED = { printBedX: 600, printBedY: 600 };
const straight = (studs: number, more: Partial<DRoute> = {}, options: Partial<PieceOptions> = {}): Design =>
  ({ version: 1, gaugeStuds: 4, options: { ...BED, ...options }, routes: [{ name: 'A', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs }], ...more }] });
/** A part's height (its STL's top, lying on the bed). */
const top = (stl: Uint8Array) => {
  const d = new DataView(stl.buffer, stl.byteOffset), n = d.getUint32(80, true);
  let z1 = -Infinity;
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) z1 = Math.max(z1, d.getFloat32(84 + t * 50 + 20 + k * 12, true));
  return z1;
};
const vol = (b: ReturnType<typeof buildDesign>) => b.info.volume;

describe('the OpenSCAD extras', { timeout: 120000 }, () => {
  it('a route end in a buffer stop: no connector, posts 8 plates over the ballast top with studs, either end', async () => {
    const w = await kernel();
    const B = { bufferStyle: 'blocks' as const };
    const plain = buildDesign(w, straight(8)), end = buildDesign(w, straight(8, { endEnd: 'buffer' }, B)), start = buildDesign(w, straight(8, { startEnd: 'buffer' }, B));
    for (const b of [end, start]) {
      expect(b.info.warnings).toEqual([]);
      expect(b.pieces.map((p) => p.name)).toEqual(['track']);
      // (post_z1 = 3.2 + 8 x 3.2, and a stud on it)
      expect(top(b.pieces[0].stl)).toBeCloseTo(3.2 + 8 * 3.2 + 1.8, 1);
      expect(vol(b)).toBeGreaterThan(vol(plain) + 4000);
    }
    // (the same buffer turned round)
    expect(vol(start)).toBeCloseTo(vol(end), -1);
    // (lower posts, no pin holes)
    const low = buildDesign(w, straight(8, { endEnd: 'buffer' }, { ...B, bufferPostPlates: 5, bufferBeamTop: 8, bufferPinHoles: false }));
    expect(top(low.pieces[0].stl)).toBeCloseTo(3.2 + 5 * 3.2 + 1.8, 1);
  });
  it('the rail-built buffer stop (the default): its buffers at the height of a LEGO train, one body; the underside hollow under it too', async () => {
    const w = await kernel();
    const plain = buildDesign(w, straight(8)), b = buildDesign(w, straight(8, { endEnd: 'buffer' }));
    expect(b.info.warnings).toEqual([]);
    expect(b.pieces.map((p) => p.name)).toEqual(['track']);
    expect(top(b.pieces[0].stl)).toBeCloseTo(3.2 + 6.4 + 15.6 + 4, 1);
    expect(vol(b)).toBeGreaterThan(vol(plain) + 1000);
    // (track only: no square sockets of its own under the slab: less plastic taken out there than the old way, so more left)
    const blocksTrack = buildDesign(w, straight(8, { endEnd: 'buffer' }, { ballast: 'none', bufferStyle: 'blocks' }));
    expect(blocksTrack.info.warnings).toEqual([]);
  });
  it('the rail-built buffer stop prints with nothing under it: every layer of its buffers within 45 degrees of the one below', async () => {
    const w = await kernel();
    for (const beamBottom of [2, 10]) for (const gauge of [4, 3]) {
      const t = new Track(new Scad(w), { ...DEFAULTS, gaugeStuds: gauge });
      const m = bufferStop(t, { ...BUFFER_DEFAULTS, beamBottom, beamTop: 20 }, false);
      expect(m.decompose()).toHaveLength(1);
      // (the buffers: all there is more than 1 mm out in front of the frames)
      const b = m.intersect(w.Manifold.cube([400, 100, 100]).translate([-200, -16 - 1.05 - 100, 0])), bb = b.boundingBox();
      if (gauge === 4) expect(bb.max[0] - 4).toBeCloseTo(LEGO_BUFFER.x, 1);
      const h = 0.2;
      for (let z = bb.min[2] + h; z < bb.max[2]; z += h) {
        // (what stands on the frame itself, a layer further back, counts too)
        const over = b.slice(z).subtract(m.slice(z - h).offset(h * 1.05, 'Round', 2, 32));
        expect(over.area(), `z ${z.toFixed(1)}, beam bottom ${beamBottom}, gauge ${gauge}`).toBeLessThan(0.05);
      }
    }
  });
  it('axle holes through the ends (with the buddy), and the peg and clip kept on ballast', async () => {
    const w = await kernel();
    const base = buildDesign(w, straight(16, {}, { ballast: 'buddy' }));
    const holes = buildDesign(w, straight(16, {}, { ballast: 'buddy', axleHoles: true }));
    const peg = buildDesign(w, straight(16, {}, { ballast: 'buddy', pegOnBallast: true }));
    // (two cross holes, 5 x 2 + 2 x 5 - 2 x 2 = 16 mm2 across, at each end: some of their 10 mm in the piece)
    expect(vol(base) - vol(holes)).toBeGreaterThan(4 * 16 * 3);
    expect(vol(base) - vol(holes)).toBeLessThan(4 * 16 * 10);
    // (the peg, the clip and their breakaway supports, at both ends)
    expect(vol(peg)).toBeGreaterThan(vol(base) + 20);
    // (those supports break away: apart from the part, shown as supports)
    expect(peg.pieces.every((p) => (p.supports?.length ?? 0) > 0)).toBe(true);
    // (no holes without the buddy, as straight.scad's)
    expect(vol(buildDesign(w, straight(16, {}, { ballast: 'ballast', axleHoles: true })))).toBeCloseTo(vol(buildDesign(w, straight(16, {}, { ballast: 'ballast' }))), 3);
  });
  it('the track and ballast printed apart: the track as without ballast, the ballast with a seat for it', async () => {
    const w = await kernel();
    const apart = buildDesign(w, straight(16, {}, { ballast: 'ballast', trackBallast: 'apart' }));
    const trackOnly = buildDesign(w, straight(16));
    const fused = buildDesign(w, straight(16, {}, { ballast: 'ballast' }));
    expect(apart.pieces.map((p) => p.name)).toEqual(['track-track', 'track-ballast']);
    expect(apart.pieces[0].stl.length).toBe(trackOnly.pieces[0].stl.length);
    // (the ballast alone: under 0 and the step's studs, a little less than the fused piece less the track)
    const ballast = apart.info.volume - trackOnly.info.volume;
    expect(ballast).toBeGreaterThan(0.3 * (fused.info.volume - trackOnly.info.volume));
    expect(ballast).toBeLessThan(fused.info.volume - trackOnly.info.volume + 1);
    expect(top(apart.pieces[1].stl)).toBeLessThan(top(fused.pieces[0].stl));
    // (with sleepers: the ballast's top layer stays between them, each sleeper in a pocket)
    const slept = buildDesign(w, straight(16, {}, { ballast: 'ballast', trackBallast: 'apart', sleepers: 'sleepers' }));
    const sleptTrack = buildDesign(w, straight(16, {}, { sleepers: 'sleepers' }));
    expect(slept.info.volume - sleptTrack.info.volume).toBeGreaterThan(ballast + 1000);
  });
  it('the track and ballast printed apart, on sleepers: the track drops into its seat (a curve\'s sleepers, a bend cut in pieces): nothing of the one in the other', async () => {
    const w = await kernel(), route = (segs: DRoute['segs']): Design => ({ version: 1, gaugeStuds: 4, options: { sleepers: 'sleepers', legoTrack: 'print', splitTrack: 'lengths', ballast: 'ballast', trackBallast: 'apart' }, routes: [{ name: 'A', x: 0, y: 0, heading: 0, segs }] });
    // (a curve's seat had three pockets for sleepers where its track has two: 1421 mm3 of track in the ballast)
    for (const segs of [[{ kind: 'curve', radius: 40, angle: 22.5 }], [{ kind: 'straight', studs: 11 }, { kind: 'curve', radius: 56, angle: 30 }, { kind: 'straight', studs: 7 }]] as DRoute['segs'][]) {
      const b = buildDesign(w, route(segs)), of = (re: RegExp) => b.pieces.filter((p) => re.test(p.name)).map((p) => ({ name: p.name, m: solid(w, p.positions)! }));
      const track = of(/-track$/), ballast = of(/-ballast$/);
      expect(track.length).toBeGreaterThan(0);
      expect(ballast.length).toBeGreaterThan(0);
      // (as it sits, and lifted out)
      for (const t of track) for (const q of ballast) for (const dz of [0, 1, 3]) expect(t.m.translate([0, 0, dz]).intersect(q.m).volume(), `${t.name} in ${q.name}, ${dz} mm up`).toBeLessThan(0.5);
    }
  });
  it('labels under a flat underside: none by default, engraved with text', async () => {
    const w = await kernel();
    const flat = buildDesign(w, straight(16, {}, { ballast: 'buddy', bottomStyle: 'float' }));
    const labelled = buildDesign(w, straight(16, {}, { ballast: 'buddy', bottomStyle: 'float', labelText: 'ARON-TRACKS', labelGauge: true }));
    expect(vol(labelled)).toBeLessThan(vol(flat) - 20);
    // (anti-stud undersides get none)
    const anti = buildDesign(w, straight(16, {}, { ballast: 'buddy' })), antiL = buildDesign(w, straight(16, {}, { ballast: 'buddy', labelText: 'ARON-TRACKS' }));
    expect(vol(antiL)).toBeCloseTo(vol(anti), 3);
    // (a curve: along it)
    const curve = (o: Partial<PieceOptions>) => buildDesign(w, { version: 1, gaugeStuds: 4, options: { ...BED, ballast: 'buddy', bottomStyle: 'float', ...o }, routes: [{ name: 'C', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: 22.5 }] }] });
    expect(vol(curve({ labelText: 'ARON-TRACKS' }))).toBeLessThan(vol(curve({})) - 20);
  });
  it('the track and ballast printed apart, cut for the bed: the ballast\'s cuts have no rail tongues and no pegs in its seat', async () => {
    const w = await kernel();
    // (a long straight's two ballast parts, and the LEGO switch's, had the rails' tongues and a peg and clip at their cut, loose in the seat: 178 mm3 each)
    for (const d of [straight(32, {}, { ballast: 'ballast', trackBallast: 'apart', legoTrack: 'print', splitTrack: 'bed', printBedX: 180, printBedY: 180 }),
      { ...TEMPLATES['Left switch (LEGO)'], options: { ballast: 'ballast', trackBallast: 'apart', legoTrack: 'print', printBedX: 256, printBedY: 256 } } as Design]) {
      const b = buildDesign(w, d), of = (re: RegExp) => b.pieces.filter((p) => re.test(p.name)).map((p) => ({ name: p.name, m: solid(w, p.positions)! })), ballast = of(/-ballast$/);
      expect(ballast.length).toBeGreaterThan(1);
      for (const q of ballast) {
        expect(q.m.decompose().filter((x) => x.volume() > 1).length, `${q.name}'s bodies`).toBe(1);
        // (the straight's; a switch's long ties and the step's studs are another matter)
        if (d.routes.length === 1) for (const t of of(/-track$/)) expect(t.m.intersect(q.m).volume(), `${t.name} in ${q.name}`).toBeLessThan(0.5);
      }
    }
  });
  it('ballast printed apart under switches the track has built on their own: its seat is the track\'s own parts\' outline, no more', async () => {
    // (the tandem three-way's ballast is one piece under both switches, its seat planned as one piece of track would lie:
    // 6150 mm3 of the switches' bases stood in it, and it had pockets 3.2 mm deep, 7800 mm2 of them, with nothing over them)
    const w = await kernel(), saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const o = { ...APP, ballast: 'ballast' as const, trackBallast: 'apart' as const };
      clearBuildCache();
      const ps = parts(w, buildDesign(w, { ...structuredClone(TEMPLATES['Three-way switch (tandem, two throws)']), options: o }).pieces).parts;
      clearBuildCache();
      const ballast = ps.filter((q) => /-ballast$/.test(q.p.name)), track = ps.filter((q) => !/-ballast$/.test(q.p.name));
      expect(ballast.length).toBeGreaterThan(1);
      expect(overlaps(w, ps, o).join('; ')).toBe('');
      // (inside the ballast's step, a stud wide all round: all of it under ballast or track, but for the seat's fit)
      const CS = w.CrossSection, floor = CS.union(ballast.map((q) => q.m.slice(-0.3))).offset(0.1, 'Miter', 2).offset(-8.6, 'Miter', 2);
      const over = CS.union([...ballast.map((q) => q.m.slice(1.6)), ...track.map((q) => q.m.project())]).offset(0.6, 'Miter', 2);
      const bare = floor.subtract(over).area();
      expect(bare, 'mm2 of the seat with no track over it').toBeLessThan(400);
      // (and each part one solid)
      for (const q of ballast) expect(q.m.decompose().filter((x) => x.volume() > 1).length, `${q.p.name}'s bodies`).toBe(1);
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  }, 300000);
  it('ballast printed apart, its seat cut from the track\'s own parts: nothing of the ballast in the track, on a 150 mm bed too', async () => {
    // (the double pass-through turnout's track15: the kernel's cut of its outline out of track13's ballast left 35 mm3 of
    // ballast where there was none before it, 6.7 of them in the track)
    const w = await kernel(), saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const d = structuredClone(TEMPLATES['Double pass-through turnout R72 right']), o = { ...APP, ...d.options, ballast: 'ballast' as const, trackBallast: 'apart' as const, printBedX: 150, printBedY: 150 };
      clearBuildCache();
      const near = buildDesign(w, { ...d, options: o }).pieces.filter((p) => { if (/^track/.test(p.name)) for (let k = 0; k < p.positions.length; k += 3) if (Math.hypot(p.positions[k] - 198, p.positions[k + 1] - 45) < 25) return true; return false; });
      clearBuildCache();
      const ps = parts(w, near).parts;
      expect(ps.some((q) => /-ballast$/.test(q.p.name)) && ps.some((q) => /-track$/.test(q.p.name))).toBe(true);
      expect(overlaps(w, ps, o).filter((q) => /-ballast/.test(q)).join('; ')).toBe('');
      for (const q of ps) drop(q.m);
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  }, 300000);
  it('a crossover\'s ballast printed apart: its seat has room for the bed the track keeps at its cuts and joints', async () => {
    // (on sleepers, the track's bed is carried across each cut, over the gaps between them, and its pieces' ends are bed
    // too: the seat had only the sleepers, and those lay in the ballast, 160 to 1100 mm3 at six places. The second: cut
    // to fill a small bed)
    const w = await kernel(), saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      for (const more of [{}, { splitTrack: 'bed', printBedX: 150, printBedY: 150 }] as Partial<PieceOptions>[]) {
        const o = { ...APP, legoTrack: 'print' as const, ballast: 'ballast' as const, trackBallast: 'apart' as const, ...more };
        clearBuildCache();
        const ps = parts(w, buildDesign(w, { ...structuredClone(TEMPLATES['Crossover (R40)']), options: o }).pieces).parts;
        clearBuildCache();
        expect(ps.filter((q) => /-ballast$/.test(q.p.name)).length).toBeGreaterThan(3);
        expect(overlaps(w, ps, o).filter((x) => /-ballast/.test(x)).join('; '), JSON.stringify(more)).toBe('');
      }
    } finally { Object.assign(OPTION_DEFAULTS, saved); }
  });
  it('the labels\' size line', () => {
    const d = (segs: DRoute['segs']) => toRoutes({ version: 1, gaugeStuds: 4, routes: [{ name: 'A', x: 0, y: 0, heading: 0, segs }] });
    expect(sizeOf(d([{ kind: 'straight', studs: 16 }]))).toBe('S16');
    expect(sizeOf(d([{ kind: 'curve', radius: 40, angle: -22.5 }]))).toBe('R40 22.5°');
    expect(sizeOf(toRoutes(TEMPLATES['90° crossing']))).toBe('X 90°');
    expect(switchSize(toRoutes(TEMPLATES['Left switch (LEGO)']))).toBe('LEFT R40 22.5°');
    expect(switchSize(toRoutes(TEMPLATES['Wye switch']))).toBe('WYE R40 22.5°');
    // (a branch that curves back to run beside the straight: by how far it turned off, not where it ends; it was taken for no branch and stopped the build)
    for (const [hand, says] of [['left', 'LEFT'], ['right', 'RIGHT']]) expect(switchSize(toRoutes(TEMPLATES[`Yard R40, two tracks, ${hand}`]))).toBe(`${says} R40 33.75°`);
  });
  it('a switch whose branch comes back beside the straight builds cut to fit a small bed (its size is worked out for its label)', async () => {
    const w = await kernel(), d = TEMPLATES['Yard R40, two tracks, left'];
    clearBuildCache();
    expect(buildDesign(w, { ...d, options: { ...APP, ...d.options, printBedX: 150, printBedY: 150 } }).pieces.length).toBeGreaterThan(5);
    clearBuildCache();
  });
  it('a switch\'s ballast printed apart: its seat takes the track\'s long ties whole, and none of the step\'s studs stands in them', async () => {
    const w = await kernel();
    // (the ties' corners past the branch's sleepers stood on the step's studs beside it: 9 bits of up to 16 mm3, 1.8 mm high)
    // (sprung blades: the track's own arm is a stud wider than on ballast, and stood on a stud too)
    for (const [ballast, bladeStyle] of [['ballast', 'simple'], ['ballast', 'sprung'], ['buddy', 'sprung']] as const) {
      const b = buildDesign(w, { ...TEMPLATES['Left switch (LEGO)'], options: { ...BED, legoTrack: 'print', ballast, bladeStyle, trackBallast: 'apart' } });
      const one = (re: RegExp) => { const ps = b.pieces.filter((p) => re.test(p.name)); expect(ps.length).toBe(1); return solid(w, ps[0].positions)!; };
      const track = one(/-track$/), under = one(/-ballast$/);
      for (const dz of [0, 1, 3]) expect(track.translate([0, 0, dz]).intersect(under).volume(), `${ballast}, ${bladeStyle} blades, ${dz} mm up`).toBeLessThan(0.5);
      expect(under.decompose().filter((q) => q.volume() > 1).length).toBe(1);
    }
  });
  it('a switch: the ballast round the lever (throw_ballast), and the tines\' pivot disc (blade_disc_d)', async () => {
    const w = await kernel();
    const sw = (o: Partial<PieceOptions>) => buildDesign(w, { ...TEMPLATES['Left switch (LEGO)'], options: { ...BED, ...o } });
    const base = (b: ReturnType<typeof buildDesign>) => b.pieces.filter((p) => /base/.test(p.name));
    const plain = sw({ ballast: 'buddy' }), steps = sw({ ballast: 'buddy', throwBallast: true });
    expect(steps.info.warnings).toEqual([]);
    expect(base(steps)[0].stl.length).not.toBe(base(plain)[0].stl.length);
    expect(vol(steps)).toBeGreaterThan(vol(plain) + 1000);
    // (track only: no ballast to carry round)
    expect(vol(sw({ throwBallast: true }))).toBeCloseTo(vol(sw({})), 3);
    const disc = (d: number) => sw({ mechStyle: 'tines', bladeDiscD: d }).pieces.filter((p) => /points/.test(p.name)).reduce((t, p) => t + p.stl.length, 0);
    expect(disc(18)).not.toBe(disc(14));
  });
});
