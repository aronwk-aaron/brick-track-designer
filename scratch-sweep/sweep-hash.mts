// scratch: every template built, its parts hashed, for comparing two checkouts. args: root shard total out
import { createHash } from 'node:crypto';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
const [R, sh, tot, out] = process.argv.slice(2);
const { kernel } = await import(R + '/src/geom/kernel.ts'); const { buildDesign, clearBuildCache } = await import(R + '/src/app/build.ts');
const { TEMPLATES, OPTION_DEFAULTS } = await import(R + '/src/app/design.ts');
Object.assign(OPTION_DEFAULTS, { legoTrack: OPTION_DEFAULTS.legoTrack });
const w = await kernel(), names = Object.keys(TEMPLATES).filter((_, i) => i % +tot === +sh), res: Record<string, unknown> = {};
const st = (n: number) => ({ kind: 'straight', studs: n }), raised = Object.keys(TEMPLATES).filter((n) => TEMPLATES[n].routes.some((r: any) => r.system !== 'monorail' && (r.monoHeight || r.monoHeightEnd)));
const jobs: [string, any][] = names.map((n) => [n, TEMPLATES[n]]);
if (+sh === 0) for (const n of raised) jobs.push([`${n} [on LEGO]`, { ...TEMPLATES[n], options: { ...TEMPLATES[n].options, raisedOn: 'lego' } }]);
if (+sh === 1) for (const j of ['lego', 'axle', 'flataxle', 'butt']) jobs.push([`crossover on ballast, 150 bed, ${j}`, { ...TEMPLATES['Crossover (R40)'], options: { ballast: 'buddy', printBedX: 150, printBedY: 150, joint: j } }]);
for (const [n, d] of jobs) {
  clearBuildCache();
  try { const b = buildDesign(w, structuredClone(d)); res[n] = { pieces: b.pieces.map((p: any) => [p.name, createHash('sha1').update(p.stl).update(new Uint8Array(p.positions.buffer, p.positions.byteOffset, p.positions.byteLength)).digest('hex').slice(0, 12), p.lego ?? 0]), warnings: b.info.warnings, volume: Math.round(b.info.volume), n: b.info.pieces }; }
  catch (e) { res[n] = { error: String(e).slice(0, 200) }; }
  console.log(n);
}
mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, JSON.stringify(res));
