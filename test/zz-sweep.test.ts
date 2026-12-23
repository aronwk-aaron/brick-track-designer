// (scratch: every combo and loop template built and checked, what's found said; SWEEP=k/n, SWEEP_ONLY=regex)
import { mkdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { buildDesign, clearBuildCache } from '../src/app/build';
import { OPTION_DEFAULTS, type PieceOptions, TEMPLATES } from '../src/app/design';
import { REF_COMBOS } from '../src/app/templates-ref-combos';
import { REF_LOOPS } from '../src/app/templates-ref-loops';
import { kernel } from '../src/geom/kernel';
import { assembledProblems, railFaults, solid } from './assembled.shared';
import { sharedEdges, stlPositions } from './assembly.shared';
import { studsCut } from './cutpaths.shared';

const APP = (globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS!;
const [k, n] = (process.env.SWEEP ?? '1/1').split('/').map(Number), only = process.env.SWEEP_ONLY ? new RegExp(process.env.SWEEP_ONLY) : undefined;
const EXTRA: Record<string, [string, Partial<PieceOptions>]> = {
  'X three-way LEGO 150': ['Three-way switch', { printBedX: 150, printBedY: 150 }], 'X three-way R40 150': ['Three-way R40', { printBedX: 150, printBedY: 150 }], 'X three-way R104 150': ['Three-way R104', { printBedX: 150, printBedY: 150 }],
  'X three-way tandem 150': ['Three-way switch (tandem, two throws)', { printBedX: 150, printBedY: 150 }],
  'X ladder bought on ballast': ['Yard ladder (R40)', { legoTrack: 'lego', ballast: 'ballast' }], 'X ladder lego-only on ballast': ['Yard ladder (R40)', { legoTrack: 'lego-only', ballast: 'ballast' }],
  'X double turnout left buddy': ['Double turnout R56 and R40, left', { ballast: 'buddy' }], 'X double turnout right buddy': ['Double turnout R56 and R40, right', { ballast: 'buddy' }], 'X double turnout right ballast': ['Double turnout R56 and R40, right', { ballast: 'ballast' }],
};
for (const [n2, [t, o]] of Object.entries(EXTRA)) TEMPLATES[n2] = { ...TEMPLATES[t], options: { ...TEMPLATES[t].options, ...o } };
const names = [...Object.keys(REF_LOOPS), ...Object.keys(REF_COMBOS)].filter((x) => !only || only.test(x)).filter((_, i) => i % n === k - 1);
for (const name of names) it(name, { timeout: 3600000 }, async () => {
  const saved = { ...OPTION_DEFAULTS };
  Object.assign(OPTION_DEFAULTS, APP);
  const say = (...a: unknown[]) => process.stdout.write(`SWEEP\t${name}\t${a.join('\t')}\n`);
  try {
    const w = await kernel();
    clearBuildCache();
    const d = structuredClone(TEMPLATES[name]), t0 = Date.now(), b = buildDesign(w, d), t1 = Date.now();
    clearBuildCache();
    const probs = [...assembledProblems(w, b.pieces, { ...APP, ...d.options }), ...railFaults(w, b.pieces, b.overlay?.checkRails), ...(d.expert?.cutPaths?.length ? studsCut(d, b) : [])];
    const t2 = Date.now();
    const edges = b.pieces.filter((p) => !p.lego && p.stl.length).reduce((t, p) => t + sharedEdges(stlPositions(p.stl)).length, 0);
    say('TIME', `build ${((t1 - t0) / 1000).toFixed(1)} check ${((t2 - t1) / 1000).toFixed(1)} parts ${b.pieces.length} edges ${edges} found ${probs.length}`);
    say('PARTS', b.pieces.map((p) => { const m = solid(w, p.positions), v = m?.volume() ?? 0; m?.delete(); return `${p.name}:${v.toFixed(0)}`; }).join(' '));
    if (true) { mkdirSync('sweep-out', { recursive: true }); writeFileSync(`sweep-out/${name.replace(/[^\w]+/g, '_')}.json`, JSON.stringify(b.pieces.map((p) => ({ name: p.name, lego: !!p.lego, P: Buffer.from(p.positions.buffer as ArrayBuffer, p.positions.byteOffset, p.positions.byteLength).toString('base64') })))); }
    for (const q of probs) say('FOUND', q);
    for (const q of b.info.warnings) say('WARN', q);
  } catch (e) { say('THROWN', String((e as Error).stack ?? e).replace(/\n/g, ' ')); } finally { Object.assign(OPTION_DEFAULTS, saved); clearBuildCache(); }
});
