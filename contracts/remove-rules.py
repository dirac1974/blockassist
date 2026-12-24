# Temporary: removes one rule at a time and runs the tests that should notice.
import os, re, subprocess, sys, time

J = 'programs/jury/src/'
LIB, POOLS, PANEL, CLAIMS = J + 'lib.rs', J + 'pools.rs', J + 'panel.rs', J + 'claims.rs'
DRAND, DRAW = 'drand/src/lib.rs', 'ride-core/src/draw.rs'
SIGNED = ', has_one = operator @ JuryError::Unauthorized)]\n    pub config: Account<\'info, JuryConfig>,\n    #[account(\n        '
OPEN = ")]\n    pub config: Account<'info, JuryConfig>,\n    #[account(\n        "
OPEN_DRAFT = 'constraint = pool.content == NOT_SUBMITTED @ JuryError::PoolSubmitted,\n    '
DRAFT = 'mut,\n        seeds = [POOL_SEED, &pool.epoch.to_le_bytes()],\n        bump = pool.bump,\n        ' + OPEN_DRAFT
FOLLOWS = 'pool.follows(previous.map(|p| &**p))?;'
SEPARATE = 'config.check_approver_is_separate()?;'
PARTIES = '[ride.rider, ride.driver, ride.payer]'
NOBODY = 'Pubkey::default()'
B, S, V, I = 'bankrun', 'sdk', 'validator', 'integration'


def without(party):
    return PARTIES.replace(party, NOBODY)


RULES = [
    ('nothing removed', I, LIB, '', ''),
    ('no event', I, LIB, 'let submitted = pools::submit_pool(&mut ctx, eligibility)?;\n        emit_cpi!(submitted);', 'pools::submit_pool(&mut ctx, eligibility)?;'),
    ('epoch wrong', I, POOLS, 'Ok(PoolSubmitted {\n        epoch: pool.epoch,', 'Ok(PoolSubmitted {\n        epoch: pool.epoch + 1,'),
    ('counts wrong', I, POOLS, 'riders: pool.riders,\n        drivers: pool.drivers,\n        operator', 'riders: pool.riders,\n        drivers: pool.kept_drivers,\n        operator'),
    ('riders wrong', I, POOLS, 'riders: pool.riders,\n        drivers: pool.drivers,\n        operator', 'riders: pool.kept_riders,\n        drivers: pool.drivers,\n        operator'),
    ('operator wrong', I, POOLS, 'operator: pool.operator,\n        content: pool.content,', 'operator: pool.payer,\n        content: pool.content,'),
    ('content wrong', I, POOLS, 'operator: pool.operator,\n        content: pool.content,', 'operator: pool.operator,\n        content: pool.eligibility,'),
]
ANSI = re.compile(r'\x1b\[[0-9;]*m')


def run(cmd, **kw):
    r = subprocess.run(cmd, shell=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace', **kw)
    return r.returncode, ANSI.sub('', r.stdout)


def failures(out):
    lines = [l for l in out.split('\n') if not re.search(r'DEBUG|INFO ', l)]
    start = next((i for i, l in enumerate(lines) if re.search(r'\d+ passing|FAIL |Tests  |^failures:', l)), max(0, len(lines) - 30))
    return '\n'.join('    ' + l[:180] for l in lines[start:start + 40] if l.strip())


BANKRUN = 'timeout 900 yarn -s ts-mocha --exit -p ./tsconfig.json -t 1000000 tests/draw.spec.ts tests/jury.spec.ts tests/claims.spec.ts tests/lists.spec.ts --grep "jury roles" --invert'
ON_VALIDATOR = 'timeout 900 yarn -s ts-mocha --exit -p ./tsconfig.json -t 1000000 tests/admin.spec.ts tests/jury.spec.ts --grep "jury roles|jury: "'
PROGRAMS = 'escrow marketplace collateral dispute registry rides jury'.split()
env = dict(os.environ, ANCHOR_PROVIDER_URL='http://127.0.0.1:8899', ANCHOR_WALLET=os.path.expanduser('~/.config/solana/id.json'), RUST_LOG='error')


def validator():
    toml = open('Anchor.toml').read().split('[programs.localnet]')[1]
    wallet = subprocess.check_output(['solana', 'address'], text=True).strip()
    flags = []
    for p in PROGRAMS:
        flags += ['--upgradeable-program', re.search(rf'^{p} = "(\w+)"', toml, re.M).group(1), f'target/deploy/{p}.so', wallet]
    subprocess.Popen(['solana-test-validator', '--reset', '--quiet', '--ledger', '/tmp/rules-ledger', *flags], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(90):
        if subprocess.run('solana cluster-version --url http://127.0.0.1:8899', shell=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0:
            time.sleep(3)
            return
        time.sleep(1)
    raise SystemExit('no validator')


SDK_ENV = dict(env, BLOCKASSIST_PROGRAMS=os.path.abspath('target/deploy'))

shard, shards = int(sys.argv[1]), int(sys.argv[2])
if len(sys.argv) > 3:  # only check that every rule is still there
    for name, _, path, old, new in RULES:
        n = open(path, newline='').read().replace('\r\n', '\n').count(old) if old else 1
        if n != 1:
            print(n, name)
    print(len(RULES), 'rules')
    sys.exit()
wrong = 0
for name, suite, path, old, new in RULES[shard::shards]:
    source = open(path).read()
    assert old == '' or source.count(old) == 1, (name, source.count(old))
    open(path, 'w').write(source.replace(old, new) if old else source)
    try:
        code, out = run('anchor build --no-idl -p jury')
        if code:
            print(f'##### {name}: BUILD FAILED\n' + out[-3000:], flush=True)
            wrong += 1
            continue
        if suite == S:
            code, out = run('npx vitest run test/draw-validator.spec.ts', cwd='../sdk', env=SDK_ENV)
            run('pkill -f solana-test-validator')
            results = [('sdk', code, out)]
        elif suite in (V, I):
            validator()
            if suite == V:
                code, out = run(ON_VALIDATOR, env=env)
            else:
                code, out = run('npx vitest run test/integration.spec.ts', cwd='../sdk', env=dict(env, BLOCKASSIST_RPC_URL='http://127.0.0.1:8899'))
            run('pkill -f solana-test-validator; sleep 2')
            results = [(suite, code, out)]
        else:
            results = [('unit', *run('cargo test -p jury -p drand -p ride-core --locked')), ('bankrun', *run(BANKRUN, env=env))]
        print(f'##### {name}: ' + ', '.join(f'{s} {"passed" if c == 0 else "FAILED"}' for s, c, _ in results), flush=True)
        for s, c, out in results:
            if c or not old:
                print(f'  {s}\n{failures(out)}', flush=True)
        noticed = any(c for _, c, _ in results)
        if noticed != bool(old):
            wrong += 1
            print('  !!!!! NOT AS EXPECTED', flush=True)
    finally:
        open(path, 'w').write(source)
sys.exit(1 if wrong else 0)
