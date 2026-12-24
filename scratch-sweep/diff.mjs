import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const [mode, ...a] = process.argv.slice(2), J = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {});
if (mode === 'names') { const [m, out, ...bs] = a, M = J(m), s = new Set(); for (const b of bs) { const B = J(b); for (const n in B) if (B[n].sig !== M[n]?.sig) s.add(n); } writeFileSync(out, JSON.stringify([...s])); }
else { const [variant, m, mp, ...bs] = a, M = J(m), P = J(mp); let tm = 0; for (const n in M) tm += M[n].ms ?? 0;
  for (const bf of bs) { const B = J(bf), tag = bf.replace(/.*\/|\.json/g, ''); let same = 0, tb = 0; for (const n in B) { tb += B[n].ms ?? 0; if (B[n].sig && B[n].sig === M[n]?.sig) { same++; continue; }
    const pa = P[n]?.prob ?? [P[n]?.error ?? M[n]?.error ?? '?'], pb = B[n].prob ?? [B[n].error ?? '?'], num = (s) => s.replace(/track[\d-]+/g, 'T').replace(/\d+\.\d+/g, '#');
    const ch = (B[n].pcs ?? []).filter((p) => !(M[n]?.pcs ?? []).some((q) => q[0] === p[0] && q[1] === p[1])).length;
    console.log(`SW|${variant}|${tag}|${n}|parts ${M[n]?.n}->${B[n].n} changed ${ch}|vol ${M[n]?.vol}->${B[n].vol}|ms ${M[n]?.ms}->${B[n].ms}|prob ${pa.length}->${pb.length}|${JSON.stringify(M[n]?.warn) !== JSON.stringify(B[n].warn) ? 'WARN ' + JSON.stringify((B[n].warn ?? []).filter((x) => !M[n]?.warn?.includes(x))).slice(0, 200) : ''}`);
    for (const p of pa) if (!pb.includes(p)) console.log(`SW|${variant}|${tag}|${n}|  - ${p.slice(0, 260)}`); for (const p of pb) if (!pa.includes(p)) console.log(`SW|${variant}|${tag}|${n}|  + ${p.slice(0, 260)}`); }
    console.log(`SW|${variant}|${tag}|TOTAL same ${same} of ${Object.keys(B).length} ms ${tm}->${tb}`); } }
