# Temporary: removes one rule of the jury program at a time and runs the tests that should notice.
import os, re, subprocess, sys, time

LIB, SEATS = 'programs/jury/src/lib.rs', None
CLEAR_ADMIN = 'config.admin = config.pending_admin;\n        config.pending_admin = Pubkey::default();'
CLEAR_OPERATOR = 'config.operator = config.pending_operator;\n        config.pending_operator = Pubkey::default();'
AT = 'disputed_at: panel.disputed_at'
A, S = 'anchor', 'sdk'
RULES = [
    ('nothing removed (anchor)', A, '', ''),
    ("ride's payer may sit on the panel", A, 'ride.driver, ride.payer, self.payer', 'ride.driver, self.payer'),
    ('panel payer may sit on the panel', A, 'ride.payer, self.payer,', 'ride.payer,'),
    ('pending_admin not cleared', A, CLEAR_ADMIN, 'config.admin = config.pending_admin;'),
    ('admin proposal cannot be cancelled', A, 'ctx.accounts.config.pending_admin = new_admin;', 'if new_admin != Pubkey::default() { ctx.accounts.config.pending_admin = new_admin; }'),
    ('pending_operator not cleared', A, CLEAR_OPERATOR, 'config.operator = config.pending_operator;'),
    ('operator proposal cannot be cancelled', A, 'ctx.accounts.config.pending_operator = new_operator;', 'if new_operator != Pubkey::default() { ctx.accounts.config.pending_operator = new_operator; }'),
    ('anybody can accept the operator role', A, 'constraint = config.pending_operator == new_operator.key() @ JuryError::Unauthorized,', ''),
    ('operator change in one step', A, 'ctx.accounts.config.pending_operator = new_operator;', 'ctx.accounts.config.operator = new_operator;'),
    ('operator may vote', A, '![config.operator, config.admin].contains(&reviewer)', '![config.admin].contains(&reviewer)'),
    ('config: upgrade authority not checked', A, 'constraint = program_data.upgrade_authority_address == Some(authority.key())', 'constraint = program_data.upgrade_authority_address.is_some()'),
    ('config: foreign program data accepted', A, 'constraint = program.programdata_address()? == Some(program_data.key())', 'constraint = program.programdata_address()?.is_some()'),
    ('config: default admin accepted', A, 'require_keys_neq!(admin, Pubkey::default(), JuryError::InvalidKey);', ''),
    ('config: default operator accepted', A, 'require_keys_neq!(operator, Pubkey::default(), JuryError::InvalidKey);', ''),
    ('event AdminProposed: admin wrong', A, 'AdminProposed { admin: ctx.accounts.admin.key()', 'AdminProposed { admin: Pubkey::default()'),
    ('event AdminChanged: previous wrong', A, 'let previous = config.admin;', 'let previous = Pubkey::default();'),
    ('event OperatorProposed: admin wrong', A, 'OperatorProposed { admin: ctx.accounts.admin.key()', 'OperatorProposed { admin: Pubkey::default()'),
    ('event OperatorChanged: previous wrong', A, 'let previous = config.operator;', 'let previous = Pubkey::default();'),
    ('nothing removed (sdk)', S, '', ''),
    ('event PanelOpened: dispute wrong', S, 'disputed_at: self.disputed_at,', 'disputed_at: 0,'),
    ('event VoteSealed: dispute wrong', S, 'VoteSealed { ride: panel.ride, ' + AT, 'VoteSealed { ride: panel.ride, disputed_at: 0'),
    ('event VoteOpened: dispute wrong', S, 'VoteOpened { ride: panel.ride, ' + AT, 'VoteOpened { ride: panel.ride, disputed_at: 0'),
    ('event PanelDecided: dispute wrong', S, AT + ',\n            round', 'disputed_at: 0,\n            round'),
    ('event PanelClosed: dispute wrong', S, 'PanelClosed { ride: panel.ride, ' + AT, 'PanelClosed { ride: panel.ride, disputed_at: 0'),
]
ANSI = re.compile(r'\x1b\[[0-9;]*m')


def run(cmd, **kw):
    r = subprocess.run(cmd, shell=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace', **kw)
    return r.returncode, ANSI.sub('', r.stdout)


def sdk_test():
    run('pkill -f solana-test-validator')
    time.sleep(2)
    authority = run('solana address')[1].strip()
    toml = open('Anchor.toml').read()
    ids = re.findall(r'^(\w+) = "(k\w+)"', toml, re.M)
    args = ' '.join(f'--upgradeable-program {i} target/deploy/{p}.so {authority}' for p, i in ids)
    subprocess.Popen(f'solana-test-validator --reset --quiet --ledger /tmp/l {args} > /tmp/v.out 2>&1', shell=True)
    for _ in range(90):
        if run('solana cluster-version --url http://127.0.0.1:8899')[0] == 0:
            break
        time.sleep(1)
    env = dict(os.environ, BLOCKASSIST_RPC_URL='http://127.0.0.1:8899', ANCHOR_WALLET=os.path.expanduser('~/.config/solana/id.json'))
    out = run('npx vitest run test/integration.spec.ts -t "five neighbors"', cwd='../sdk', env=env)
    run('pkill -f solana-test-validator')
    return out


toml = open('Anchor.toml').read()
open('Anchor.toml', 'w').write(toml.replace('tests/**/*.spec.ts', 'tests/admin.spec.ts tests/jury.spec.ts'))
source = open(LIB).read()
wrong = 0
for name, suite, old, new in RULES[int(sys.argv[1])::4]:
    assert old == '' or source.count(old) == 1, (name, source.count(old))
    open(LIB, 'w').write(source.replace(old, new) if old else source)
    code, out = run('anchor build --no-idl -p jury')
    print(f'##### {name}: ', end='')
    if code:
        print('BUILD FAILED\n' + out[-3000:], flush=True)
        wrong += 1
        continue
    code, out = run('anchor test --skip-build') if suite == A else sdk_test()
    print('tests passed' if code == 0 else 'tests FAILED', flush=True)
    wrong += (code == 0) == bool(old)
    lines = [l for l in out.split('\n') if not re.search(r'DEBUG|INFO ', l)]
    start = next((i for i, l in enumerate(lines) if re.search(r'\d+ passing|FAIL |Tests  ', l)), max(0, len(lines) - 40))
    print('\n'.join('  ' + l[:200] for l in lines[start:start + 45] if l.strip()), flush=True)
open(LIB, 'w').write(source)
sys.exit(1 if wrong else 0)
