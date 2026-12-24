// scratch: args root variant shard total out [main.json: problems of what differs from it] [only names json]
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
const [R, variant, sh, tot, out, mainJ, onlyJ] = process.argv.slice(2);
for (const f of readdirSync(R + '/test').filter((f) => /shared\.ts$/.test(f))) { const t = readFileSync(`${R}/test/${f}`, 'utf8'); if (/from 'vitest'/.test(t)) writeFileSync(`${R}/test/${f}`, t.replace(/^import .* from 'vitest';$/m, 'const it: any = () => {}, expect: any = () => ({}), describe: any = () => {}, test: any = it, beforeAll: any = it, afterAll: any = it;')); }
const { kernel, setKernelFull } = await import(R + '/src/geom/kernel.ts'); const { buildDesign, clearBuildCache } = await import(R + '/src/app/build.ts'); const { TEMPLATES, OPTION_DEFAULTS } = await import(R + '/src/app/design.ts');
(globalThis as any).APP_DEFAULTS = { ...OPTION_DEFAULTS };
const { assembledProblems, railFaults } = await import(R + '/test/assembled.shared.ts');
const V: Record<string, any> = { default: {}, ballast: { ballast: 'ballast' }, buddy: { ballast: 'buddy', legoTrack: 'print' }, apart: { ballast: 'ballast', trackBallast: 'apart', legoTrack: 'print' }, b150: { printBedX: 150, printBedY: 150 }, b180: { printBedX: 180, printBedY: 180 }, b180ballast: { printBedX: 180, printBedY: 180, ballast: 'ballast' }, b180solid: { printBedX: 180, printBedY: 180, splitTrack: 'bed', sleepers: 'bed' } };
const w = await kernel(); setKernelFull(3.6e9);
const res: any = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : {}, main = mainJ && mainJ !== '-' ? JSON.parse(readFileSync(mainJ, 'utf8')) : undefined, only = onlyJ ? JSON.parse(readFileSync(onlyJ, 'utf8')) : undefined;
const save = () => writeFileSync(out, JSON.stringify(res));
const list = Object.keys(TEMPLATES).filter((n, i) => i % +tot === +sh && !/^(Monorail|Test print)/.test(n) && (!only || only.includes(n)));
for (const n of list) {
  if (res[n]) continue;
  res[n] = { error: 'crashed' }; save(); clearBuildCache();
  try {
    const d = structuredClone(TEMPLATES[n]); d.options = { ...d.options, ...V[variant] }; const o = { ...OPTION_DEFAULTS, ...d.options };
    const t = process.cpuUsage().user, b = buildDesign(w, d), ms = Math.round((process.cpuUsage().user - t) / 1000);
    const pcs = b.pieces.map((p: any) => [p.name, createHash('sha1').update(new Uint8Array(p.positions.buffer, p.positions.byteOffset, p.positions.byteLength)).digest('hex').slice(0, 8), Math.round((p.volume ?? 0)), p.lego ? 1 : 0]);
    const r: any = { ms, sig: createHash('sha1').update(JSON.stringify(pcs)).digest('hex').slice(0, 10), pcs, n: b.pieces.length, vol: Math.round(b.info.volume), warn: b.info.warnings };
    if (only || (main && main[n]?.sig !== r.sig)) { try { r.prob = [...assembledProblems(w, b.pieces, o), ...railFaults(w, b.pieces, b.overlay.checkRails)]; } catch (e) { r.prob = ['CHECK ' + String(e).slice(0, 100)]; if (e instanceof WebAssembly.RuntimeError || /memory/.test(String(e))) { res[n] = r; save(); process.exit(9); } } }
    res[n] = r;
  } catch (e) { res[n] = { error: String(e).slice(0, 200) }; if (e instanceof WebAssembly.RuntimeError || typeof e === 'number' || /memory/.test(String(e))) { save(); process.exit(9); } }
  save();
}
