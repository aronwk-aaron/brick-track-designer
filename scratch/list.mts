// the templates of a shard, in groups of about 40 s, a line each group (names split by |)
import { readFileSync } from 'node:fs'; import { TEMPLATES } from '../src/app/design';
const [k, n] = process.argv.slice(2).map(Number), w = JSON.parse(readFileSync(new URL('./weights.json', import.meta.url), 'utf8'));
const load = Array(n).fill(0), sh: string[][] = load.map(() => []), wt = (t: string) => w[t] ?? 5;
for (const t of Object.keys(TEMPLATES).sort((a, b) => wt(b) - wt(a))) { const i = load.indexOf(Math.min(...load)); load[i] += wt(t); sh[i].push(t); }
let g: string[] = [], s = 0; const flush = () => { if (g.length) console.log(g.join('|')); g = []; s = 0; };
for (const t of sh[k - 1]) { g.push(t); s += wt(t); if (s > 40) flush(); } flush();
