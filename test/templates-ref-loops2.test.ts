// The TrixBrix range's loop sets (templates-ref-loops.ts: closed by the nearest chain of its real parts) build, half 2 of
// them (templates.shared.ts: no warnings but points at an angle to the grid, each within its time), and
// their parts go together (assembled.shared.ts: each part one solid, none in another, the points work, each pair can be drawn apart).
import { describe } from 'vitest';
import { REF_LOOPS } from '../src/app/templates-ref-loops';
import { templatesBuild } from './templates.shared';

// (those with a cut path: templates-ref-loops3)
const names = Object.keys(REF_LOOPS).filter((n) => !REF_LOOPS[n].expert?.cutPaths), h = Math.ceil(names.length / 2);
describe('templates: TrixBrix loop sets (2)', { timeout: 3600000 }, () => templatesBuild(['TrixBrix trackwork'], names.slice((2 - 1) * h, 2 * h), true));
