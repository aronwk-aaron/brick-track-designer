#!/bin/bash
set -e; cd "$(dirname "$0")"; k=$1; n=$2
get() { git fetch -q --depth=1 origin "$1"; mkdir -p "$2"; git -C .. archive FETCH_HEAD src package.json tsconfig.json | (cd "$2"; tar x); ln -s ../../node_modules "$2/node_modules"; }
get "$BASE" base; get fix/flat-folds head
npx tsx list.mts $k $n > groups.txt
while IFS= read -r g; do IFS='|' read -ra names <<< "$g"; for d in base head; do npx tsx dump.mts $d out-$d "${names[@]}" < /dev/null || echo "FAILED $d $g"; done; done < groups.txt
npx tsx after.mts out-base out-head
