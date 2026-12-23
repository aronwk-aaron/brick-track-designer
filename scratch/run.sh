#!/bin/bash
set -e; cd "$(dirname "$0")"; k=$1; n=$2
get() { git fetch -q --depth=1 origin "$1"; mkdir -p "$2"; git -C .. archive FETCH_HEAD src package.json tsconfig.json | (cd "$2"; tar x); ln -s ../../node_modules "$2/node_modules"; }
get "$BASE" base; get fix/flat-folds head
python3 - <<'P' # patchbase
p='base/src/geom/kernel.ts'; s=open(p).read(); a="  // (its supports with it, flat too; supports false: the part alone)\n"; assert a in s
s=s.replace(a,"  { const sm = m as any, so = out as any; if (Math.abs(sm.volume() - so.volume()) > 0.2 || Math.abs(sm.surfaceArea() - so.surfaceArea()) > 0.5) (globalThis as any).LOSS?.(sm, so); }\n"+a); open(p,'w').write(s)
P
npx tsx list.mts $k $n > groups.txt
while IFS= read -r g; do IFS='|' read -ra names <<< "$g"; for d in base head; do npx tsx dump.mts $d out-$d "${names[@]}" < /dev/null || echo "FAILED $d $g"; done; done < groups.txt
npx tsx after.mts out-base out-head
mkdir -p keep; for d in base head; do for t in Single_pass_through_crossover_R40_left Double_pass_through_crossover_R40_left Yard_R40_four_tracks_right Yard_R148_four_tracks_right Yard_R56_ T_junction_R40_and_R56 Narrow_gauge_rhombus_crossing_45_right_over_two_standard_tracks Banked_curve Wide_switched_triple_parallel_curve_section; do for x in json bin; do [ -f out-$d/$t.$x ] && cp out-$d/$t.$x keep/$d--$t.$x || true; done; done; done
