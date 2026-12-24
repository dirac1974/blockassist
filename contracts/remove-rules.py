# Temporary: removes one rule of the draw at a time and runs the tests that should notice.
import os, re, subprocess, sys

J = 'programs/jury/src/'
LIB, POOLS, PANEL, CLAIMS = J + 'lib.rs', J + 'pools.rs', J + 'panel.rs', J + 'claims.rs'
DRAND, DRAW = 'drand/src/lib.rs', 'ride-core/src/draw.rs'
SIGNED = ', has_one = operator @ JuryError::Unauthorized)]\n    pub config: Account<\'info, JuryConfig>,\n    #[account(\n        '
OPEN = ")]\n    pub config: Account<'info, JuryConfig>,\n    #[account(\n        "
POSTED = 'constraint = pool.posted_at == 0 @ JuryError::PoolPosted,\n    '
PARTIES = '[ride.rider, ride.driver, ride.payer, config.admin, config.operator]'
NOBODY = 'Pubkey::default()'
B, S = 'bankrun', 'sdk'


def without(party):
    return PARTIES.replace(party, NOBODY)


RULES = [
    ('nothing removed', B, CLAIMS, '', ''),
    ('nothing removed (sdk)', S, CLAIMS, '', ''),
    ('claims count after the dispute ended', B, CLAIMS, 'require!(ended || passed_over,', 'let _ = ended;\n        require!(passed_over,'),
    ('live claims can be released', B, CLAIMS, 'require!(ended || passed_over, JuryError::NothingToRelease);', 'let _ = (ended, passed_over);'),
    ('claims without a seat stay', B, CLAIMS, 'require!(ended || passed_over,', 'let _ = passed_over;\n        require!(ended,'),
    ('any ride can be named', B, PANEL, 'require_keys_eq!(ride.key(), self.ride, JuryError::RideNotWaiting);', ''),
    ('a closed panel keeps its claims', B, CLAIMS, 'if *account.owner == crate::ID {', 'require!(*account.owner == crate::ID, JuryError::NothingToRelease);\n    {'),
    ('a later dispute at the address keeps old claims', B, PANEL, ' && ride.disputed_at == self.disputed_at', ''),
    ('a claim is released twice', B, CLAIMS, '*entry = Claim::default();', 'let _ = entry;'),
    ('a free entry counts as a claim', B, CLAIMS, 'require_keys_neq!(panel, Pubkey::default(), JuryError::NothingToRelease);', ''),
    ('the admin and operator are barred from the draw', B, PANEL, 'let parties = [ride.rider, ride.driver, ride.payer];', 'let parties = [ride.rider, ride.driver, ride.payer, self.config.admin, self.config.operator];'),
    ('no margin before the first draw', B, '../contracts/ride-core/src/draw.rs', 'clocks::AGREE_WINDOW + CLOCK_MARGIN', 'clocks::AGREE_WINDOW'),
    ('no margin before the redraw', B, '../contracts/ride-core/src/draw.rs', 'REDRAW_AFTER: i64 = CLOCK_MARGIN', 'REDRAW_AFTER: i64 = 10 * 60'),
    ('a panel at work can be closed', B, LIB, 'require!(!panel.is_awaited_by(&ctx.accounts.ride)?, JuryError::StillVoting);', ''),
    ('sdk releases live claims', S, '../sdk/src/flows.ts', 'if (awaited && !passedOver(panel, p.reviewer, now)) continue;', ''),
    ('sdk keeps claims of ended disputes', S, '../sdk/src/flows.ts', "const awaited = !!panel && ride?.status === RideStatus.Panel && ride.disputedAt === panel.disputedAt;", 'const awaited = !!panel;'),
    ('sdk keeps claims of closed panels', S, '../sdk/src/flows.ts', 'if (awaited && !passedOver(panel, p.reviewer, now)) continue;', 'if (!panel || (awaited && !passedOver(panel, p.reviewer, now))) continue;'),
    ('sdk keeps claims without a seat', S, '../sdk/src/flows.ts', 'if (awaited && !passedOver(panel, p.reviewer, now)) continue;', 'if (awaited) continue;'),
]
ANSI = re.compile(r'\x1b\[[0-9;]*m')


def run(cmd, **kw):
    r = subprocess.run(cmd, shell=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace', **kw)
    return r.returncode, ANSI.sub('', r.stdout)


def failures(out):
    lines = [l for l in out.split('\n') if not re.search(r'DEBUG|INFO ', l)]
    start = next((i for i, l in enumerate(lines) if re.search(r'\d+ passing|FAIL |Tests  |^failures:', l)), max(0, len(lines) - 30))
    return '\n'.join('    ' + l[:180] for l in lines[start:start + 40] if l.strip())


BANKRUN = 'timeout 900 yarn -s ts-mocha --exit -p ./tsconfig.json -t 1000000 tests/draw.spec.ts tests/jury.spec.ts tests/claims.spec.ts --grep "jury operator" --invert'
env = dict(os.environ, ANCHOR_PROVIDER_URL='http://127.0.0.1:8899', ANCHOR_WALLET=os.path.expanduser('~/.config/solana/id.json'), RUST_LOG='error')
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
