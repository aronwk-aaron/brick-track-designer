#!/bin/bash
# one branch against main on a sample of the templates, on the same runner
set -e; cd "$(dirname "$0")"; b=$1
get() { git fetch -q --depth=1 origin "$1"; mkdir -p "$2"; git -C .. archive FETCH_HEAD src package.json tsconfig.json | (cd "$2"; tar x); ln -s ../../node_modules "$2/node_modules"; }
get "$BASE" base; get "$b" head
split -l 5 sample.txt part.
for p in part.*; do for d in base head; do npx tsx dump.mts $d out-$d @$p < /dev/null || echo "FAILED $d $p"; done; done
npx tsx cmp.mts out-base out-head
npx tsx where.mts out-base out-head 'Yard R40, four tracks, right' track3 | head -60
if [ "$b" = perf/ballast-underside ]; then echo 'Double-track return loop (turning left)' > l.txt; for d in base head; do npx tsx dump.mts $d out-$d @l.txt < /dev/null; done
  for t in track148-ballast track60-ballast; do npx tsx where.mts out-base out-head 'Double-track return loop (turning left)' $t | head -60; done; fi
