// How long a build takes, told so that it says something of the build and not of the machine: the processor's time this
// test used, not the clock's (which runs on while a busy machine does something else), and how much slower than usual the
// machine is just now, from the same small piece of the kernel's work done each time. GitHub's runners differ by more than
// twice (179 to 434 ms for it in one CI run): a build near its limit failed on a slow one and passed on the next with nothing changed.
import type { Wasm } from '../src/geom/kernel';

type Cpu = { user: number; system: number };
/** The processor time this test's thread has used, ms. */
export const cpuMs = (): number => { const p = process as unknown as { threadCpuUsage?: () => Cpu; cpuUsage: () => Cpu }, u = p.threadCpuUsage?.() ?? p.cpuUsage(); return (u.user + u.system) / 1000; };

/** What the piece of work below takes on CI's usual runner, ms (TEMPLATE-TIME lines, work_ms: the middle one of a whole run, 450 templates). */
export const USUAL_WORK = 295;
/** A plate of studs, hollowed under each: joined, cut and read back, as a build's parts are. */
function work(w: Wasm): number {
  const t0 = cpuMs(), all: { delete: () => void }[] = [], keep = <T extends { delete: () => void }>(m: T) => { all.push(m); return m; };
  const studs = [], holes = [];
  for (let i = 0; i < 14; i++) for (let j = 0; j < 14; j++) {
    studs.push(keep(keep(w.Manifold.cylinder(2, 2.4, 2.4, 32)).translate([i * 8, j * 8, 3])));
    holes.push(keep(keep(w.Manifold.cylinder(2, 3, 3, 32)).translate([i * 8, j * 8, -0.5])));
  }
  const plate = keep(w.Manifold.cube([120, 120, 3.2])), solid = keep(w.Manifold.union([keep(plate.translate([-8, -8, 0])), ...studs])), out = keep(solid.subtract(keep(w.Manifold.union(holes))));
  out.getMesh(); for (const m of all) m.delete();
  return cpuMs() - t0;
}
/** That work's time now, ms: the quicker of two (the first may be the engine still warming up). */
export const workMs = (w: Wasm): number => Math.min(work(w), work(w));
/** How many times slower than usual the machine is, from the work done before and after what's timed: never under 1 (a quick one's limits are as they are). */
export const slower = (before: number, after: number): number => Math.max(1, (before + after) / 2 / USUAL_WORK);
