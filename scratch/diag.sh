#!/bin/bash
set -e; cd "$(dirname "$0")"; mkdir -p bad
get() { git fetch -q --depth=1 origin "$1"; mkdir -p "$2"; git -C .. archive FETCH_HEAD src package.json tsconfig.json | (cd "$2"; tar x); ln -s ../../node_modules "$2/node_modules"; }
get fix/flat-folds head
python3 - <<'P'
p='head/src/geom/kernel.ts'; s=open(p).read()
a="  copyCheck?.push(out.volume() - v0);\n"; assert a in s
s=s.replace(a,a+"  if (off(out) > 0.5) (globalThis as any).BAD?.(g, out.volume() - v0);\n"); open(p,'w').write(s)
p='head/src/geom/underside.ts'; s=open(p).read()
a="  const bb = roof.bounds();\n"; assert a in s
s=s.replace(a,"  { const q = [roof.area(), mid.area(), open.area(), grown.area(), rim.area()]; if (rim.area() < 0.98 * open.area()) console.log('RIM', q.map((x) => x.toFixed(2)).join(' ')); }\n"+a,1); open(p,'w').write(s)
P
npx tsx diag.mts "Single pass-through crossover R40, left" "Narrow-gauge crossing 45° right over two standard tracks" "Double pass-through crossover R40, right" "Yard R40, four tracks, right" "Yard R148, four tracks, right" "Double pass-through crossover R40, left" "Narrow-gauge rhombus crossing 45° right over two standard tracks" "Banked curve"
