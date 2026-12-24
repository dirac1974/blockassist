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
    ('nothing removed', B, LIB, '', ''),
    ('anybody starts a list', B, POOLS, SIGNED + 'init,', OPEN + 'init,'),
    ('anybody adds to a draft', B, POOLS, SIGNED + DRAFT + '    realloc =', OPEN + DRAFT + '    realloc ='),
    ('anybody submits a draft', B, POOLS, SIGNED + DRAFT + ')]', OPEN + DRAFT + ')]'),
    ('anybody approves', B, POOLS, ', has_one = approver @ JuryError::Unauthorized)]', ')]'),
    ('submitted lists can grow', B, POOLS, OPEN_DRAFT + '    realloc =', '    realloc ='),
    ('lists can be submitted again', B, POOLS, OPEN_DRAFT + ')]', ')]'),
    ('lists can be posted twice', B, POOLS, 'constraint = pool.posted_at == 0 @ JuryError::PoolPosted,\n', '\n'),
    ('a dismissed operator gets lists through', B, POOLS, 'constraint = pool.content == NOT_SUBMITTED || pool.operator == config.operator @ JuryError::Unauthorized,\n', '\n'),
    ('adding: compared with any lists', B, POOLS, FOLLOWS + '\n    let info = pool.to_account_info();\n    append', 'let info = pool.to_account_info();\n    append'),
    ('submitting: compared with any lists', B, POOLS, FOLLOWS + '\n    require!(pool.riders', 'require!(pool.riders'),
    ('approving: compared with any lists', B, POOLS, FOLLOWS + '\n    require!(pool.content', 'require!(pool.content'),
    ('any number may change', B, POOLS, 'require!(previous.map_or(true, |p| pool.changed_slowly(p)), JuryError::TooManyChanges);', ''),
    ('riders may change faster', B, POOLS, 'is_slow_change(previous.riders, self.riders, self.kept_riders)\n            && ', ''),
    ('drivers may change faster', B, POOLS, '\n            && is_slow_change(previous.drivers, self.drivers, self.kept_drivers)', ''),
    ('new people are taken for old ones', B, POOLS, 'count_listed(previous, &data, list, &keys)', 'keys.len() as u32'),
    ('drivers looked up among the riders', B, POOLS, 'count_listed(previous, &data, list, &keys)', 'count_listed(previous, &data, List::Riders, &keys)'),
    ('both lists looked up as one', B, POOLS, 'count_listed(previous, &data, list, &keys)', '(count_listed(previous, &data, List::Riders, &keys) + count_listed(previous, &data, List::Drivers, &keys))'),
    ('the lookup misses the last key of a list', B, POOLS, 'low = middle + 1', 'low = middle + 2'),
    ('any number may join', B, DRAW, 'after.saturating_sub(kept) <= most && ', ''),
    ('any number may leave', B, DRAW, ' && before.saturating_sub(kept) <= most', ''),
    ('a tenth is rounded up', B, DRAW, 'let most = before / ONE_IN;', 'let most = before.div_ceil(ONE_IN);'),
    ('no week between postings', B, POOLS, 'require!(previous.map_or(true, |p| pool.may_replace(p, now)), JuryError::TooEarly);', ''),
    ('six days between postings', B, DRAW, 'BETWEEN_POSTINGS: i64 = 7 *', 'BETWEEN_POSTINGS: i64 = 6 *'),
    ('approval before submission', B, POOLS, 'pool.content != NOT_SUBMITTED && pool.content == content', 'pool.content == content'),
    ('any approval fits', B, POOLS, 'pool.content != NOT_SUBMITTED && pool.content == content', 'pool.content != NOT_SUBMITTED'),
    ('approval does not name the posting', B, POOLS, 'POOL_DOMAIN, &epoch,', 'POOL_DOMAIN,'),
    ('approval does not name the split', B, POOLS, '&riders, &drivers, &pool.eligibility', '&pool.eligibility'),
    ('approval does not name the statement', B, POOLS, '&pool.eligibility, keys', 'keys'),
    ('approval does not name the keys', B, POOLS, '&pool.eligibility, keys', '&pool.eligibility'),
    ('72 hours do not start with the approval', B, POOLS, 'pool.posted_at = now;', 'pool.posted_at = now - 5;'),
    ('postings are not counted', B, POOLS, 'ctx.accounts.config.pools_posted += 1;', ''),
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
    ('first draw before 25 hours', B, PANEL, 'require!(now >= earliest, JuryError::TooEarly);', ''),
    ('redraw at any time', B, PANEL, 'require!(now >= previous.opening_deadline.saturating_add(REDRAW_AFTER), JuryError::TooEarly);', ''),
    ('redraw right after the last deadline', B, PANEL, 'now >= previous.opening_deadline.saturating_add(REDRAW_AFTER)', 'now >= previous.opening_deadline'),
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
    ('somebody with a role claims', B, CLAIMS, 'require!(!ctx.accounts.config.has_role(&reviewer), JuryError::Unauthorized);', ''),
    ('three open seats', B, CLAIMS, 'require!(open < MAX_OPEN_SEATS, JuryError::TooManySeats);', 'let _ = open;'),
    ('five seats in 30 days', B, CLAIMS, 'self.claimed_at.saturating_add(THIRTY_DAYS) <= now', 'self.busy_until <= now'),
    ('record of claims closed early', B, CLAIMS, 'require!(ctx.accounts.claims.latest.iter().all(|c| c.is_old(now)), JuryError::TooEarly);', 'let _ = now;'),
    ('rent of a record goes to anybody', B, CLAIMS, '#[account(mut, address = claims.payer @ JuryError::Unauthorized)]', '#[account(mut)]'),
    ('seating before 12 hours', B, PANEL, 'require!(now >= self.claim_deadline, JuryError::TooEarly);', 'let _ = now;'),
    ('seating twice', B, PANEL, 'require!(!self.is_seated(), JuryError::AlreadySeated);', ''),
    ('two claims are enough', B, PANEL, 'require!(self.claims() >= QUORUM, JuryError::BelowQuorum);', ''),
    ('a vote without a seat', B, LIB, '.position(|r| *r == reviewer).ok_or(JuryError::Unauthorized)?', '.position(|r| *r == reviewer).unwrap_or(4)'),
    ('somebody with a role votes', B, LIB, 'require!(!ctx.accounts.config.has_role(&reviewer), JuryError::Unauthorized);', ''),
    ('the admin counts as a reviewer', B, LIB, '[self.admin, self.operator, self.approver]', '[self.operator, self.approver]'),
    ('the operator counts as a reviewer', B, LIB, '[self.admin, self.operator, self.approver]', '[self.admin, self.approver]'),
    ('the approver counts as a reviewer', B, LIB, '[self.admin, self.operator, self.approver]', '[self.admin, self.operator]'),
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
    ('nothing removed (validator)', V, LIB, '', ''),
    ('set-up: approver not separate', V, LIB, 'config.bump = ctx.bumps.config;\n        config.check_approver_is_separate()', 'config.bump = ctx.bumps.config;\n        Ok(())'),
    ('set-up: approver does not sign', V, LIB, "    pub authority: Signer<'info>,\n    pub approver: Signer<'info>,", "    pub authority: Signer<'info>,\n    /// CHECK: removed\n    pub approver: UncheckedAccount<'info>,"),
    ('the approver becomes admin', V, LIB, SEPARATE + '\n        let admin', 'let admin'),
    ('the approver becomes operator', V, LIB, SEPARATE + '\n        let operator', 'let operator'),
    ('operator or admin becomes approver', V, LIB, SEPARATE + '\n        let approver', 'let approver'),
    ('the admin may be the approver', V, LIB, '![self.admin, self.operator].contains(&self.approver)', 'self.operator != self.approver'),
    ('the operator may be the approver', V, LIB, '![self.admin, self.operator].contains(&self.approver)', 'self.admin != self.approver'),
    ('anybody names the next approver', V, LIB, '        has_one = approver @ JuryError::Unauthorized,\n', ''),
    ('anybody accepts the role of approver', V, LIB, '        constraint = config.pending_approver == new_approver.key() @ JuryError::Unauthorized,\n', ''),
    ('a proposal for the approver stays open', V, LIB, 'config.pending_approver = Pubkey::default();\n        ' + SEPARATE, SEPARATE),
    ('event ApproverProposed wrong', V, LIB, 'proposed: new_approver', 'proposed: Pubkey::default()'),
    ('event ApproverChanged wrong', V, LIB, 'ApproverChanged { previous, approver }', 'ApproverChanged { previous: approver, approver }'),
    ('nothing removed (integration)', I, LIB, '', ''),
    ('event PoolPosted: operator wrong', I, POOLS, 'operator: pool.operator,', 'operator: Pubkey::default(),'),
    ('event PoolPosted: approver wrong', I, POOLS, 'approver: ctx.accounts.approver.key(),', 'approver: pool.operator,'),
    ('event PoolPosted: statement wrong', I, POOLS, 'eligibility: pool.eligibility,\n        content,', 'eligibility: content,\n        content,'),
    ('event PoolPosted: content wrong', I, POOLS, 'eligibility: pool.eligibility,\n        content,', 'eligibility: pool.eligibility,\n        content: pool.eligibility,'),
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
    ('no margin before the first draw', B, DRAW, 'clocks::AGREE_WINDOW + CLOCK_MARGIN', 'clocks::AGREE_WINDOW'),
    ('no margin before the redraw', B, DRAW, 'REDRAW_AFTER: i64 = CLOCK_MARGIN', 'REDRAW_AFTER: i64 = 10 * 60'),
    ('a panel at work can be closed', B, LIB, 'require!(!panel.is_awaited_by(&ctx.accounts.ride)?, JuryError::StillVoting);', ''),
    ('sdk releases live claims', S, '../sdk/src/flows.ts', 'if (awaited && !passedOver(panel, p.reviewer, now)) continue;', ''),
    ('sdk keeps claims of ended disputes', S, '../sdk/src/flows.ts', "const awaited = !!panel && ride?.status === RideStatus.Panel && ride.disputedAt === panel.disputedAt;", 'const awaited = !!panel;'),
    ('sdk keeps claims of closed panels', S, '../sdk/src/flows.ts', 'if (awaited && !passedOver(panel, p.reviewer, now)) continue;', 'if (!panel || (awaited && !passedOver(panel, p.reviewer, now))) continue;'),
    ('sdk keeps claims without a seat', S, '../sdk/src/flows.ts', 'if (awaited && !passedOver(panel, p.reviewer, now)) continue;', 'if (awaited) continue;'),
]
RULES += [
    ('five at once', B, DRAW, 'MAX_OPEN_SEATS: usize = 6;', 'MAX_OPEN_SEATS: usize = 5;'),
    ('seven at once', B, DRAW, 'MAX_OPEN_SEATS: usize = 6;', 'MAX_OPEN_SEATS: usize = 7;'),
    ('eleven in 30 days', B, DRAW, 'MAX_SEATS_PER_30_DAYS: usize = 12;', 'MAX_SEATS_PER_30_DAYS: usize = 11;'),
    ('thirteen in 30 days', B, DRAW, 'MAX_SEATS_PER_30_DAYS: usize = 12;', 'MAX_SEATS_PER_30_DAYS: usize = 13;'),
    ('a claim replaces one that still counts', B, CLAIMS, '.find(|c| c.is_old(now)).ok_or(', '.next().ok_or('),
    ('a claim is busy a second longer', B, CLAIMS, 'c.busy_until > now', 'c.busy_until >= now'),
    ('29 days', B, CLAIMS, 'THIRTY_DAYS: i64 = 30 *', 'THIRTY_DAYS: i64 = 29 *'),
    ('the wrong claim is released', B, CLAIMS, '.find(|c| c.panel == panel)', '.find(|c| c.panel != Pubkey::default())'),
]
KEEP = ["nothing removed","three open seats","five seats in 30 days","record of claims closed early","rent of a record goes to anybody","somebody with a role claims","claim twice","claim after 12 hours","a stranger claims","claims count after the dispute ended","live claims can be released","claims without a seat stay","any ride can be named","a closed panel keeps its claims","a later dispute at the address keeps old claims","a claim is released twice","a free entry counts as a claim","nothing removed (sdk)","sdk releases live claims","sdk keeps claims of ended disputes","sdk keeps claims of closed panels","sdk keeps claims without a seat","a panel at work can be closed","the driver side"]
RULES = [r for r in RULES if r[0] in KEEP or r in RULES[-8:]]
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
