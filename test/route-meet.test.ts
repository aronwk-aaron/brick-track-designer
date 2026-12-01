// Track ends that join, met exactly (route/meet.ts): the design's rounded poses leave the ends a joint joins up to
// 0.01 mm / 0.003 degrees apart, a slit finer than a file holds. Moved after the trackwork's worked out (build.ts
// solveTrackwork), each points set's routes as one, never more than 0.01 mm, never a route that starts on the grid. And
// the build reads one moved design from then on: a reader of the design's routes that still had them unmoved (the joint
// cuts and buffer stops did, when the move was first made) builds a track a hair from where the next part has it.
import fs from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { Design } from '../src/app/design';
import type { Route } from '../src/route/route';
import { meetRoutes } from '../src/route/meet';
import { routeLength, routePose } from '../src/route/route';

// (every toRoutes call the build makes, and whether it's the one the trackwork is worked out from)
const calls = vi.hoisted(() => [] as { source: boolean; routes: Route[] }[]);
vi.mock('../src/app/design', async (importOriginal) => {
  const m = await importOriginal<typeof import('../src/app/design')>();
  return { ...m, toRoutes: (d: Design) => { const r = m.toRoutes(d); calls.push({ source: /solveTrackwork/.test(new Error().stack ?? ''), routes: r }); return r; } };
});
const { buildDesign, clearBuildCache } = await import('../src/app/build');
const { OPTION_DEFAULTS, TEMPLATES } = await import('../src/app/design');
const { kernel } = await import('../src/geom/kernel');
const { solve } = await import('../src/route/solver');

const ends = (rt: Route) => [routePose(rt, 0), routePose(rt, routeLength(rt))];
const apart = (a: Route, b: Route) => Math.max(...ends(a).map((p, k) => Math.hypot(p[0] - ends(b)[k][0], p[1] - ends(b)[k][1])));

describe('route ends met exactly', () => {
  // (a straight off the grid, two routes leaving its end as points, 0.004 mm off it and a hair turned)
  const off: Route[] = [
    { id: 'a', start: [0, 0, 0], segments: [{ kind: 'straight', length: 64 }] },
    { id: 'b', start: [0.003, 64.0025, 0.001], segments: [{ kind: 'straight', length: 64 }] },
    { id: 'c', start: [0.003, 64.0025, 0.001], segments: [{ kind: 'arc', radius: 320, angle: 22.5 }] },
  ];
  it('a points set\'s routes move as one, onto the joint', () => {
    const sol = solve(off, { gauge: 40 });
    const m = meetRoutes(off, sol.splits.map((sp) => sp.routes));
    const e = ends(m.routes[0])[1];
    for (const k of [1, 2]) { expect(Math.hypot(m.routes[k].start[0] - e[0], m.routes[k].start[1] - e[1])).toBeLessThan(1e-9); expect(m.routes[k].start[2]).toBeCloseTo(0, 9); }
    expect(m.routes[1].start).toEqual(m.routes[2].start);
    expect(m.moves[1]).toEqual(m.moves[2]);
    // (the solver finds the same points on them: one set, not one each way)
    expect(solve(m.routes, { gauge: 40 }).splits.length).toBe(sol.splits.length);
  });
  it('never more than 0.01 mm, and a route that starts on the grid stays', () => {
    const far: Route[] = [off[0], { ...off[1], start: [0.02, 64, 0] }];
    expect(meetRoutes(far).moves.every((mv) => !mv)).toBe(true);
    // (g and its twin k start on the 4 mm grid, a fan with h's end: h, off it, is moved to meet them, g stays)
    const grid: Route[] = [{ id: 'x', start: [500, 500, 0], segments: [{ kind: 'straight', length: 64 }] }, { id: 'h', start: [0.004, 0.003, 0], segments: [{ kind: 'straight', length: 64 }] }, { id: 'g', start: [0, 64, 0], segments: [{ kind: 'straight', length: 64 }] }, { id: 'k', start: [0, 64, 0], segments: [{ kind: 'arc', radius: 320, angle: 22.5 }] }];
    const m = meetRoutes(grid, [[2, 3]]);
    expect(m.moves[2]).toBeUndefined();
    expect(m.moves[3]).toBeUndefined();
    expect(m.moves[1]).toBeDefined();
    expect(Math.hypot(ends(m.routes[1])[1][0], ends(m.routes[1])[1][1] - 64)).toBeLessThan(1e-9);
    for (const k of [1, 2]) expect(apart(m.routes[k], grid[k])).toBeLessThanOrEqual(0.01);
  });

  it('a plain joint of two ends is left as it is, however near; a fan of three ends is met, however near', () => {
    const a: Route = { id: 'a', start: [0, 0, 0], segments: [{ kind: 'straight', length: 64 }] };
    const b: Route = { id: 'b', start: [0.000002, 64.000001, 0], segments: [{ kind: 'straight', length: 64 }] };
    expect(meetRoutes([a, b]).moves[1]).toBeUndefined();
    expect(meetRoutes([a, { ...b, start: [0.004, 64.003, 0] }]).moves[1]).toBeUndefined();
    const c: Route = { ...b, id: 'c', segments: [{ kind: 'arc', radius: 320, angle: 22.5 }] };
    const m = meetRoutes([a, b, c], [[1, 2]]);
    expect(m.routes[1].start[0]).toBeCloseTo(0, 12);
    expect(m.routes[1].start[1]).toBeCloseTo(64, 12);
    expect(m.routes[2].start).toEqual(m.routes[1].start);
  });
  // (the build: every toRoutes call after the one the trackwork's worked out from gives the moved routes. 'Yard R148,
  // three tracks, right', 2 routes moved: as it is (nothing past the trackwork reads the routes again: none unmoved), and in
  // lengths with the joint cuts on (their reader of the routes: moved))
  const CASES: [string, object, boolean][] = [['Yard R148, three tracks, right', {}, false], ['Yard R148, three tracks, right', { splitTrack: 'lengths', jointCuts: true }, true]];
  for (const [name, more, read] of CASES) it(`${name}: no build path reads the routes unmoved${read ? ' (joint cuts)' : ''}`, { timeout: 600000 }, async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, (globalThis as { APP_DEFAULTS?: object }).APP_DEFAULTS);
    try {
      const w = await kernel();
      clearBuildCache();
      calls.length = 0;
      const d = structuredClone(TEMPLATES[name]);
      buildDesign(w, { ...d, options: { ...d.options, ...more } });
      const at = calls.findIndex((c) => c.source);
      expect(at).toBeGreaterThanOrEqual(0);
      const was = new Map(calls[at].routes.map((rt) => [rt.id, rt.start]));
      const later = calls.slice(at + 1).filter((c) => !c.source).flatMap((c) => c.routes);
      const same = (p: number[], q: number[]) => p.every((v, k) => v === q[k]);
      const moved = new Set(later.filter((rt) => was.has(rt.id) && !same(rt.start, was.get(rt.id)!)).map((rt) => rt.id));
      if (read) expect(moved.size).toBeGreaterThan(0);
      expect(later.filter((rt) => moved.has(rt.id) && same(rt.start, was.get(rt.id)!)).map((rt) => rt.id)).toEqual([]);
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
  // (and in build.ts, the design as it came in (buildOne's design0) is read only to work out the trackwork)
  it('buildOne reads the design as it came in only to work out the trackwork', () => {
    const src = fs.readFileSync(new URL('../src/app/build.ts', import.meta.url), 'utf8');
    const lines = src.split('\n').filter((l) => /\bdesign0\b/.test(l) && !/^\s*\/\//.test(l));
    expect(lines.length).toBe(3);
    expect(lines.every((l) => /function buildOne\(|\.\.\.design0\.options|solveTrackwork\(w, design0,/.test(l))).toBe(true);
  });
});
