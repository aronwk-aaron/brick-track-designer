// tsx dump.mts <srcroot> <outdir> names...   (@file: names from a file)
import { createHash } from 'node:crypto'; import { writeFileSync, existsSync, readFileSync, mkdirSync } from 'node:fs';
const [root, out, ...args] = process.argv.slice(2);
const L = new URL(`./${root}/`, import.meta.url).href;
const K: any = await import(L + 'src/geom/kernel.ts'); const { kernel } = await import(L + 'src/geom/kernel.ts'); const { buildDesign, clearBuildCache } = await import(L + 'src/app/build.ts'); const { TEMPLATES } = await import(L + 'src/app/design.ts');
const names = args.flatMap((a) => a[0] === '@' ? readFileSync(a.slice(1), 'utf8').trim().split('\n') : [a]);
mkdirSync(out, { recursive: true });
const tri = (m: any) => { const g = m.getMesh(), P = new Float32Array(g.triVerts.length * 3); g.triVerts.forEach((t: number, i: number) => { for (let k = 0; k < 3; k++) P[i * 3 + k] = g.vertProperties[t * g.numProp + k]; }); return P; };
let EVS: Buffer[] = [], EVN: [number, number][] = []; const buf = (P: Float32Array) => Buffer.from(P.buffer, P.byteOffset, P.byteLength);
(globalThis as any).LOSS = (m: any, o: any) => { const a = tri(m), b = tri(o); EVS.push(buf(a), buf(b)); EVN.push([a.byteLength, b.byteLength]); };
const w = await kernel(); const h = (b: Uint8Array | string) => createHash('sha1').update(b).digest('hex');
for (const n of names) {
  const f = out + '/' + n.replace(/[^\w]+/g, '_'); if (existsSync(f + '.json')) continue;
  if (!TEMPLATES[n]) { console.log('NONE', n); continue; }
  EVS = []; EVN = []; clearBuildCache(); const c = process.cpuUsage().user;
  const cc: number[] = []; K.setCopyCheck?.(cc);
  const b = buildDesign(w, structuredClone(TEMPLATES[n])); if (K.setCopyCheck) console.log('COPIES', n, cc.length, 'worst', cc.reduce((m, x) => Math.max(m, Math.abs(x)), 0).toFixed(3), 'over 0.05:', cc.filter((x) => Math.abs(x) > 0.05).map((x) => x.toFixed(2)).join());
  const cpu = (process.cpuUsage().user - c) / 1e6; const bin: Buffer[] = [];
  const ps = b.pieces.map((p: any) => { const u = Buffer.from(p.positions.buffer.slice(p.positions.byteOffset, p.positions.byteOffset + p.positions.byteLength)); bin.push(u); const { positions, stl, supports, ...rest } = p;
    const s = supports ? Buffer.from(supports.buffer.slice(supports.byteOffset, supports.byteOffset + supports.byteLength)) : Buffer.alloc(0); bin.push(s);
    return { hash: h(stl), n: u.length, s: s.length, rest: JSON.stringify(rest) }; });
  const { ms, ...info } = b.info;
  if (EVN.length) { writeFileSync(f + '.ev', Buffer.concat(EVS)); writeFileSync(f + '.evn', JSON.stringify(EVN)); }
  writeFileSync(f + '.bin', Buffer.concat(bin)); writeFileSync(f + '.json', JSON.stringify({ n, cpu, ps, info, overlay: h(JSON.stringify(b.overlay)) }));
  console.log(n, cpu.toFixed(1), b.pieces.length);
}
