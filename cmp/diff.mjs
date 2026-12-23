import { readFileSync } from 'node:fs';
const rd = (f) => new Map(readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => { const o = JSON.parse(l); return [o.n, o]; }));
const a = rd('main.jsonl'), b = rd('all.jsonl'); let same = 0, parts = 0;
for (const [n, x] of a) { const y = b.get(n); const k = (o) => JSON.stringify([o?.p, o?.w, o?.i, o?.err]); if (k(x) === k(y)) { same++; parts += x.p?.length ?? 0; if (x.err) console.log('ERR both', n, x.err); } else console.log('DIFF', n, JSON.stringify({ parts: JSON.stringify(x.p) === JSON.stringify(y?.p) ? 'same' : [x.p, y?.p].map((q) => q?.map((s) => s.slice(0, 40))), w: [x.w, y?.w], i: [x.i?.length, y?.i?.length], err: [x.err, y?.err] }).slice(0, 3000)); }
console.log(`RESULT templates ${a.size}/${b.size} same ${same}, parts ${parts}`);
