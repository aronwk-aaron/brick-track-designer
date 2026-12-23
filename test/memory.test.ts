// Many designs built in one process (as the page's worker builds an evening's edits): the kernel's memory, which only
// grows, stays within a bound. Each build once left its solids behind for the garbage collector, which never got to
// them in time: a dozen small builds took 2 GB of the kernel's 4, and it ran out ("memory access out of bounds").
import { describe, expect, it } from 'vitest';
import { kernel, kernelBytes } from '../src/geom/kernel';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { type Design, TEMPLATES } from '../src/app/design';
import { cpuMs } from './speed.shared';

const MB = () => kernelBytes() / 1e6;
// (a file's bytes summed up: compared as a number, not byte by byte (a mismatch's report would be the files themselves))
const sum = (d: Uint8Array) => { let h = 2166136261; for (const b of d) h = Math.imul(h ^ b, 16777619) >>> 0; return `${d.length}:${h}`; };

const NAMES = ['22.5° crossing', 'Left switch (LEGO)', 'Wye switch', 'Double slip (45°, R40)', 'Three-way switch (tandem, two throws)', 'Crossing on sleepers', 'Crossover (R40)'];
// (an edit: a route moved a stud, so nothing built before is found again)
const moved = (d: Design, k: number): Design => ({ ...structuredClone(d), routes: d.routes.map((r) => ({ ...structuredClone(r), x: r.x + k })) });

describe('the kernel\'s memory over many builds', { timeout: 900000 }, () => {
  it('stays within a bound: 5 rounds of 7 designs take no more than the first', async () => {
    const w = await kernel();
    expect(kernelBytes(), 'the kernel\'s memory').toBeGreaterThan(0);
    clearBuildCache();
    const after: number[] = [];
    for (let round = 0; round < 5; round++) {
      // (each design a little different each round, as edits are: the cache drops the old ones' pieces as it goes)
      for (const name of NAMES) expect(buildDesign(w, moved(TEMPLATES[name], round)).pieces.length).toBeGreaterThan(0);
      after.push(MB());
    }
    // (the first round's the biggest build's worth, and the cache's; the rest may add one step of growing, no more:
    // 35 builds left behind took 2.5 GB)
    expect(after[4], `MB after each round: ${after.map((v) => v.toFixed(0)).join(', ')}`).toBeLessThan(after[0] * 1.3 + 64);
    // (2026-12-15: 1300, was 1200. The double slips' levers straight out by their throw bars (slipLevers 'straight'):
    // the 45° slip's biggest build a little bigger, and the kernel's memory one step up in the fifth round, 1152 to 1259
    // MB (flat through the first four, as on main at 1153))
    expect(after[4]).toBeLessThan(1300);
    clearBuildCache();
    // (and the same designs come out the same after all that: nothing still wanted was deleted)
    const a = buildDesign(w, structuredClone(TEMPLATES['Wye switch']));
    clearBuildCache();
    const b = buildDesign(w, structuredClone(TEMPLATES['Wye switch']));
    expect(b.pieces.map((p) => sum(p.stl))).toEqual(a.pieces.map((p) => sum(p.stl)));
    clearBuildCache();
  });
  it('a design built again and again unchanged is found built, and takes no more memory', async () => {
    const w = await kernel();
    clearBuildCache();
    const d = () => structuredClone(TEMPLATES['Crossover (R40)']);
    const first = buildDesign(w, d()), m0 = MB();
    for (let k = 0; k < 8; k++) {
      const t0 = cpuMs(), again = buildDesign(w, d());
      expect(cpuMs() - t0).toBeLessThan(3000);
      expect(again.pieces.map((p) => p.name)).toEqual(first.pieces.map((p) => p.name));
      expect(sum(again.pieces[0].stl)).toBe(sum(first.pieces[0].stl));
    }
    expect(MB()).toBeLessThanOrEqual(m0 * 1.2 + 32);
    clearBuildCache();
  });
});
