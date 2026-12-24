# Temporary: removes one rule of the draw at a time and runs the tests that should notice.
import os, re, subprocess, sys

J = 'programs/jury/src/'
LIB, POOLS, PANEL, CLAIMS = J + 'lib.rs', J + 'pools.rs', J + 'panel.rs', J + 'claims.rs'
DRAND, DRAW = 'drand/src/lib.rs', 'ride-core/src/draw.rs'
SIGNED = ', has_one = operator @ JuryError::Unauthorized)]\n    pub config: Account<\'info, JuryConfig>,\n    #[account(\n        '
OPEN = ")]\n    pub config: Account<'info, JuryConfig>,\n    #[account(\n        "
POSTED = 'constraint = pool.posted_at == 0 @ JuryError::PoolPosted,\n    '
PARTIES = '[ride.rider, ride.driver, ride.payer]'
NOBODY = 'Pubkey::default()'
B, S = 'bankrun', 'sdk'


def without(party):
    return PARTIES.replace(party, NOBODY)


RULES = [
    ('nothing removed', B, LIB, '', ''),
    ('anybody starts a list', B, POOLS, SIGNED + 'init,', OPEN + 'init,'),
    ('anybody adds to a draft', B, POOLS, SIGNED + 'mut,\n        seeds = [POOL_SEED, &pool.epoch.to_le_bytes()],\n        bump = pool.bump,\n        constraint = pool.posted_at == 0 @ JuryError::PoolPosted,\n        realloc =',
     OPEN + 'mut,\n        seeds = [POOL_SEED, &pool.epoch.to_le_bytes()],\n        bump = pool.bump,\n        constraint = pool.posted_at == 0 @ JuryError::PoolPosted,\n        realloc ='),
    ('anybody posts a list', B, POOLS, '#[account(mut, seeds = [CONFIG_SEED], bump = config.bump, has_one = operator @ JuryError::Unauthorized)]', '#[account(mut, seeds = [CONFIG_SEED], bump = config.bump)]'),
    ('posted lists can grow', B, POOLS, POSTED + '    realloc =', '    realloc ='),
    ('lists can be posted twice', B, POOLS, POSTED + ')]', ')]'),
    ('lists need not be sorted', B, POOLS, 'require!(*key > last, JuryError::InvalidList);', ''),
    ('riders after drivers', B, POOLS, 'require!(list == List::Drivers || pool.drivers == 0, JuryError::InvalidList);', ''),
    ('19 riders are enough', B, POOLS, 'pool.riders >= MIN_LIST', 'pool.riders >= MIN_LIST - 1'),
    ('19 drivers are enough', B, POOLS, 'pool.drivers >= MIN_LIST', 'pool.drivers >= MIN_LIST - 1'),
    ('lists need not be public before booking', B, POOLS, 'self.posted_at != 0 && was_public(self) && (', 'self.posted_at != 0 && ('),
    ('newer lists need not be shown', B, POOLS, 'None => false,', 'None => true,'),
    ('newer lists that apply are ignored', B, POOLS, ' && !was_public(next)', ''),
    ('any lists pass for the next ones', B, POOLS, 'Some(next) => next.epoch == self.epoch + 1 && ', 'Some(next) => '),
    ('lists close in any order', B, POOLS, 'require!(pool.epoch == config.oldest_pool, JuryError::TooEarly);', ''),
    ('lists close at once', B, POOLS, ' && now >= took_over.saturating_add(POOL_KEPT_SECS)', ' && now >= 0 * took_over'),
    ('anybody discards a draft', B, POOLS, 'require_keys_eq!(ctx.accounts.signer.key(), config.operator, JuryError::Unauthorized);', ''),
    ('rent of lists goes to anybody', B, POOLS, '#[account(mut, address = pool.payer @ JuryError::Unauthorized)]\n    pub payer: UncheckedAccount', '#[account(mut)]\n    pub payer: UncheckedAccount'),
    ('draw in any state of the ride', B, PANEL, '#[account(constraint = ride.state == RideState::Panel @ JuryError::RideNotWaiting)]', ''),
    ('a third round', B, PANEL, 'require!(round <= MAX_REDRAWS, JuryError::NoRedrawLeft);', ''),
    ('redraw after another ride\'s panel', B, PANEL, 'previous.is_for(ride.key(), ride) && previous.round', 'previous.round'),
    ('redraw while the first panel is at work', B, PANEL, 'require!(previous.voting_is_over(now), JuryError::StillVoting);', ''),
    ('redraw after a verdict', B, PANEL, 'require!(previous.verdict().is_none(), JuryError::HasVerdict);', ''),
    ('any lists', B, PANEL, 'require!(serves, JuryError::WrongPool);', 'let _ = serves;'),
    ('a draw that cannot finish in time', B, PANEL, 'require!(opening_deadline.saturating_add(FINALIZE_RESERVE_SECS) <= ride_deadline, JuryError::TooLate);', 'let _ = ride_deadline;'),
    ('signature not checked', B, PANEL, 'drand::verify(beacon, &signature).map_err(|_| JuryError::WrongBeacon)?;', ''),
    ('a redraw uses the first beacon', B, PANEL, 'Ok(previous.redraw_beacon)', 'Ok(previous.beacon)'),
    ('the rider can be drawn', B, PANEL, PARTIES, without('ride.rider')),
    ('the driver can be drawn', B, PANEL, PARTIES, without('ride.driver')),
    ("the ride's payer can be drawn", B, PANEL, PARTIES, without('ride.payer')),
    ('the first ten can be drawn again', B, PANEL, '.filter(|_| panel.round > 0);', '.filter(|_| false);'),
    ('a first draw heeds any panel passed along', B, PANEL, '.filter(|_| panel.round > 0);', ';'),
    ('one person drawn from both lists', B, PANEL, 'barred(&driver(i)) || riders.contains(&driver(i))', 'barred(&driver(i))'),
    ('a stranger claims', B, PANEL, '.position(|k| k == reviewer).ok_or(JuryError::Unauthorized)?', '.position(|k| k == reviewer).unwrap_or(9)'),
    ('claim after 12 hours', B, PANEL, 'require!(now < self.claim_deadline, JuryError::TooLate);', ''),
    ('claim twice', B, PANEL, 'require!(!self.claimed[invite], JuryError::AlreadyClaimed);', ''),
    ('operator or admin claims', B, CLAIMS, 'require!(![config.operator, config.admin].contains(&reviewer), JuryError::Unauthorized);', 'let _ = config;'),
    ('three open seats', B, CLAIMS, 'require!(open < MAX_OPEN_SEATS, JuryError::TooManySeats);', 'let _ = open;'),
    ('five seats in 30 days', B, CLAIMS, 'self.claimed_at.saturating_add(THIRTY_DAYS) <= now', 'self.busy_until <= now'),
    ('record of claims closed early', B, CLAIMS, 'require!(ctx.accounts.claims.latest.iter().all(|c| c.is_old(now)), JuryError::TooEarly);', 'let _ = now;'),
    ('rent of a record goes to anybody', B, CLAIMS, '#[account(mut, address = claims.payer @ JuryError::Unauthorized)]', '#[account(mut)]'),
    ('seating before 12 hours', B, PANEL, 'require!(now >= self.claim_deadline, JuryError::TooEarly);', 'let _ = now;'),
    ('seating twice', B, PANEL, 'require!(!self.is_seated(), JuryError::AlreadySeated);', ''),
    ('two claims are enough', B, PANEL, 'require!(self.claims() >= QUORUM, JuryError::BelowQuorum);', ''),
    ('a vote without a seat', B, LIB, '.position(|r| *r == reviewer).ok_or(JuryError::Unauthorized)?', '.position(|r| *r == reviewer).unwrap_or(4)'),
    ('operator or admin votes', B, LIB, 'require!(![config.operator, config.admin].contains(&reviewer), JuryError::Unauthorized);', 'let _ = config;'),
    ('a vote after the deadline', B, LIB, 'require!(Clock::get()?.unix_timestamp < panel.commit_deadline, JuryError::TooLate);', ''),
    ('a vote is replaced', B, LIB, 'require!(panel.commitments[seat] == NO_COMMITMENT, JuryError::AlreadyVoted);', ''),
    ('opening while others vote', B, LIB, 'require!(panel.all_voted() || now >= panel.commit_deadline, JuryError::StillVoting);', ''),
    ('opening too late', B, LIB, 'require!(now < panel.opening_deadline, JuryError::TooLate);', 'let _ = now;'),
    ('opened vote not compared', B, LIB, 'require!(panel.commitments[i] == expected, JuryError::InvalidVote);', 'let _ = expected;'),
    ('verdict before the end', B, LIB, 'require!(panel.voting_is_over(Clock::get()?.unix_timestamp), JuryError::StillVoting);', ''),
    ('rent of a panel goes to anybody', B, LIB, '#[account(mut, address = panel.payer @ JuryError::Unauthorized)]', '#[account(mut)]'),
    ('drand: pairing result ignored', B, DRAND, 'Err(Rejected::NotTheSignature)', 'Ok(())'),
    ('drand: point not checked', B, DRAND, '    check_point(signature)?;\n', '    let _ = check_point(signature);\n'),
    ('drand: numbers above the prime', B, DRAND, 'Fq::from_bigint(BigInteger256::new(limbs))', 'Some(Fq::from_le_bytes_mod_order(&limbs.map(u64::to_le_bytes).concat()))'),
    ('draw: unfair numbers used', B, DRAW, 'if accept(x, count) && ', 'if '),
    ('draw: somebody drawn twice', B, DRAW, ' && !picked.contains(&Some(index))', ''),
    ('draw: first beacon a period early', B, DRAW, 'elapsed.div_ceil(DRAND_PERIOD as u64) + 1', 'elapsed / DRAND_PERIOD as u64 + 1'),
    ('nothing removed (sdk)', S, LIB, '', ''),
    ('event PanelDrawn: beacon wrong', S, PANEL, '        pool: panel.pool,\n        beacon,', '        pool: panel.pool,\n        beacon: 0,'),
    ('event PanelDrawn: dispute wrong', S, PANEL, '        disputed_at: panel.disputed_at,\n        round,\n        pool', '        disputed_at: 0,\n        round,\n        pool'),
    ('event SeatClaimed: dispute wrong', S, CLAIMS, 'Ok(SeatClaimed { ride: panel.ride, disputed_at: panel.disputed_at', 'Ok(SeatClaimed { ride: panel.ride, disputed_at: 0'),
    ('event PanelSeated: reviewers wrong', S, LIB, 'reviewers: panel.reviewers,', 'reviewers: [Pubkey::default(); SEATS],'),
    ('event PanelClosed: round wrong', S, LIB, 'PanelClosed { ride: panel.ride, disputed_at: panel.disputed_at, round: panel.round }', 'PanelClosed { ride: panel.ride, disputed_at: panel.disputed_at, round: 9 }'),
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
