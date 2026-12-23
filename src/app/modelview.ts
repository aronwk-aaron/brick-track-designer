// The settings' example models (public/options/models/<key>.bin, made by scripts/option-pictures.mts): each choice's parts,
// simplified, to turn round in 3D, one choice or two side by side turned together.
//
// The file, gzipped: a little-endian uint32, the length of the JSON that follows (padded to a multiple of 4), then the
// meshes' numbers. Each mesh once, however many choices have it: its corners as uint16 across its own box, its triangles
// as uint16 or uint32 indices, each the step from the one before.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export interface ModelMesh { /** where its corners and its triangles' indices start, bytes past the JSON; how many of each */ v: number; n: number; i: number; t: number; /** the indices are uint32 */ wide?: true; min: number[]; size: number[] }
export interface ModelPart { mesh: number; color: string; /** how far it moves as the parts are pulled apart, mm */ at?: number[]; /** lit by height instead of its own colour (the file's heat) */ heat?: true }
export interface ModelFile { meshes: ModelMesh[]; values: Record<string, ModelPart[]>; /** pulled apart to start with (0 to 1) */ apart: number; /** seen from here first */ dir: number[]; heat?: [number, number] }

/** A model file's bytes, unzipped, as its JSON and the numbers after it. */
export function readModel(buf: ArrayBuffer): { head: ModelFile; data: ArrayBuffer } {
  const n = new DataView(buf).getUint32(0, true);
  return { head: JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)).trimEnd()) as ModelFile, data: buf.slice(4 + n) };
}
/** One of its meshes, as the corners' places and the triangles' indices. */
export function meshOf(m: ModelMesh, data: ArrayBuffer): { pos: Float32Array; idx: Uint32Array } {
  const q = new Uint16Array(data, m.v, m.n * 3), pos = Float32Array.from(q, (v, k) => m.min[k % 3] + (v / 65535) * m.size[k % 3]);
  // (each index is kept as its step from the one before, going round at the top)
  const step = m.wide ? new Uint32Array(data, m.i, m.t * 3) : new Uint16Array(data, m.i, m.t * 3), idx = new Uint32Array(step.length);
  for (let i = 0, at = 0; i < step.length; i++) { at = m.wide ? (at + step[i]) >>> 0 : (at + step[i]) & 65535; idx[i] = at; }
  return { pos, idx };
}

type Loaded = { head: ModelFile; geos: { geo: THREE.BufferGeometry; edges: THREE.EdgesGeometry }[] };
const loaded = new Map<string, Promise<Loaded>>();
const load = (url: string) => {
  let p = loaded.get(url);
  if (!p) {
    p = (async () => {
      const r = await fetch(url); if (!r.ok || !r.body) throw new Error(`${r.status}`);
      const { head, data } = readModel(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
      return { head, geos: head.meshes.map((m) => {
        const { pos, idx } = meshOf(m, data), geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setIndex(new THREE.BufferAttribute(idx, 1));
        return { geo, edges: new THREE.EdgesGeometry(geo, 28) };
      }) };
    })();
    loaded.set(url, p); p.catch(() => loaded.delete(url));
  }
  return p;
};

/** The view of one choice's model, or two beside each other, in a box; one at a time, made as it's first opened. */
export class ModelView {
  private r = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  private cam = new THREE.PerspectiveCamera(32, 1, 1, 10000);
  private controls: OrbitControls;
  private scenes: { sc: THREE.Scene; parts: { o: THREE.Group; at: number[] }[] }[] = [];
  private ask = 0; private seen = ''; private due = false;
  private size = new ResizeObserver(() => this.draw());
  constructor(private box: HTMLElement) {
    this.r.setPixelRatio(Math.min(2, devicePixelRatio)); this.r.autoClear = false; this.r.setClearColor(0, 0); box.append(this.r.domElement);
    this.cam.up.set(0, 0, 1); this.controls = new OrbitControls(this.cam, this.r.domElement); this.controls.addEventListener('change', () => this.draw());
    this.size.observe(box);
  }
  /** Show these values' models (one, or two to compare). Resolves to whether their parts can be pulled apart, and how far they are at first. */
  async show(url: string, values: string[]): Promise<{ apart: number | undefined }> {
    const ask = ++this.ask, { head, geos } = await load(url);
    if (ask !== this.ask) return { apart: undefined };
    this.clear();
    const all = new THREE.Box3();
    for (const v of values) {
      const sc = new THREE.Scene(); sc.add(new THREE.HemisphereLight(0xffffff, 0xa0a5b0, 2)); const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(-1, -2, 3); const low = new THREE.DirectionalLight(0xffffff, 0.8); low.position.set(1, 1, -3); sc.add(sun, low);
      const parts = (head.values[v] ?? []).map((p) => {
        const { geo, edges } = geos[p.mesh], o = new THREE.Group();
        if (p.heat && head.heat && !geo.getAttribute('color')) {
          const P = geo.getAttribute('position'), C = new Float32Array(P.count * 3), c = new THREE.Color(), [lo, hi] = head.heat;
          for (let i = 0; i < P.count; i++) { const t = (P.getZ(i) - lo) / (hi - lo); if (t > 0) c.setHSL(0.6 - 0.6 * Math.min(1, t), 0.75, 0.5); else c.set(`#${p.color}`); c.toArray(C, i * 3); }
          geo.setAttribute('color', new THREE.BufferAttribute(C, 3));
        }
        o.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: p.heat ? 0xffffff : `#${p.color}`, vertexColors: !!p.heat, roughness: 0.7, flatShading: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })),
          new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0x20262e, transparent: true, opacity: 0.45 })));
        geo.computeBoundingBox(); all.union(geo.boundingBox!.clone()); if (p.at) all.union(geo.boundingBox!.clone().translate(new THREE.Vector3(...p.at)));
        sc.add(o); return { o, at: p.at ?? [0, 0, 0] };
      });
      this.scenes.push({ sc, parts });
    }
    this.pull(head.apart);
    // (another setting's model: looked at from where its picture is; else left as it was turned)
    if (this.seen !== url && !all.isEmpty()) {
      this.seen = url; const c = all.getCenter(new THREE.Vector3()), far = all.getSize(new THREE.Vector3()).length() * 1.6;
      this.controls.target.copy(c); this.cam.near = far / 200; this.cam.far = far * 8; this.cam.position.copy(c).add(new THREE.Vector3(...head.dir).normalize().multiplyScalar(far)); this.controls.update();
    }
    this.draw();
    return { apart: Object.values(head.values).some((ps) => ps.some((p) => p.at)) ? head.apart : undefined };
  }
  /** Parts pulled apart, from 0 (together) to 1. */
  pull(f: number) { for (const { parts } of this.scenes) for (const { o, at } of parts) o.position.set(at[0] * f, at[1] * f, at[2] * f); this.draw(); }
  /** Let go of what's shown (the dialog shut). */
  clear() { for (const { sc } of this.scenes) sc.traverse((o) => { ((o as THREE.Mesh).material as THREE.Material | undefined)?.dispose(); }); this.scenes = []; }
  private draw() { if (this.due) return; this.due = true; requestAnimationFrame(() => { this.due = false; this.paint(); }); }
  private paint() {
    const W = this.box.clientWidth, H = this.box.clientHeight, n = this.scenes.length; if (!W || !H || !n) return;
    // (two: beside each other, or one over the other where the box is taller than wide)
    const over = n > 1 && H > W, w = over ? W : W / n, h = over ? H / n : H;
    this.r.setSize(W, H, false); this.r.setScissorTest(false); this.r.clear(); this.r.setScissorTest(true); this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    this.scenes.forEach(({ sc }, k) => { const x = over ? 0 : k * w, y = over ? H - (k + 1) * h : 0; this.r.setViewport(x, y, w, h); this.r.setScissor(x, y, w, h); this.r.render(sc, this.cam); });
  }
}
