// usage: tpl.mts <src root> <out.json>: every template built as the app builds it; each part's file hashed
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const root = resolve(process.argv[2]), out = process.argv[3];
const { buildDesign, clearBuildCache } = await import(root + '/src/app/build.ts');
const { TEMPLATES } = await import(root + '/src/app/design.ts');
const { kernel } = await import(root + '/src/geom/kernel.ts');
const H = (u: Uint8Array) => createHash('sha1').update(u).digest('hex').slice(0, 10);
const w = await kernel(), done = new Set(existsSync(out) ? readFileSync(out, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).n) : []);
const [S, N] = (process.argv[5] ?? '1/1').split('/').map(Number); const names = Object.keys(TEMPLATES).filter((_, k) => k % N === S - 1), t0 = Date.now(); console.log(names.length);
const variants: [string, any][] = [['', {}]];
for (const n of names) for (const [v, x] of variants) {
  if (done.has(n + v)) continue;
  if (Date.now() - t0 > Number(process.argv[4] ?? 1e9)) process.exit(7);
  clearBuildCache(); const t = Date.now(); let r: any;
  try { const d = structuredClone(TEMPLATES[n]); const b = buildDesign(w, { ...d, options: { ...d.options, ...x } });
    r = { p: b.pieces.map((p: any) => `${p.name}:${H(p.stl)}:${H(new Uint8Array(p.positions.buffer))}${p.lego ? JSON.stringify(p.lego) : ''}`), w: b.info.warnings, i: b.overlay.issues.map((q: any) => q.text) }; } catch (e) { r = { err: String(e).slice(0, 200) }; if (/memory|abort|unreachable|table index/i.test(String(e))) { appendFileSync(out, JSON.stringify({ n: n + v, ...r }) + '\n'); process.exit(8); } }
  appendFileSync(out, JSON.stringify({ n: n + v, ms: Date.now() - t, ...r }) + '\n');
}
console.log('ALL');
