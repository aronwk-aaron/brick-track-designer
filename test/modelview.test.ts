// The settings' pictures and models: every one the list says is there, and every model file reads back as parts.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { meshOf, readModel } from '../src/app/modelview';
import { SPECS } from '../scripts/option-specs';

const dir = new URL('../public/options/', import.meta.url).pathname;
const index = JSON.parse(readFileSync(`${dir}index.json`, 'utf8')) as Record<string, { values: string[]; views: string[] }>;

describe('the settings\' pictures', () => {
  it('each value of each setting has every view of it, as the examples list them', () => {
    expect(Object.keys(index)).toEqual(SPECS.map((s) => s.key));
    const missing = SPECS.flatMap((s) => {
      const e = index[s.key], views = [s, ...(s.more ?? [])];
      expect(e.values, s.key).toEqual(s.values.map((v) => (String(v) === '' ? 'none' : String(v))));
      expect(e.views, s.key).toEqual(views.map((v) => v.cap ?? ''));
      return e.values.flatMap((v) => views.map((_, k) => `${s.key}-${v}${k ? `~${k + 1}` : ''}.webp`)).filter((f) => !existsSync(dir + f));
    });
    expect(missing).toEqual([]);
  });
  it('further views say what they show', () => {
    expect(SPECS.flatMap((s) => (s.more ?? []).filter((v) => !v.cap).map(() => s.key))).toEqual([]);
  });
});

describe('the settings\' models', () => {
  it('each has parts for every value, their corners and triangles whole, and isn\'t big to fetch', { timeout: 60000 }, () => {
    for (const s of SPECS) {
      const f = `${dir}models/${s.key}.bin`, z = gunzipSync(readFileSync(f));
      const { head, data } = readModel(z.buffer.slice(z.byteOffset, z.byteOffset + z.byteLength) as ArrayBuffer);
      expect(Object.keys(head.values).sort(), s.key).toEqual([...index[s.key].values].sort());
      for (const [v, parts] of Object.entries(head.values)) expect(parts.length, `${s.key} = ${v}`).toBeGreaterThan(0);
      for (const m of head.meshes) {
        const { pos, idx } = meshOf(m, data);
        expect(pos.length).toBe(m.n * 3); expect(idx.length).toBe(m.t * 3);
        let top = 0; for (const i of idx) if (i > top) top = i;
        expect(top, s.key).toBeLessThan(m.n);
      }
      expect(statSync(f).size, s.key).toBeLessThan(1.5e6);
    }
  });
});
