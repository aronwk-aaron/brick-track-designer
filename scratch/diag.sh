#!/bin/bash
set -e; cd "$(dirname "$0")"; mkdir -p bad
git fetch -q --depth=1 origin fix/flat-folds; mkdir -p head; git -C .. archive FETCH_HEAD src package.json tsconfig.json | (cd head; tar x); ln -s ../../node_modules head/node_modules
python3 - <<'P'
import re
p='head/src/geom/kernel.ts'; s=open(p).read()
a="  let best = bad, bestOff = off(bad);"; assert a in s
s=s.replace(a,"  const T0 = performance.now(); let tries = 0;\n"+a).replace("      if (bestOff <= COPY_SLACK) {","      tries++; console.log('  try', tries, 'near', near, 'thin', thin, 'at', at[0], 'off', bestOff.toFixed(3), 'tris', q.tris.length / 3, (performance.now() - T0).toFixed(0), 'ms');\n      if (bestOff <= COPY_SLACK) {")
s=s.replace("  if (had) {","  console.log(had ? ' had' : ' MEND', mesh.tris.length / 3);\n  if (had) {")
s=s.replace("    const flatten = () =>","    console.log('   config', (performance.now() - T0).toFixed(0));\n    const flatten = () =>").replace("    if (thin) {","    console.log('   flat', (performance.now() - T0).toFixed(0));\n    if (thin) {")
open(p,'w').write(s)
P
npx tsx diag.mts "Narrow-gauge star crossing 45° over two standard tracks" "Narrow-gauge crossing 45° right over two standard tracks"
