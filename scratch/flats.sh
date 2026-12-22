#!/bin/bash
# main's own build: every flat copy (kernel.ts flat) that isn't the size of what it's a copy of
set -e; cd "$(dirname "$0")"; k=$1; n=$2
git fetch -q --depth=1 origin "$BASE"; mkdir -p base; git -C .. archive FETCH_HEAD src package.json tsconfig.json | (cd base; tar x); ln -s ../../node_modules base/node_modules
python3 - <<'P'
p='base/src/geom/kernel.ts'; s=open(p).read(); a="  // (its supports with it, flat too; supports false: the part alone)\n"; assert a in s
s=s.replace(a,"  { const v0 = (m as any).volume(), v1 = (out as any).volume(); if (Math.abs(v0 - v1) > 1) console.log('FLAT', (v1 - v0).toFixed(2), 'of', v0.toFixed(0)); }\n"+a); open(p,'w').write(s)
P
npx tsx list.mts $k $n > groups.txt
while IFS= read -r g; do IFS='|' read -ra names <<< "$g"; npx tsx dump.mts base out "${names[@]}" < /dev/null || echo FAILED; done < groups.txt
