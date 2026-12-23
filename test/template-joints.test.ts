// Where two tracks of a template join end to end, their ends meet: neither lies in the other, nor beside it, nor turned,
// by more than a hair
// (the tracks as drawn, nothing built). Found: the combo and loop sets' tracks had been placed to a few hundredths of a mm
// and a few thousandths of a degree, some of them into each other by that, and the parts printed there shared up to 15 mm3.
import { describe, expect, it } from 'vitest';
import { TEMPLATES, toRoutes } from '../src/app/design';
import { routeLength, routePose } from '../src/route/route';

/** (mm, degrees) How far one end may be in the other (IN), short of it (GAP), beside it (SIDE), and turned (TURN). */
const IN = 0.01, GAP = 0.05, SIDE = 0.005, TURN = 0.0035;

describe('tracks joined end to end in a template', () => {
  it('meet', () => {
    const out: string[] = [];
    for (const [name, d] of Object.entries(TEMPLATES)) {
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
