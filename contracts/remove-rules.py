# Temporary: removes one rule at a time and runs the tests that should notice.
import os, re, subprocess, sys

LIB, MACHINE = 'ride-core/src/lib.rs', 'ride-core/src/machine.rs'
PERSON = 'PAYOUT_AFTER_ENDED_BY_PERSON: i64 = '
RULES = [
    ('nothing removed', LIB, '', ''),
    ('paid after 24 hours again', LIB, PERSON + '259_200;', PERSON + '86_400;'),
    ('paid a second early', LIB, PERSON + '259_200;', PERSON + '259_199;'),
    ('paid a second late', LIB, PERSON + '259_200;', PERSON + '259_201;'),
    ('the clock pays at any time', MACHINE, 'Some(deadline) if now >= deadline => Ok(', 'Some(deadline) => Ok('),
    ('people act after the deadline', MACHINE, 'if self.timed_out(now) {', 'if false {'),
]
ANSI = re.compile(r'\x1b\[[0-9;]*m')
BANKRUN = 'timeout 900 yarn -s ts-mocha --exit -p ./tsconfig.json -t 1000000 tests/rides.spec.ts'
env = dict(os.environ, ANCHOR_PROVIDER_URL='http://127.0.0.1:8899', ANCHOR_WALLET=os.path.expanduser('~/.config/solana/id.json'), RUST_LOG='error')


def run(cmd):
    r = subprocess.run(cmd, shell=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace', env=env)
    return r.returncode, ANSI.sub('', r.stdout)


wrong = 0
for name, path, old, new in RULES[int(sys.argv[1])::int(sys.argv[2])]:
    source = open(path).read()
    assert old == '' or source.count(old) == 1, (name, source.count(old))
    open(path, 'w').write(source.replace(old, new) if old else source)
    code, out = run('anchor build --no-idl -p rides')
    if code:
        print(f'##### {name}: BUILD FAILED\n' + out[-3000:], flush=True)
        wrong += 1
    else:
        results = [('rust', *run('cargo test -p ride-core --locked --no-fail-fast')), ('bankrun', *run(BANKRUN))]
        for suite, c, text in results:
            lines = [l[:180] for l in text.split('\n') if re.search(r'^\s+\d+\) |passing|failing|\.\.\. FAILED|^test result: FAILED', l)]
            print(f'##### {name}: {suite} {"passed" if c == 0 else "FAILED"}\n    ' + '\n    '.join(lines[:30]), flush=True)
            if (c != 0) != bool(old):
                wrong += 1
                print('  !!!!! NOT AS EXPECTED', flush=True)
    open(path, 'w').write(source)
sys.exit(1 if wrong else 0)
