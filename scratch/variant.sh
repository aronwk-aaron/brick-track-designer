#!/bin/bash
# one branch against main on a sample of the templates, on the same runner
set -e; cd "$(dirname "$0")"; b=$1
get() { git fetch -q --depth=1 origin "$1"; mkdir -p "$2"; git -C .. archive FETCH_HEAD src package.json tsconfig.json | (cd "$2"; tar x); ln -s ../../node_modules "$2/node_modules"; }
get "$BASE" base; get "$b" head
split -l 5 sample.txt part.
for p in part.*; do for d in base head; do npx tsx dump.mts $d out-$d @$p < /dev/null || echo "FAILED $d $p"; done; done
npx tsx cmp.mts out-base out-head
