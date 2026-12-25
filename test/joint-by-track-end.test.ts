// A cut to fit the bed that crosses a rail a few mm from the end of its track: the end has its own rail joint, and the
// cut's reached past it into the next part's rail. The rail's cut plain there (app/build.ts endJoints).
import { describe, expect, it } from 'vitest';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { OPTION_DEFAULTS, type PieceOptions, TEMPLATES } from '../src/app/design';
import { arena, kernel } from '../src/geom/kernel';
import { drop, overlaps, parts } from './assembled.shared';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;

describe('a cut a few mm from the end of a track', { timeout: 600000 }, () => {
  it('the wide switched curve section with three ends on a 150 mm bed: no rail in the next part\'s (17.7 mm3 was)', async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const w = await kernel(), d = structuredClone(TEMPLATES['Wide switched parallel curve section with three ends']), o = { ...APP, ...d.options, printBedX: 150, printBedY: 150 };
      clearBuildCache();
      const track = buildDesign(w, { ...d, options: o }).pieces.filter((p) => /^track/.test(p.name));
      clearBuildCache();
      // (the parts round that joint: the track that ends there, the next, and the one across the cut)
      const near = track.filter((p) => { for (let k = 0; k < p.positions.length; k += 3) if (Math.hypot(p.positions[k] + 453, p.positions[k + 1] - 861) < 8) return true; return false; });
      expect(near.length).toBeGreaterThan(1);
      const ps = parts(w, near).parts;
      try { expect(arena(w, () => overlaps(w, ps, o), () => []).join('; ')).toBe(''); } finally { for (const q of ps) drop(q.m); }
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
  it('a section cut in two, then to fit the bed, on ballast: no rail joint 8 mm from its track\'s end (0.58 mm3 of rail in the next part, twice)', async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const w = await kernel(), d = structuredClone(TEMPLATES['Single pass-through crossover R40, right']), o = { ...APP, ...d.options, ballast: 'ballast' as const };
      clearBuildCache();
      const pieces = buildDesign(w, { ...d, options: o }).pieces;
      clearBuildCache();
      const ps = parts(w, pieces.filter((p) => /^track\d+$/.test(p.name))).parts;
      expect(ps.length).toBeGreaterThan(10);
      try { expect(arena(w, () => overlaps(w, ps, o), () => []).join('; ')).toBe(''); } finally { for (const q of ps) drop(q.m); }
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
  it('a section cut across its middle by a joint at its track\'s end: no second rail joint 4 mm from it, through it into the next part (41.7 and 13.7 mm3 of rail and bed)', async () => {
    const saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, APP);
    try {
      const w = await kernel(), d = structuredClone(TEMPLATES['Wide switched triple parallel curve section']), o = { ...APP, ...d.options, ballast: 'ballast' as const };
      clearBuildCache();
      const pieces = buildDesign(w, { ...d, options: o }).pieces;
      clearBuildCache();
      const near = pieces.filter((p) => { if (/^track/.test(p.name)) for (let k = 0; k < p.positions.length; k += 3) if (Math.hypot(p.positions[k] + 557, p.positions[k + 1] - 808) < 8) return true; return false; });
      expect(near.length).toBeGreaterThan(2);
      const ps = parts(w, near).parts;
      try { expect(arena(w, () => overlaps(w, ps, o), () => []).join('; ')).toBe(''); } finally { for (const q of ps) drop(q.m); }
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
});
