#!/bin/bash
set -e; cd "$(dirname "$0")"; k=$1; n=$2; mkdir -p head; (cd ..; cp -r src package.json tsconfig.json scratch/head/); ln -s ../../node_modules head/node_modules; python3 patch.py head
npx tsx list.mts $k $n > groups.txt
while IFS= read -r g; do npx tsx loss.mts head "$g" < /dev/null || echo "FAILED $g"; done < groups.txt
