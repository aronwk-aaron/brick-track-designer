// A switch cut across to fit the print bed is joined as Parts join with says (build.ts joinedAsSet). Found: its base's
// own cuts (switch/base.ts basePieces) knew only rail tongues with a peg and clip, and came out with them whatever was
// chosen: LEGO's switch on a 180 mm bed, the same files to the byte for all five choices.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildDesign, clearBuildCache, type Piece } from '../src/app/build';
import { type Design, OPTION_DEFAULTS, type PieceOptions, TEMPLATES } from '../src/app/design';
import { arena, kernel } from '../src/geom/kernel';
import { drop, mates, overlaps, parts, prints } from './assembled.shared';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;
const BED = 180;

/** The LEGO switch's base in its parts, from the toe on, each checked: one solid that fits the bed, none in another, and they go together. */
async function cutSwitch(options: Partial<PieceOptions>) {
  const saved = { ...OPTION_DEFAULTS };
  Object.assign(OPTION_DEFAULTS, APP);
  try {
    const w = await kernel(), o: PieceOptions = { ...APP, legoTrack: 'print', printBedX: BED, printBedY: BED, ...options };
    clearBuildCache();
    const b = buildDesign(w, { ...structuredClone(TEMPLATES['Left switch (LEGO)']), options: o } as Design);
    clearBuildCache();
    const track = b.pieces.filter((p) => /-base\d*(-track|-ballast)?$/.test(p.name)), ps = parts(w, track).parts;
    try {
      expect(ps.length).toBe(track.length);
      expect(arena(w, () => [...overlaps(w, ps, o), ...mates(w, ps, o)], () => []).join('; ')).toBe('');
      expect(track.flatMap((p) => arena(w, () => prints(w, p, BED, BED), () => [])).join('; ')).toBe('');
      return track.map((p, k) => ({ p, vol: ps[k].m.volume(), y: ps[k].m.boundingBox() }));
    } finally { for (const q of ps) drop(q.m); }
  } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
}
type Cut = Awaited<ReturnType<typeof cutSwitch>>;
const bytes = (c: Cut) => c.map(({ p }: { p: Piece }) => Buffer.from(p.stl).toString('base64'));
/** How far each part reaches past the start of the next one along the switch (mm): its joint's tongues and pegs; 0 cut flat. */
const past = (c: Cut) => c.slice(1).map((q, k) => c[k].y.max[1] - q.y.min[1]);

describe('a switch cut to fit the bed, joined as Parts join with says', { timeout: 600000 }, () => {
  it('track alone: straight cuts have nothing sticking out; axles, too thick for it, are a peg and clip', async () => {
    const lego = await cutSwitch({ joint: 'lego' }), butt = await cutSwitch({ joint: 'butt' });
    expect(lego.length).toBe(2);
    expect(butt.map(({ p }) => p.name)).toEqual(lego.map(({ p }) => p.name));
    for (const d of past(lego)) expect(d).toBeGreaterThan(5);
    for (const d of past(butt)) expect(Math.abs(d)).toBeLessThan(0.01);
    // (as the choices say: nothing joins them, and peg and clip is used instead)
    expect(bytes(await cutSwitch({ joint: 'flataxle' }))).toEqual(bytes(butt));
    expect(bytes(await cutSwitch({ joint: 'axle' }))).toEqual(bytes(lego));
  });
  it('on two layers of ballast: straight cuts flat, and LEGO axles\' holes across each cut, with rail tongues or without', async () => {
    const lego = await cutSwitch({ ballast: 'buddy', joint: 'lego' }), butt = await cutSwitch({ ballast: 'buddy', joint: 'butt' });
    const flat = await cutSwitch({ ballast: 'buddy', joint: 'flataxle' }), axle = await cutSwitch({ ballast: 'buddy', joint: 'axle' });
    for (const c of [butt, flat, axle]) expect(c.map(({ p }) => p.name)).toEqual(lego.map(({ p }) => p.name));
    for (const c of [butt, flat]) for (const d of past(c)) expect(Math.abs(d)).toBeLessThan(0.01);
    // (rail tongues still)
    for (const d of past(axle)) expect(d).toBeGreaterThan(5);
    // (each part has the axles' holes in it that the straight cut's hasn't: two or more at a cut, half the axle's length each)
    flat.forEach((q, k) => expect(butt[k].vol - q.vol, q.p.name).toBeGreaterThan(150));
    expect(bytes(axle)).not.toEqual(bytes(lego));
  });
});

// Dovetails between parts are no longer offered (design.ts upgradeDesign): a dovetail goes together from above, and the
// rail tongues of a track's two rails don't, so the parts of a crossover cut with both couldn't be put together.
describe('an old design\'s dovetails', { timeout: 600000 }, () => {
  const built = async (d: Design) => {
    clearBuildCache();
    const b = buildDesign(await kernel(), d);
    clearBuildCache();
    return b.pieces.map((p) => ({ name: p.name, stl: createHash('sha1').update(p.stl).digest('hex') }));
  };
  const old = (joint: string) => joint as PieceOptions['joint'];
  it('a crossover cut for the bed, and track cut at baseplate edges: a peg and clip', async () => {
    const straight = [{ name: 'A', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight' as const, studs: 48 }] }];
    for (const [routes, o] of [[TEMPLATES['Crossover (R40)'].routes, { ballast: 'ballast', printBedX: 150, printBedY: 150 }], [straight, { ballast: 'ballast', splitTrack: 'bed', baseplate: 32 }]] as [Design['routes'], Partial<PieceOptions>][]) {
      const d = (joint: PieceOptions['joint']): Design => ({ version: 1, gaugeStuds: 4, routes: structuredClone(routes), options: { legoTrack: 'print', ...o, joint } });
      const was = await built(d(old('dovetail'))), lego = await built(d('lego')), butt = await built(d('butt'));
      expect(was).toEqual(lego);
      expect(lego).not.toEqual(butt); // (joined there)
    }
  });
});
