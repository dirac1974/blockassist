#!/usr/bin/env bash
# Temporary: the jury suites with many sets of keys, one set after the other.
set -uo pipefail
export ANCHOR_PROVIDER_URL=http://127.0.0.1:8899 ANCHOR_WALLET=~/.config/solana/id.json RUST_LOG=error
bad=0
run() { yarn -s ts-mocha --exit -p ./tsconfig.json -t 1000000 "$@" > /tmp/out.txt 2>&1; }
show() { grep -v 'DEBUG\|^Program' /tmp/out.txt | sed -n '/ passing/,$p' | head -40; }
SUITES="tests/lists.spec.ts tests/draw.spec.ts tests/claims.spec.ts tests/jury.spec.ts"
for seed in $(seq 0 24); do
  sed -i "s/blockassist:test[^:]*:/blockassist:test$seed:/" tests/ride-bench.ts
  if run $SUITES --grep "jury roles" --invert; then echo "keys $seed: $(grep -oE '[0-9]+ passing' /tmp/out.txt)"; else bad=1; echo "keys $seed: FAILED"; show; fi
done
git checkout -q -- tests/ride-bench.ts

grep -oP "^ +it\('\K[^']+" tests/lists.spec.ts | while read -r name; do
  if run tests/lists.spec.ts --fgrep "$name" && grep -q "1 passing" /tmp/out.txt; then echo "alone: passed: $name"; else echo "alone: FAILED: $name"; touch /tmp/alone; fi
done
[ ! -f /tmp/alone ] || bad=1

# The faulty test of 60c27f6 must fail once its bad case is forced, and pass with the opposite one.
git fetch -q --depth 1 origin 60c27f64abe760a8db6c1b07fd407689d5a48c53
for name in jury-bench lists.spec ride-bench; do git show 60c27f64abe760a8db6c1b07fd407689d5a48c53:contracts/tests/$name.ts > tests/$name.ts; done
cp tests/jury-bench.ts /tmp/jury-bench.ts
for order in "< 0" "> 0"; do
  cp /tmp/jury-bench.ts tests/jury-bench.ts
  python3 - "$order" <<'PY'
import sys
p = 'tests/jury-bench.ts'
s = open(p).read()
old = '...keysOf(sortedPeople(join))]'
assert s.count(old) == 1
end = '0' if sys.argv[1] == '< 0' else 'keys.length - 1'
s = s.replace(old, '...Array.from({ length: join }, () => { for (;;) { const k = Keypair.generate().publicKey; if (Buffer.compare(k.toBuffer(), keys[%s].toBuffer()) %s) return k; } })]' % (end, sys.argv[1]))
open(p, 'w').write(s)
PY
  for i in 1 2 3; do
    if run tests/lists.spec.ts --grep "several drafts do not add up"; then result=passes; else result="fails: $(grep -m1 -oE 'expected TooManyChanges, but the call succeeded' /tmp/out.txt)"; fi
    echo "faulty test, newcomers $order the others: $result"
    case "$order$result" in "< 0fails: expected"*|"> 0passes") ;; *) bad=1; echo "NOT AS EXPECTED"; show ;; esac
  done
done
git checkout -q -- tests
exit $bad
