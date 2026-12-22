#!/bin/bash
# base (main) and head built template by template on the same runner, one after the other, and compared
set -e; cd "$(dirname "$0")"; k=$1; n=$2
git fetch -q --depth=1 origin "$BASE"; mkdir -p base head; git -C .. archive FETCH_HEAD src package.json tsconfig.json | (cd base; tar x)
for d in base head; do ln -s ../../node_modules $d/node_modules; done; (cd ..; cp -r src package.json tsconfig.json scratch/head/); [ -s apply.patch ] && patch -s -p1 -d head < apply.patch
npx tsx list.mts $k $n > groups.txt; cat groups.txt; i=0
while IFS= read -r g; do IFS='|' read -ra names <<< "$g"
  if ((i++ % 2)); then a=base b=head; else a=head b=base; fi
  for d in $a $b; do npx tsx dump.mts $d out-$d "${names[@]}" < /dev/null || echo "FAILED $d $g"; done
done < groups.txt
npx tsx cmp.mts out-base out-head
