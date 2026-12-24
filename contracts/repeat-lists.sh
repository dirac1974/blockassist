#!/usr/bin/env bash
# Temporary: the lists suite many times, each test alone, and the old suite with its bad case forced.
set -uo pipefail
bad=0
run() { yarn -s ts-mocha --exit -p ./tsconfig.json -t 1000000 "$@" > /tmp/out.txt 2>&1; }
say() { echo "$1"; [ "$2" = ok ] || { bad=1; grep -v DEBUG /tmp/out.txt | tail -40; }; }

for i in $(seq 1 20); do
  run tests/lists.spec.ts --grep "two signatures and slow changes" && say "whole suite, run $i: passed" ok || say "whole suite, run $i: FAILED" no
done
grep -oP "^    it\('\K[^']+" tests/lists.spec.ts | while read -r name; do
  if run tests/lists.spec.ts --fgrep "$name" && grep -q "1 passing" /tmp/out.txt; then echo "alone: passed: $name"; else echo "alone: FAILED: $name"; touch /tmp/alone-failed; fi
done
[ ! -f /tmp/alone-failed ] || bad=1

git fetch -q --depth 1 origin ce392704565b9d08ac29968a4f21f3c5d2342e7f
git show ce392704565b9d08ac29968a4f21f3c5d2342e7f:contracts/tests/lists.spec.ts > tests/old-lists.spec.ts
start() { python3 - "$1" <<'PY'
import sys
p='tests/old-lists.spec.ts'; s=open(p).read()
a=s.index("  before(async () => {\n")+len("  before(async () => {\n"); b=s.index("    const { riders: count }")
s=s[:a]+sys.argv[1]+"\n"+s[b:]
open(p,'w').write(s)
PY
}
start '    const d = sortedPeople(20);
    let r = sortedPeople(23, d[2]);
    while (r.indexOf(d[2]) < 5) r = sortedPeople(23, d[2]);
    await b.start({ riders: r, drivers: d });'
for i in 1 2 3 4 5; do
  if run tests/old-lists.spec.ts --grep "somebody who moves"; then say "old test, one of the movers is in both lists: passed, NOT AS EXPECTED" no
  else echo "old test, one of the movers is in both lists: fails, InvalidList $(grep -c 'Error Code: InvalidList' /tmp/out.txt)"; fi
done
start '    await b.start({ riders: sortedPeople(24), drivers: sortedPeople(20) });'
for i in $(seq 1 10); do
  run tests/old-lists.spec.ts --grep "somebody who moves" && say "old test, nobody in both lists: passed" ok || say "old test, nobody in both lists: FAILED" no
done
exit $bad
