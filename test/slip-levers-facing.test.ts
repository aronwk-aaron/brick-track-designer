// The X yard in small (design.ts slipXYard(4): four tracks, two diagonals crossing between the middle two, a double
// slip wherever a diagonal crosses a track), built as Aaron asked for the yard (2026-11-20): every lever straight out
// from its points (slipLevers 'straight'), straight cuts joined with axles, LEGO's straights. Where two slips' levers
// meet in the room between two tracks, the app moves one's slider along its points (network.ts placeLever, tryMove),
// never so its blade's post comes nearer its pin than POST_R_MIN (one bound on its slider at 17 mm: the yard's
// points24). Also, as the yard showed: no stud under any blade plate's swing, its own set's or a neighbour's
// (network.ts studsAlsoOff, base.ts bladePlates); a slider in two parts, under the diagonal, drives its blade by its
// posts' piece (assembled.shared.ts moves); no nub of rail left at a stepped cut (pathsplit.ts, cutter.ts railNubsOff).
// The whole goes together (assembled.shared.ts goesTogether: each blade follows its slider, nothing in anything).
import { describe, expect, it } from 'vitest';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { OPTION_DEFAULTS, type PieceOptions, slipXYard } from '../src/app/design';
import { arena, kernel } from '../src/geom/kernel';
import { drop, goesTogether, moves, overlaps, parts } from './assembled.shared';
import { putTogether } from './assembly.shared';

describe('the X yard in small, levers straight out', { timeout: 1800000 }, () => {
  it('goes together, each blade free on its slider', async () => {
    await goesTogether('X yard, 4 tracks', slipXYard(4));
  });
  // (without ballast no slider fits under other track: the diagonal's centre levers, their side worked out, had no clear
  // place there and stood with their housings in the moving blades of the tracks' points beside them (76.5 mm3 each), and
  // those points' sliders, moved out of the way, no longer drove their blades freely. They're on the other side now,
  // between the diagonals (network.ts, ThrowEdit.either))
  // (the parts within 150 mm of the centre: its four levers and the points beside them)
  it('without ballast: the centre\'s parts go together, no lever in the next points\' blades', async () => {
    const w = await kernel(), d = slipXYard(4), saved = { ...OPTION_DEFAULTS };
    Object.assign(OPTION_DEFAULTS, (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!);
    try {
      clearBuildCache();
      const o = { ...OPTION_DEFAULTS, ...d.options, ballast: 'none' as const }, b = buildDesign(w, { ...d, options: o });
      clearBuildCache();
      expect(b.info.warnings.filter((q) => /lever of the points/.test(q))).toEqual([]);
      const ps = parts(w, b.pieces.filter((p) => !p.lego && p.positions.some((v, k) => k % 3 === 0 && Math.hypot(v - 192, p.positions[k + 1] - 832) < 150))).parts;
      expect(ps.filter((q) => /-lever$/.test(q.p.name)).length).toBeGreaterThanOrEqual(8);
      try {
        expect(arena(w, () => overlaps(w, ps, o), () => []).join('; ')).toBe('');
        expect(moves(w, ps, o).join('; ')).toBe('');
        expect(putTogether(w, ps.map((q) => q.p), { fromTop: false, bladesTop: true }).join('; ')).toBe('');
      } finally { for (const q of ps) drop(q.m); }
    } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
  });
});
