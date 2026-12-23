// The settings' example pictures (public/options/<key>-<value>.webp, on a clear background; further views of it <key>-<value>~2.webp
// and on; and index.json, which there are and what each view shows): each value of every setting, rendered from the app's own
// geometry. A setting's values are all pictured from the same place at the same size, so what differs between them is the
// setting's doing. Run (it starts its own dev server):
//   npx tsx scripts/option-pictures.mts [key,key,...]
// REUSE=1: the parts as last built (public/_opt), for trying cameras; LIST=1: each value's parts' names.
// And their models to turn round in 3D (public/options/models/<key>.bin, src/app/modelview.ts has what's in one): the parts of the first
// view, simplified, how it lays them out being how far they're pulled apart. MODELS=1: only the models.
// (the settings and their views: scripts/option-specs.ts)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import type { ModelFile, ModelMesh } from '../src/app/modelview';
import type { OptionSpec, P, View } from './option-specs';
const root = new URL('../', import.meta.url).pathname;
const { kernel } = await import(`${root}src/geom/kernel.ts`);
const { buildDesign, clearBuildCache } = await import(`${root}src/app/build.ts`);
const only = process.argv[2]?.split(','); // (these settings' pictures, comma separated)
const SPECS: OptionSpec[] = (await import(`${root}scripts/option-specs.ts`)).SPECS;
const { optionForm } = await import(`${root}src/app/settings.ts`);
const PORT = 5204, W = 2400, H = 1575;
// (the settings, to set each value as the settings panel does: a length set in studs kept in mm, a number choice a number)
let cur: Record<string, unknown> = {};
const fields = optionForm(() => cur).form.flatMap((sec: { fields: unknown[] }) => sec.fields) as { key: string; check?: boolean; choices?: unknown[]; numeric?: boolean; text?: boolean; set?: (v: unknown) => void }[];
const withValue = (key: string, base: unknown, v: string | number | boolean) => {
  const f = fields.find((x) => x.key === key)!;
  cur = structuredClone(base) as Record<string, unknown>;
  const val = f.check ? v === true || v === 'true' : f.choices ? (f.numeric ? Number(v) : String(v)) : f.text ? String(v) : Number(v);
  if (f.set) f.set(val); else cur.options = { ...(cur.options as object), [key]: val };
  return cur;
};
/** A value's picture's name: public/options/<key>-<this>.webp (an empty text: none). */
const fileVal = (v: unknown) => (String(v) === '' ? 'none' : String(v));
// (the values' pictures of a view cropped alike, to all of them with a little margin, and fitted to 1200 x 788)
const FIT = `
import sys
from PIL import Image
n = (len(sys.argv) - 1) // 2
ims = [Image.open(p).convert('RGBA') for p in sys.argv[1:1 + n]]
bbs = [im.getchannel('A').point(lambda a: 255 if a > 8 else 0).getbbox() or (0, 0, im.width, im.height) for im in ims]
x0, y0, x1, y1 = min(b[0] for b in bbs), min(b[1] for b in bbs), max(b[2] for b in bbs), max(b[3] for b in bbs)
m = int(0.05 * max(x1 - x0, y1 - y0))
W, H = 1200, 788
for im, p in zip(ims, sys.argv[1 + n:]):
    im = im.crop((max(0, x0 - m), max(0, y0 - m), min(im.width, x1 + m), min(im.height, y1 + m)))
    k = min(W / im.width, H / im.height)
    im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
    out = Image.new('RGBA', (W, H), (0, 0, 0, 0)); out.paste(im, ((W - im.width) // 2, (H - im.height) // 2), im)
    out.save(p, 'WEBP', quality=80, method=6)
`;
const w = await kernel(), OPT = `${root}public/_opt`, OUT = `${root}public/options`;
mkdirSync(OUT, { recursive: true }); mkdirSync(OPT, { recursive: true });
const writeStl = (path: string, P: ArrayLike<number>) => {
  const n = P.length / 9, buf = Buffer.alloc(84 + n * 50); buf.writeUInt32LE(n, 80);
  for (let t = 0; t < n; t++) for (let i = 0; i < 9; i++) buf.writeFloatLE(P[t * 9 + i], 84 + t * 50 + 12 + i * 4);
  writeFileSync(path, buf);
};
/** (a bought piece's file: nothing in it) */
const readStl = (b: Uint8Array) => { if (b.byteLength < 84) return new Float32Array(0); const v = new DataView(b.buffer, b.byteOffset, b.byteLength), n = v.getUint32(80, true), P = new Float32Array(n * 9); for (let t = 0; t < n; t++) for (let i = 0; i < 9; i++) P[t * 9 + i] = v.getFloat32(84 + t * 50 + 12 + i * 4, true); return P; };
/** A design's parts with the setting at v: each its triangles, its supports', and its file's (as it lies on the bed). Kept in public/_opt. */
type Part = P & { supports?: Float32Array; stl: Float32Array };
const built = (key: string, base: OptionSpec['base'], n: number, v: string | number | boolean): Part[] => {
  const dir = `${OPT}/${key}.${n}.${fileVal(v)}`, meta = `${dir}/parts.json`;
  if (!(process.env.REUSE && existsSync(meta))) {
    rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
    const b = buildDesign(w, withValue(key, base, v));
    if (b.info.warnings.length) console.log(`${key}-${fileVal(v)}`, b.info.warnings);
    writeFileSync(meta, JSON.stringify(b.pieces.map((p: Part & { stl: Uint8Array }, k: number) => {
      writeStl(`${dir}/${k}.stl`, p.positions); writeFileSync(`${dir}/${k}f.stl`, p.stl); if (p.supports) writeStl(`${dir}/${k}s.stl`, p.supports);
      return { name: p.name, ...(p.lego && { lego: p.lego.map((l) => ({ shop: l.shop })) }), supports: !!p.supports };
    })));
    // (its solids let go: one kernel builds them all)
    clearBuildCache();
  }
  const rd = (f: string) => readStl(readFileSync(`${dir}/${f}`));
  return (JSON.parse(readFileSync(meta, 'utf8')) as { name: string; lego?: { shop?: string }[]; supports: boolean }[]).map((p, k) => ({ name: p.name, ...(p.lego && { lego: p.lego }), positions: rd(`${k}.stl`), ...(p.supports && { supports: rd(`${k}s.stl`) }), stl: rd(`${k}f.stl`) }));
};
const boxOf = (Ps: ArrayLike<number>[]) => { const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (const P of Ps) for (let i = 0; i < P.length; i++) { const k = i % 3; b[k] = Math.min(b[k], P[i]); b[k + 3] = Math.max(b[k + 3], P[i]); } return b; };
const cuboid = (a: number[], b: number[]) => { const c = (i: number) => [i & 1 ? b[0] : a[0], i & 2 ? b[1] : a[1], i & 4 ? b[2] : a[2]]; return Float32Array.from([[0, 2, 1], [1, 2, 3], [4, 5, 6], [5, 7, 6], [0, 1, 4], [1, 5, 4], [2, 6, 3], [3, 6, 7], [0, 4, 2], [2, 4, 6], [1, 3, 5], [3, 7, 5]].flatMap((t) => t.flatMap(c))); };
/** The triangles left with what's on the normal's side of a plane cut away, the cut closed. */
const cutAt = (P: Float32Array, n: number[], d: number) => {
  const mesh = new w.Mesh({ numProp: 3, vertProperties: P, triVerts: Uint32Array.from({ length: P.length / 3 }, (_, i) => i) }); mesh.merge();
  const m = new w.Manifold(mesh), c = m.trimByPlane([-n[0], -n[1], -n[2]], -d), g = c.getMesh(), out = new Float32Array(g.triVerts.length * 3);
  for (let i = 0; i < g.triVerts.length; i++) for (let k = 0; k < 3; k++) out[i * 3 + k] = g.vertProperties[g.triVerts[i] * g.numProp + k];
  m.delete(); c.delete(); return out;
};
const PART_COLS = ['aab2bc', '7fa3cf', '9dbb74', 'b795cf', 'd6c07c', '7fc4bd', 'cf9a9a'], SUPPORT = 'ff7a00',
  // (a switch's moving parts, each its own colour in every picture)
  ROLES: [RegExp, string][] = [[/^(switch|monorail).*-base$/, 'aab2bc'], [/-points-a|-points\d*$|-slide$/, '7fa3cf'], [/-points-b/, '9dbb74'], [/-throw/, 'b795cf'], [/-lever/, 'd6c07c'], [/-spring/, 'e08f8f'], [/-bracket|-lid|-deck/, '7fc4bd']], PLATES = ['7fb58a', '9ccaa5'], BED = '3d4652';
type Shape = { url: string; col: string; line: boolean; at?: number[]; P: Float32Array };
/** (mm) How far a model's surfaces may lie from the part's own. */
const SIMPLE = 0.04;
/** A shape's corners and triangles, simplified. */
const simple = (P: Float32Array, near?: number[], tol = SIMPLE): { v: Float32Array; t: Uint32Array } => {
  const mesh = new w.Mesh({ numProp: 3, vertProperties: P, triVerts: Uint32Array.from({ length: P.length / 3 }, (_, i) => i) }); mesh.merge();
  let m = new w.Manifold(mesh);
  if (near) { const [x0, y0, x1, y1] = near; for (const [n2, d] of [[[1, 0, 0], x0], [[-1, 0, 0], -x1], [[0, 1, 0], y0], [[0, -1, 0], -y1]] as [[number, number, number], number][]) { const c2 = m.trimByPlane(n2, d); m.delete(); m = c2; } }
  const c = m.simplify(tol), g = c.getMesh(), n = g.numProp, v = new Float32Array(g.vertProperties.length / n * 3);
  for (let i = 0; i < v.length / 3; i++) for (let k = 0; k < 3; k++) v[i * 3 + k] = g.vertProperties[i * n + k];
  const t = Uint32Array.from(g.triVerts); m.delete(); c.delete(); return { v, t };
};
/** A setting's model file: each value's shapes. */
function writeModel(sp: OptionSpec, vw: View, sets: Shape[][], first: P[]) {
  // (of a close-up, only what's about there: the rest of a switch, say, is in no other choice any different)
  const c0 = vw.cam.r && vw.cam.at?.(first), half = 0.42 * (vw.cam.r ?? 0), near = c0 ? [c0[0] - half * 1.15, c0[1] - half, c0[0] + half * 1.15, c0[1] + half] : undefined;
  // (a big layout's needn't be as fine as a stud's: nobody comes that close to it)
  const all = boxOf(sets.flat().map((s) => Float32Array.from(boxOf([s.P])))), tol = Math.min(0.3, Math.max(SIMPLE, (c0 ? half * 2 : Math.hypot(all[3] - all[0], all[4] - all[1])) / 1800));
  const meshes: ModelMesh[] = [], had = new Map<string, number>(), chunks: Buffer[] = []; let at = 0;
  const put = (b: ArrayBufferView) => { const from = at, buf = Buffer.from(b.buffer, b.byteOffset, b.byteLength), pad = (4 - (buf.length % 4)) % 4; chunks.push(buf, Buffer.alloc(pad)); at += buf.length + pad; return from; };
  const meshAt = (P: Float32Array) => {
    const id = createHash('sha1').update(new Uint8Array(P.buffer, P.byteOffset, P.byteLength)).digest('hex'), k = had.get(id); if (k !== undefined) return k;
    const { v, t } = simple(P, near, tol), b = boxOf([v]), wide = v.length / 3 > 65535;
    // (its corners on a grid no finer than it's worth, and each index as its step from the last: both zip far smaller)
    const size = [0, 1, 2].map((i) => Math.max(b[i + 3] - b[i], (65535 * tol) / 8)), step = t.map((x, i) => (i ? x - t[i - 1] : x));
    meshes.push({ v: put(Uint16Array.from(v, (x, i) => Math.round(((x - b[i % 3]) / size[i % 3]) * 65535))), n: v.length / 3, i: put(wide ? step : Uint16Array.from(step)), t: t.length / 3, ...(wide && { wide: true as const }), min: b.slice(0, 3), size });
    had.set(id, meshes.length - 1); return meshes.length - 1;
  };
  const values = Object.fromEntries(sp.values.map((v, k) => [fileVal(v), sets[k].filter((s) => { const b = boxOf([s.P]); return s.P.length && !(near && (b[3] < near[0] + 0.5 || b[0] > near[2] - 0.5 || b[4] < near[1] + 0.5 || b[1] > near[3] - 0.5)); }).map((s) => ({ mesh: meshAt(s.P), color: s.col, ...(s.at && { at: s.at }), ...(vw.heat && s.line && { heat: true as const }) }))]));
  const head: ModelFile = { meshes, values, apart: 1, dir: vw.cam.dir.split(',').map(Number), ...(vw.heat && { heat: vw.heat }) };
  let js = Buffer.from(JSON.stringify(head)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 32)]);
  const n = Buffer.alloc(4); n.writeUInt32LE(js.length); const z = gzipSync(Buffer.concat([n, js, ...chunks]), { level: 9 });
  mkdirSync(`${OUT}/models`, { recursive: true }); writeFileSync(`${OUT}/models/${sp.key}.bin`, z); return z.length;
}
let nShape = 0;
const shape = (P: Float32Array, col: string, line = true, at?: number[]): Shape => { const f = `tmp/${nShape++}.stl`; writeStl(`${OPT}/${f}`, P); return { url: `/_opt/${f}`, col, line, ...(at && { at }), P }; };
/** What a view shows of a value's parts. */
function shapes(vw: View, all: Part[], d: OptionSpec['base'], cut: { n: number[]; d: number } | undefined): Shape[] {
  const o = (d.options ?? {}) as Record<string, number>;
  if (vw.bed) {
    // (the biggest part as its file lies, in the middle of the print bed)
    const big = all.filter((p) => !p.lego).map((p) => ({ p, b: boxOf([p.stl]) })).sort((a, b) => Math.hypot(b.b[3] - b.b[0], b.b[4] - b.b[1]) - Math.hypot(a.b[3] - a.b[0], a.b[4] - a.b[1]))[0], X = o.printBedX, Y = o.printBedY;
    // (turned to lie on it, if it doesn't as its file has it: on a bed that isn't square the slicer turns it)
    const F = big.p.stl, spun = (deg: number) => { const c = Math.cos((deg * Math.PI) / 180), sn = Math.sin((deg * Math.PI) / 180), R = new Float32Array(F.length); for (let i = 0; i < F.length; i += 3) { R[i] = F[i] * c - F[i + 1] * sn; R[i + 1] = F[i] * sn + F[i + 1] * c; R[i + 2] = F[i + 2]; } return R; };
    let S = F, b = big.b; for (let a = 5; a < 180 && (b[3] - b[0] > X || b[4] - b[1] > Y); a += 5) { S = spun(a); b = boxOf([S]); }
    const M = S.map((v, i) => v - [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, b[2]][i % 3]);
    return [shape(cuboid([-X / 2, -Y / 2, -4], [X / 2, Y / 2, 0]), BED), shape(M, PART_COLS[1])];
  }
  const ps = all.filter((p) => !vw.pick || vw.pick.test(p.name)), tint = vw.tint ?? (ps.some((p) => p.lego) ? (p: P) => (!p.lego ? '7fa3cf' : p.lego.some((l) => l.shop) ? 'b07fe0' : '55b85c') : undefined);
  const mid = boxOf(ps.map((p) => p.positions)), out: Shape[] = [];
  ps.forEach((p, k) => {
    const b = boxOf([p.positions]), a = vw.apart ?? 0;
    const at = vw.move?.(p, k, ps) ?? [a * ((b[0] + b[3] - mid[0] - mid[3]) / 2), a * ((b[1] + b[4] - mid[1] - mid[4]) / 2) + (vw.explode ?? 0) * k, (vw.lift ?? 0) * k];
    const moved = at.some((v) => v) ? at : undefined, trim = (P: Float32Array) => (cut ? cutAt(P, cut.n, cut.d) : P);
    out.push(shape(trim(p.positions), tint?.(p, k) ?? ROLES.find(([re]) => re.test(p.name))?.[1] ?? PART_COLS[k % PART_COLS.length], true, moved));
    if (vw.supports && p.supports) out.push(shape(trim(p.supports), SUPPORT, true, moved));
  });
  if (vw.plates && o.baseplate) {
    // (the baseplates under it, their corners where the settings put them)
    const s = o.baseplate * 8, x0 = (o.baseplateX ?? 0) * 8, y0 = (o.baseplateY ?? 0) * 8, z = mid[2] - 0.5;
    for (let i = Math.floor((mid[0] - x0) / s); x0 + i * s < mid[3]; i++) for (let j = Math.floor((mid[1] - y0) / s); y0 + j * s < mid[4]; j++) out.push(shape(cuboid([x0 + i * s + 0.6, y0 + j * s + 0.6, z - 3], [x0 + (i + 1) * s - 0.6, y0 + (j + 1) * s - 0.6, z]), PLATES[Math.abs(i + j) % 2]));
  }
  return out;
}
// (the parts served by hand: files made after it started aren't in the public folder to the dev server)
const server = await createServer({ root, plugins: [{ name: 'opt', configureServer: (sv) => { sv.middlewares.use('/_opt', (q, res) => { res.end(readFileSync(`${OPT}${q.url!.split('?')[0]}`)); }); } }], server: { port: PORT, strictPort: true, watch: null }, logLevel: 'error' }); await server.listen();
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome-stable', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.log(String(e)));
// (the app's base path, if it has one, is the build's: the dev server serves from /)
await page.goto(`http://localhost:${PORT}/scripts/option-shot.html`);
await page.waitForFunction(() => document.title === 'ready', null, { timeout: 60000 });
for (const sp of SPECS) {
  if (only && !only.includes(sp.key)) continue;
  if (!process.env.MODELS) for (const f of readdirSync(OUT)) if (f.startsWith(`${sp.key}-`) && f.endsWith('.webp')) rmSync(`${OUT}/${f}`);
  const views: View[] = [sp, ...(sp.more ?? [])], bases = [...new Set(views.map((v) => v.base ?? sp.base))];
  const parts = bases.map((b, n) => sp.values.map((v) => built(sp.key, b, n, v)));
  if (process.env.LIST) sp.values.forEach((v, k) => console.log(`${sp.key}-${fileVal(v)}:`, parts[0][k].map((p) => `${p.name}${p.supports ? '+S' : ''}${p.lego ? '+L' : ''}`).join(' ')));
  for (const [n, vw] of views.entries()) {
    rmSync(`${OPT}/tmp`, { recursive: true, force: true }); mkdirSync(`${OPT}/tmp`, { recursive: true });
    const base = vw.base ?? sp.base, all = parts[bases.indexOf(base)], first = all[0].filter((p) => !vw.pick || vw.pick.test(p.name));
    const cl = vw.clip?.(first), cut = cl && { n: cl.slice(3), d: cl[0] * cl[3] + cl[1] * cl[4] + cl[2] * cl[5] };
    const sets = all.map((ps, k) => shapes(vw, ps, withValue(sp.key, base, sp.values[k]) as unknown as OptionSpec['base'], cut));
    if (n === (sp.model ?? 0)) console.log(`${sp.key} model: ${(writeModel(sp, vw, sets, first) / 1024).toFixed(0)} KB`);
    if (process.env.MODELS) continue;
    // (one camera for them all, from the most any of them takes up)
    const bx = boxOf(sets.flat().map((s) => Float32Array.from(boxOf([s.P]).map((v, i) => v + (s.at?.[i % 3] ?? 0))))), pngs: string[] = [], outs: string[] = [];
    const cfg = (s: Shape[]) => s.map(({ url, col, line, at }) => ({ url, col, line, at }));
    for (const [k, v] of sp.values.entries()) {
      const other = vw.mark ? sets[k === 0 ? 1 : 0] : undefined;
      await page.evaluate(`window.shoot(${JSON.stringify({ parts: cfg(sets[k]), ...(other && { mark: cfg(other), nearer: vw.mark === 'added', deeper: vw.mark === 'cut' }), engraved: vw.engraved, box: bx, w: W, h: H, dir: vw.cam.dir.split(',').map(Number), r: vw.cam.r, dist: vw.cam.dist, at: vw.cam.at?.(first), zs: vw.zscale, heat: vw.heat, cut })})`);
      const png = `${OPT}/shot-${k}.png`; await page.screenshot({ path: png, omitBackground: true }); pngs.push(png); outs.push(`${OUT}/${sp.key}-${fileVal(v)}${n ? `~${n + 1}` : ''}.webp`);
    }
    execFileSync('python3', ['-c', FIT, ...pngs, ...outs]);
  }
  console.log(sp.key, views.length);
}
// (the list of them, for the settings panel: each setting's values that have a picture, and what each view shows)
const index = Object.fromEntries(SPECS.map((sp) => [sp.key, { values: sp.values.map(fileVal), views: [sp, ...(sp.more ?? [])].map((v) => v.cap ?? '') }]));
writeFileSync(`${OUT}/index.json`, `${JSON.stringify(index, null, 1)}\n`);
await browser.close(); await server.close(); process.exit(0);
