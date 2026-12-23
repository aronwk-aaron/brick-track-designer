import { describe, expect, it } from 'vitest';
import { TEMPLATES, toRoutes } from '../src/app/design';
import { type Route, routeLength, routePose } from '../src/route/route';
import { solve } from '../src/route/solver';
import { planCuts } from '../src/app/tiles';

const straight = (len: number): Route => ({ id: 'S', start: [0, 0, 0], segments: [{ kind: 'straight', length: len }] });

describe('switches (switch.scad geometry)', () => {
  it('left R40 arc switch: frog where the straight route left rail meets the curve right rail, 164.2mm along', () => {
    const ext = (256 - 320 * Math.sin(Math.PI / 8)) / Math.cos(Math.PI / 8);
    const curve: Route = { id: 'L', start: [0, 0, 0], segments: [{ kind: 'arc', radius: 320, angle: 22.5 }, { kind: 'straight', length: ext }] };
    const sol = solve([straight(256), curve]);
    const frog = sol.crossings.filter((c) => c.a.side === -1 && c.b.side === 1);
    expect(frog).toHaveLength(1);
    expect(frog[0].point[0]).toBeCloseTo(-20, 3);
    expect(frog[0].point[1]).toBeCloseTo(164.199, 2);
  });
  it('left R40 S-curve switch: frog at 160mm', () => {
    const curve: Route = { id: 'L', start: [0, 0, 0], segments: [{ kind: 'arc', radius: 320, angle: 36.8699 }, { kind: 'arc', radius: 320, angle: -14.3699 }] };
    const sol = solve([straight(256), curve]);
    const frog = sol.crossings.filter((c) => c.a.side === -1 && c.b.side === 1);
    expect(frog).toHaveLength(1);
    expect(frog[0].point[1]).toBeCloseTo(160, 2);
    expect(sol.splits).toHaveLength(1);
  });
  // (found in a template once its tracks were placed exactly, to six decimals of a stud: two sets of points in one place,
  // 2800 mm3 of one's blades in the other's)
  it('two tracks that start a hair apart part at one set of points, whichever starts first', () => {
    for (const hair of [-0.005, -4e-6, 0, 4e-6, 0.005]) for (const first of ['straight', 'curve'] as const) {
      const curve: Route = { id: 'L', start: [0, hair, 0], segments: [{ kind: 'arc', radius: 832, angle: 22.5 }] };
      const sol = solve(first === 'straight' ? [straight(328), curve] : [curve, straight(328)]);
      expect(sol.splits, `${hair} mm, the ${first} first`).toHaveLength(1);
    }
  });
});

describe('crossings', () => {
  it('90 degree crossing: four rail crossings at the corners of a 40mm square, no check rails', () => {
    const a: Route = { id: 'A', start: [0, -64, 0], segments: [{ kind: 'straight', length: 128 }] };
    const b: Route = { id: 'B', start: [64, 0, 90], segments: [{ kind: 'straight', length: 128 }] };
    const sol = solve([a, b]);
    expect(sol.crossings).toHaveLength(4);
    for (const c of sol.crossings) {
      expect(Math.abs(c.point[0])).toBeCloseTo(20, 3);
      expect(Math.abs(c.point[1])).toBeCloseTo(20, 3);
      expect(c.angle).toBeCloseTo(90, 3);
    }
    expect(sol.checkRails).toHaveLength(0);
    // every rail is grooved where the other track's flanges cross it
    expect(sol.grooves.length).toBeGreaterThanOrEqual(8);
    expect(sol.splits).toHaveLength(0);
  });
  it('four tracks through one point at 0, 90 and 45 degrees either way (a saved eight-way crossing): no check rails', () => {
    // (as the app saved it: the slanted tracks' lengths to six places, so their rails cross the others' a millionth
    // of a degree either side of 45: two of the 24 rail crossings got check rails, on one track's side only.)
    const mk = (id: string, x: number, y: number, h: number, studs: number): Route => ({ id, start: [x * 8, y * 8, h], segments: [{ kind: 'straight', length: studs * 8 }] });
    const sol = solve([mk('A', 0, -16, 0, 32), mk('B', 16, 0, 90, 32), mk('T3', -12, 12, -135, 33.941126), mk('T4', -12, -12, -45, 33.941125)]);
    expect(sol.crossings).toHaveLength(24);
    expect(sol.checkRails).toHaveLength(0);
  });
  it('a baseplate edge at a track\'s very end is no cut: nor one a few studs short of it; one in its middle is', () => {
    // (a 64-stud straight from y 0, 64-stud baseplates from 0: the edges at 0 and 512 are its ends, the box round it
    // (its connectors, 56 mm more) reaches past them)
    const rt: Route = { id: 'S', start: [0, 0, 0], segments: [{ kind: 'straight', length: 512 }] };
    const box = (r: Route, y0: number, y1: number): [number, number, number, number] => [r.start[0] - 56, y0 - 56, r.start[0] + 56, y1 + 56];
    // (but for the cuts across the plate, which is bigger than the bed)
    const ends = planCuts(box(rt, 0, 512), 256, 256, 512, 0, 0, [], [rt], 44).ys;
    expect(ends).not.toContain(0);
    expect(ends).not.toContain(512);
    // (the plates from 24 mm on: the edge at 24 would leave 24 mm of track, and is no cut; from 256 on, it's one)
    expect(planCuts(box(rt, 0, 512), 256, 256, 512, 0, 24, [], [rt], 44).ys).not.toContain(24);
    expect(planCuts(box(rt, 0, 512), 256, 256, 512, 0, 256, [], [rt], 44).ys).toContain(256);
  });
  it('22.5 degree crossing: four crossings, check rails at the sharp ones', () => {
    const a: Route = { id: 'A', start: [0, -128, 0], segments: [{ kind: 'straight', length: 256 }] };
    const t = 22.5 * Math.PI / 180;
    const b: Route = { id: 'B', start: [128 * Math.sin(t), -128 * Math.cos(t), 22.5], segments: [{ kind: 'straight', length: 256 }] };
    const sol = solve([a, b]);
    expect(sol.crossings).toHaveLength(4);
    expect(sol.checkRails.length).toBeGreaterThan(0);
    for (const c of sol.crossings) expect(c.angle).toBeCloseTo(22.5, 2);
  });
});

// Where two tracks of a template join end to end, their ends meet: neither lies in the other, nor beside it, nor turned,
// by more than a hair (the tracks as drawn, nothing built). Found: the combo and loop sets' tracks had been placed to a few hundredths of a mm
// and a few thousandths of a degree, some of them into each other by that, and the parts printed there shared up to 15 mm3.
/** (mm, degrees) How far one end may be in the other (IN), short of it (GAP), beside it (SIDE), and turned (TURN). */
const IN = 0.02, GAP = 0.05, SIDE = 0.02, TURN = 0.0035;
/** Not yet: its cut path is laid for its tracks where they are (assembled.shared.ts KNOWN has what its parts share by it). */
const NOT_YET = ['T-junction R104 and R120'];

describe('tracks joined end to end in a template', () => {
  it('meet', () => {
    const out: string[] = [];
    for (const [name, d] of Object.entries(TEMPLATES)) if (!NOT_YET.includes(name)) {
      // (each end, its heading outward)
      const ends = toRoutes(d).flatMap((rt) => { const a = routePose(rt, 0), b = routePose(rt, routeLength(rt)); return [{ id: `${rt.id} start`, x: a[0], y: a[1], h: a[2] + 180 }, { id: `${rt.id} end`, x: b[0], y: b[1], h: b[2] }]; });
      ends.forEach((p, i) => ends.slice(i + 1).forEach((q) => {
        const dx = q.x - p.x, dy = q.y - p.y, turn = ((q.h - p.h) % 360 + 720) % 360 - 180;
        if (Math.hypot(dx, dy) > 1 || Math.abs(turn) > 1) return;
        const h = (p.h * Math.PI) / 180, gap = -Math.sin(h) * dx + Math.cos(h) * dy, side = Math.cos(h) * dx + Math.sin(h) * dy;
        if (gap < -IN || gap > GAP || Math.abs(side) > SIDE || Math.abs(turn) > TURN) out.push(`${name}: ${p.id} and ${q.id}: gap ${gap.toFixed(3)}, side ${side.toFixed(3)}, turned ${turn.toFixed(4)}`);
      }));
    }
    expect(out.join('\n')).toBe('');
  });
});
