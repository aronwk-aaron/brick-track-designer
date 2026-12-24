import { readFileSync } from 'node:fs';
const [a, b, tag] = process.argv.slice(2).map((f, i) => (i < 2 ? JSON.parse(readFileSync(f, 'utf8')) : f));
let same = 0; for (const n of new Set([...Object.keys(a), ...Object.keys(b)])) {
  if (JSON.stringify(a[n]) === JSON.stringify(b[n])) { same++; continue; }
  const p = (x) => new Map((x?.pieces ?? []).map((q) => [q[0], JSON.stringify(q)])), A = p(a[n]), B = p(b[n]);
  console.log(`SWEEP ${tag} DIFF ${n}: gone ${[...A.keys()].filter((k) => !B.has(k)).join(',')} | new ${[...B.keys()].filter((k) => !A.has(k)).join(',')} | changed ${[...A.keys()].filter((k) => B.has(k) && A.get(k) !== B.get(k)).join(',')} | ${a[n]?.n}->${b[n]?.n} vol ${a[n]?.volume}->${b[n]?.volume} | ${JSON.stringify(a[n]?.warnings)} -> ${JSON.stringify(b[n]?.warnings)} ${a[n]?.error ?? ''} ${b[n]?.error ?? ''}`);
}
console.log(`SWEEP ${tag} same ${same} errors ${Object.values(b).filter((x) => x.error).length}`);
