# External audit package — scope and readiness

**Owner**: Security Lead (drafted by Claude acting as Security Lead, SEC-002). **Date**: 2026-12-13.
**Revision 2026-12-23 (RIDE-002)**: rides program and `ride-core` added (§1.2, §2, §3, §4, I-15 to I-20, §6), dispute timing change, sizes recounted, SEC-F statuses after CONTRACT-005. Same day (RIDE-003): draft jury program added (§1.2, §2 to §5, RIDE-R1, R2, R6). Then (RIDE-004): random draw, `contracts/drand` (§1.2, §3 to §5, RIDE-R6 to R8). Then (RIDE-005): second signature and slow changes for the reviewer lists (§1.2, §3 to §5, I-25, I-26, RIDE-R6, R9).
**Roadmap**: phase 7 (`docs/ROADMAP.md`). Audits are commissioned by the owner; nothing here contacts a firm.
**Companion docs**: `docs/security/threat-model.md`, `docs/security/bug-bounty-plan.md`, `docs/ops/key-management.md`, `docs/ops/multisig-runbook.md`, `docs/architecture/escrow-state-machine.md`, `docs/review/2026-12-13-review.md`.

This is the document an audit firm receives with the repository. It states what is in scope, how the programs fit together, who holds which power, what the auditors should try to break, and what we already know is wrong or accepted.

---

## 1. Scope

### 1.1 Repository and commit

| Item | Value |
|---|---|
| Repository | `github.com/dirac1974/blockassist` (private; read access granted per firm) |
| Former candidate commit (superseded: CONTRACT-005 and RIDE-002 changed the programs) | `124e0111a0b0db0ec380d852a256dcf1a23acdfb` (`main`, 2026-12-13, after CONTRACT-004 #38) |
| Final freeze commit | **To be set by the owner** when the audit is booked. It must be the commit **after** the real program IDs are generated (`anchor keys sync`, ADV-F-014), because that change rewrites `declare_id!` and the hard-coded cross-program IDs (§6, SEC-F-007). With rides and jury in scope it must also come after the owner's decision on the reviewer lists (§6, RIDE-R6). Any change after the freeze goes to the auditors as a diff review. |
| Toolchain | Anchor 0.30.1, Solana CLI / platform tools 1.18.x (rustc 1.75 for SBF), `contracts/Cargo.lock` committed |
| Build | `cd contracts && anchor build` (verifiable build for deployment: `anchor build --verifiable` or `solana-verify build`) |
| Tests | `cd contracts && anchor test` (CI: `.github/workflows/ci-contracts.yml`) |

### 1.2 In-scope programs

Counts are lines of Rust excluding blank and comment-only lines (`contracts/programs/<name>/src/lib.rs`; total physical lines in brackets).

| Program | Path | Code lines | Instructions | Role |
|---|---|---|---|---|
| escrow | `contracts/programs/escrow/src/lib.rs` | 1,017 (1,235) | 17 | Holds customer USDC per order; state machine; payouts. |
| rides | `contracts/programs/rides/src/lib.rs` | 836 (1,033) | 22 | Holds one fixed fare per ride; accounts, signers, payouts (`docs/architecture/rides.md`). |
| jury | `contracts/programs/jury/src/*.rs` (unit tests included) | 1,451 (1,814) | 21 | Lists of reviewers with two signatures and slow changes. Draws ten people from them by a public beacon, seats five; their sealed votes divide a disputed fare through `rides::resolve_dispute`. Holds no money (`docs/architecture/jury.md`). Draft. |
| dispute | `contracts/programs/dispute/src/lib.rs` | 650 (792) | 9 | Cases keyed by escrow; bond; mediator ruling; signs escrow settlement via resolver PDA; locks collateral. Not used by rides. |
| marketplace | `contracts/programs/marketplace/src/lib.rs` | 520 (636) | 9 | Assistant listings with an anti-spam fee; accepted only by the escrow program. |
| collateral | `contracts/programs/collateral/src/lib.rs` | 468 (582) | 10 | Assistant USDC collateral; dispute locks; `slash` halted. |
| registry | `contracts/programs/registry/src/lib.rs` | 75 (102) | 2 | Assistant profile (metadata hash, `active`). Not yet read by any other program. |
| `ride-core` (library) | `contracts/ride-core/src/*.rs` | 458 (592) | none | States, clocks and split of a ride. No Solana dependency; checked against `core/rules/vectors.json`. `panel.rs` (vote median) and `draw.rs` (the draw, checked against `core/rules/draw-vectors.json`) are used by jury. |
| `drand` (library) | `contracts/drand/src/lib.rs` | 171 (224) | none | **Checks a drand beacon: BLS signature on BN254, hash to curve (RFC 9380), one accepted encoding.** Own code based on alea-verifier (Apache-2.0, see `NOTICE`). Needs a reviewer who knows pairing cryptography. |
| **Total** | | **5,646 (7,010)** | **90** | |

Test code: `contracts/tests/*.ts`, 4,788 lines, and `contracts/ride-core/tests/*.rs` (in scope for review of test quality, not for findings).

### 1.3 Out of scope

- `mobile/` (Expo app), `sdk/` (2 interfaces; phase 3), backend/indexer (not built; phase 5).
- Off-chain mediator console and evidence storage (phase 6).
- A jury for the delivery escrow (DISPUTE-002 VRF, DISPUTE-003 quadratic voting): not implemented. A separate audit is required before it replaces the mediator. The jury program for rides is in scope (§1.2).
- Token, staking, yield: none exist and none may be added (owner ruling 2026-12-13, ADV-F-006).
- Slashing logic: `collateral::slash` returns `SlashHalted` unconditionally (ADV-F-005). Auditors confirm only that it cannot move funds.
- Third-party programs: SPL Token, Associated Token, Squads v4, the USDC mint (Circle freeze authority is an accepted external risk, CC-3).
- Solana runtime / Anchor framework bugs (report if found, but no review effort budgeted).

---

## 2. Architecture summary

```
 customer ──init_escrow/fund_escrow──► escrow PDA [escrow, order_id, customer] + vault ATA (USDC)
                                          │
 assistant ──create_listing──► marketplace listing PDA [listing, listing_id, lister] + fee vault
                                          │
 assistant ──escrow.accept_listing──► checks listing (lister, id, price, mint) ──CPI (escrow PDA signs)──► marketplace.accept_listing (listing closed, fee refunded)
                                          │
 assistant ──mark_delivered──► customer ──accept_delivery──► vault → assistant
                               anyone ──finalize_optimistic (below $50, after 72 h)──► vault → assistant
                                          │
 customer|assistant ──dispute_delivery──► escrow Disputed
                                          │
 party ──dispute.open_case (bond ≥ $10)──► case PDA [dispute, escrow] ──CPI (resolver PDA signs)──► collateral.lock_for_dispute
 mediator ──dispute.rule──► CPI (resolver PDA signs) escrow.resolve_dispute → vault → winner; bond → winner; collateral unlock
 anyone ──escrow.expire_dispute (after 14 d, no ruling)──► vault → customer; dispute.close_expired_case → bond → opener
```

- **Escrow** is the only program that holds order funds. Every payout sweeps the vault's full balance to one destination whose owner is pinned on-chain (customer or assistant). Full state machine and transition table: `docs/architecture/escrow-state-machine.md`.
- **Resolver PDA**: seeds `[b"resolver"]` under the dispute program ID. Escrow (`resolve_dispute`) and collateral (`lock_for_dispute`, `unlock_for_dispute`) accept it as signer via `seeds::program = DISPUTE_PROGRAM_ID`. Only dispute-program code can produce that signature.
- **Mediator**: a key stored in `DisputeConfig`. Today it is the only ruling source. The jury will replace it inside the dispute program without an escrow change (DECISIONS 2026-12-13).
- **Config PDAs**: each of escrow, collateral, dispute, marketplace has one `[b"config"]` PDA created once by `initialize_config`, which requires the program's current upgrade authority as signer (ProgramData check). It pins the USDC mint and, for dispute and marketplace, the admin roles. Registry has no config.
- **Rides** calls no other BlockAssist program. Only the jury calls it. Its vault is the associated token account of the ride PDA `[b"ride", rider, ride_id]`. Settling records what each side is owed; `pay_out` moves it. The only outside authority it accepts is the resolver PDA of the jury program (`docs/architecture/rides.md` §7).
- **Jury** draws reviewers for a ride in `Panel`, takes the sealed votes of five and sends the median to `rides::resolve_dispute`. Its operator writes the lists they are drawn from and its approver signs them, so the two together can still decide (`docs/architecture/jury.md` §1). The random number is a drand signature, checked inside the program against a fixed key.
- **Fees**: rides charges none. Escrow charges 0%. The only fee is the marketplace listing fee ($0.05 placeholder), refunded on accept/cancel and forfeited to the fee treasury on expiry.

---

## 3. Trust model

| Actor | Key type (target) | Can do | Cannot do |
|---|---|---|---|
| Customer | User wallet (Privy) | Create, fund, cancel before accept, accept delivery, dispute, open case, submit evidence, reclaim after work timeout | Rule on a dispute; move funds after delivery except through a dispute |
| Assistant | User wallet | List, accept a funded escrow against their own matching listing, mark delivered, dispute, open case, submit evidence, deposit/withdraw collateral (not while locked) | Accept someone else's escrow or listing; settle a dispute |
| Cranker (anyone) | Any | `finalize_optimistic`, `expire_dispute`, `close_settled`, `expire_listing`, `close_expired_case` | Choose a payout destination (all pinned) |
| **Resolver PDA** | PDA of the dispute program | Settle a `Disputed` escrow (`resolve_dispute`); lock/unlock collateral | Sign outside dispute-program code |
| **Mediator** | Interim: human key or Squads vault (`docs/ops/key-management.md`) | Rule on every open case: choose customer or assistant as winner of the full escrow and the bond, after the evidence deadline and before the 14-day ruling deadline | Pay a third party; rule on a case where it is a party (checked at `open_case` and `rule`); rule after the deadline |
| **Dispute admin** | Squads vault | `set_mediator` instantly; pause `open_case`; hand over the role in two steps | Rule directly; touch escrow funds directly |
| **Marketplace admin** | Squads vault | `set_fee_treasury`; pause; hand over the role in two steps | Touch listing fees other than by redirecting future forfeits |
| **Fee treasury** | Squads vault (owner of a USDC token account) | Receives forfeited listing fees | Anything else |
| Rider | User wallet | Book, cancel before the start, sign the start, confirm, dispute, offer, accept an offer, concede | Settle a dispute alone; name a payout account for the driver |
| Driver | User wallet | Accept, cancel (10 min after arriving), arrive, end, dispute, offer, accept an offer | Start the trip; settle a dispute alone |
| **Jury resolver PDA** | PDA of the jury program | Divide a fare in `Panel` between the two sides | Pay a third party; touch other states; sign outside jury code |
| **Jury operator** | One hot key | Write the lists that reviewers are drawn from; submit none | Let them take effect without the approver; pick or strike a person for a given ride; change posted lists; change or count a vote; replace a panel that has a verdict |
| **Jury approver** | Not decided (localnet only) | Sign or refuse lists; name the next approver. **With the operator: fill the lists, and so decide most refunds** | Write or change a list; be operator or admin; vote or claim a seat |
| **Jury admin** | Not decided (localnet only) | Propose an operator, who has to accept; hand over the role in two steps | Replace the approver or become it; vote or claim a seat; have a say in a draw; silence a reviewer |
| Reviewer | User wallet | Claim a seat when invited; one sealed vote per panel | Change it; vote for another seat |
| **Rides admin** | Squads vault | Pause bookings; hand over the role in two steps | Touch a booked ride |
| **Upgrade authority** (×7) | Squads vault with time lock | Replace any program's code (therefore move every lamport and token the program controls); run `initialize_config` once per program | Nothing is out of reach: this is total control |
| Circle (USDC issuer) | External | Freeze any USDC account, including vaults | — (accepted risk CC-3; `frozen` flag not settable, see §6) |

Effective power ranking: **upgrade authority** (all funds, all programs) > **dispute admin** (picks the mediator, so indirectly decides every open dispute) ≈ **mediator** (decides every open dispute, bounded to the two parties) > **marketplace admin / treasury** (listing-fee forfeits only). The dispute program's upgrade authority alone is enough to settle every disputed escrow, because escrow trusts whatever code runs under `DISPUTE_PROGRAM_ID`.

---

## 4. Privileged instructions

| Program | Instruction | Signer required | Effect | Rotation / undo |
|---|---|---|---|---|
| escrow | `initialize_config(admin)` | Escrow upgrade authority | Creates `EscrowConfig {admin, pending_admin, usdc_mint, paused}`. Once. | Mint changeable only by program upgrade |
| collateral | `initialize_config(admin)` | Collateral upgrade authority | Creates `CollateralConfig {admin, pending_admin, usdc_mint, paused}`. Once. | Upgrade only |
| dispute | `initialize_config(admin, mediator)` | Dispute upgrade authority | Creates `DisputeConfig {admin, pending_admin, mediator, usdc_mint, paused}`. Once. | Admin transfer / `set_mediator` |
| dispute | `set_mediator(mediator)` | `config.admin` | Replaces the mediator; emits `MediatorChanged` | Admin sets another |
| dispute | `rule(refund_customer)` | `config.mediator` | Settles escrow (CPI) and bond; unlocks collateral; closes case | None (terminal) |
| marketplace | `initialize_config(admin, fee_treasury)` | Marketplace upgrade authority | Creates `MarketplaceConfig {admin, pending_admin, usdc_mint, fee_treasury, paused}`. Once. | Admin transfer / `set_fee_treasury` |
| marketplace | `set_fee_treasury(fee_treasury)` | `config.admin` | Redirects future forfeited fees; emits `FeeTreasuryChanged` | Admin sets another |
| rides | `initialize_config(admin)` | Rides upgrade authority | Creates `RidesConfig {admin, pending_admin, usdc_mint, paused}`. Once. | Admin transfer |
| rides | `resolve_dispute(rider_bps, disputed_at)` | Resolver PDA of `JURY_PROGRAM_ID` | Panel → Settled; divides the fare between the two sides. Reached through jury `finalize_panel` | None (terminal) |
| jury | `initialize_config(admin, operator)` | Jury upgrade authority **and** the first approver | Creates `JuryConfig {admin, operator, approver, a pending key for each, pools_posted, oldest_pool}`. Once. | Transfers of the three roles |
| jury | `propose_operator(new_operator)`, then `accept_operator` | `config.admin`, then the proposed key | Two-step change of operator; emits `OperatorProposed`, `OperatorChanged` | Propose again; the default key cancels |
| jury | `propose_approver(new_approver)`, then `accept_approver` | `config.approver`, then the proposed key | Two-step change of approver; emits `ApproverProposed`, `ApproverChanged`. The admin has no part in it | Propose again; the default key cancels. **None if the key is lost** |
| jury | `start_pool`, `add_to_pool(list, keys)`, `submit_pool(eligibility)` | `config.operator` | Writes both lists, compares them with the last ones, then fixes them; emits `PoolSubmitted` before the approver signs | `close_pool` |
| jury | `approve_pool(content)` | `config.approver` | The submitted lists take effect; they serve rides booked 72 hours later; emits `PoolPosted` with both signers | None |
| jury | `draw_panel(round, signature)` | Anyone | Invites ten people by the one beacon of that round; the redraw once, after a round without a verdict | None |
| all but registry | `propose_admin(new_admin)`, then `accept_admin` | `config.admin`, then the proposed key | Two-step admin transfer; emits `AdminProposed`, `AdminChanged` | Propose again; the default key cancels |
| all but registry and jury | `set_paused(paused)` | `config.admin` | Blocks new inflows only (`escrow-state-machine.md` §11.1; rides: `book_ride`); emits `PauseChanged` | `set_paused(false)` |
| escrow | `resolve_dispute(refund_customer)` | Resolver PDA | Disputed → Refunded / Completed; full vault to the ruling's payee | None (terminal) |
| collateral | `lock_for_dispute`, `unlock_for_dispute` | Resolver PDA | Adds / removes a lock; withdraw refused while `lock_count > 0` | Via dispute settle / expiry |
| collateral | `slash` | Resolver PDA | Always fails (`SlashHalted`) | — |
| all seven | program upgrade (BPF upgradeable loader) | Upgrade authority | Arbitrary code change | `set-upgrade-authority`; `--final` makes it immutable |

`set_paused` stops inflows, never a way out. No instruction freezes or stops a running escrow or ride.

---

## 5. Invariants the auditors should verify

Each invariant lists where it is enforced so auditors can target it. "Test" names the Anchor test that exercises it, if any.

| # | Invariant | Enforced at | Test |
|---|---|---|---|
| I-1 | **Fund conservation per escrow**: USDC leaving an escrow vault equals USDC that entered it (funding plus any donation); nothing remains stranded after a terminal state plus `close_settled`. | `pay_from_vault` always moves `vault.amount`; `sweep_and_close_vault` (escrow); `sweep_and_close_fee_vault` (marketplace); `settle_case` (dispute bond) | `cancel_pre_fund ... sweeping donations`; `donation to the fee vault does not brick cancel` |
| I-2 | **Only one payout**: an escrow pays out at most once; a terminal state (Completed, Refunded, Cancelled) never moves funds again except the residual sweep to the same payee. | `state` checks at the top of every handler; `close_settled` only from Completed/Refunded and pays the same party | `rejects fund_escrow on an already-funded escrow`; `only one case per escrow` |
| I-3 | **Payee pinning**: every payout destination's token-account owner is the customer or the assistant as the transition dictates; `rule` pays the winner only. | `token::authority` constraints; `winner_usdc.owner == winner_of(...)` | `payout destination must belong to the ruling winner`; `AUDIT-001 C-1` |
| I-4 | **No state regressions**: transitions follow `escrow-state-machine.md` §4 only; no path returns to an earlier state; `frozen` escrows do not move (all handlers except `cancel_pre_fund`, `close_settled`). | `require!(state == ...)` per handler | State-machine tests in `escrow.spec.ts`, `escrow-time.spec.ts` |
| I-5 | **Dispute authority**: a `Disputed` escrow is settled only by the resolver PDA (ruling) or by `expire_dispute` (refund after the window). No party, mediator or admin key can call `resolve_dispute` directly. | `ResolveDispute.resolver` seeds + `seeds::program` | `customer cannot self-resolve`; `non-resolver signer cannot call` |
| I-6 | **A mediator who is a party never rules.** `open_case` accepts such a case, so that a conflicted mediator cannot force the default refund; the admin appoints another. A case opens only if at least 24 h for evidence and then 24 h for the ruling remain (`CaseTooLate`). | `open_case`, `rule` | `dispute.spec.ts` |
| I-7 | **PDA uniqueness / no squatting**: escrow `[escrow, order_id, customer]`; listing `[listing, listing_id, lister]`; case `[dispute, escrow]` (only escrow parties can open); collateral `[collateral, assistant]`; lock `[lock, collateral, case]`; configs `[config]` (once). Check re-init after close (an `order_id` can be reused once its escrow is closed; SEC-F-011). | Seeds + `init` | `stranger cannot open (squat) the case PDA`; `initialize_config cannot be called again` |
| I-8 | **Mint pinning**: every USDC account and mint in every program equals the config's `usdc_mint`, and the escrow's / listing's stored mint equals it. | `address = config.usdc_mint`; `token::mint = ...` | Wrong-mint tests in all four programs |
| I-9 | **Listing link**: an escrow is accepted only by `expected_assistant`, only against a listing with the same lister, id, price (= amount) and mint, and that listing closes; a listing can back one escrow. Marketplace `accept_listing` is reachable only from an `Escrow` account owned by the escrow program. | `AcceptListing` constraints (escrow); owner + discriminator check (marketplace) | `listing link (C)` block; `stranger cannot accept a listing directly` |
| I-10 | **Timeouts monotone and non-overlapping**: for each window exactly one side is open: `mark_delivered`/`dispute_delivery` (InProgress) only before `accepted_at + 7 d`, `reclaim_expired` only at/after; below-threshold `dispute_delivery` only before `delivered_at + 72 h`, `finalize_optimistic` only at/after; `rule`/`resolve_dispute` only before `disputed_at + 14 d`, `expire_dispute`/`close_expired_case` only at/after. Timestamps are written once and never decrease. | `<` vs `>=` pairs in escrow and dispute | `escrow-time.spec.ts` (bankrun clock) |
| I-11 | **Collateral cannot leave while locked** and locks always unlock on settle or expiry; `locked_amount`, `lock_count` never underflow; locks taken only by the resolver PDA. | `withdraw` checks; `settle_case` | `assistant with collateral opens: collateral locked` |
| I-12 | **Config initialisation is gated** to the program's upgrade authority and runs once. | `InitializeConfig` ProgramData constraints | `initialize_config cannot be called again` (no negative test for a non-authority caller: SEC-F-010) |
| I-13 | **Cross-program IDs consistent**: `escrow::DISPUTE_PROGRAM_ID == dispute::ID`, `collateral::DISPUTE_PROGRAM_ID == dispute::ID`, `marketplace::ESCROW_PROGRAM_ID == escrow::ID`. | Rust unit tests `hard_coded_ids_match_this_program`, `marketplace_pins_this_program` | Unit tests (`cargo test`) |
| I-14 | **Rent goes to the payer of record** on every close (`close = ...`, CC-10). | Close constraints | Partly (`close_settled` test) |
| I-15 | **Fare conservation**: at settlement `rider_due + driver_due == fare`, in whole cents; each side is paid exactly once, whatever the vault balance is. | rides `finish`, `pay_out`; `ride-core/money.rs` | `random fares and offers: each side gets its exact share`; `properties.rs` |
| I-16 | **Ride payees**: every payout goes to an account the side owns; a stranger can push only to its associated account until 30 days after settling; the vault is this ride's associated account. | rides `pay_out`, `PayOut` | `a stranger can only push money ...`; `after 30 days anyone ...`; `is paid only from its own vault ...` |
| I-17 | **One division of a disputed fare**: only a mutually accepted offer, a concession by the losing side, the resolver PDA of `JURY_PROGRAM_ID`, or the fallback after 7 days. | `ResolveDispute`, `accept_offer`, `concede`, `expire_dispute` | `either side can give up everything ...`; `no key can give a verdict ...`; `jury.spec.ts`; `verdict_tests.rs`; `without a verdict in 7 days ...` |
| I-18 | **No ride is stuck**: every non-final state has a deadline from which anyone can move it on; before it only the two sides act, from it only the clock. | `ride-core/machine.rs` | `properties.rs`; the time tests in `rides.spec.ts` |
| I-19 | **The shared table is the program**: `ride-core` gives every result in `core/rules/vectors.json`, which the app's TypeScript core also passes. | `ride-core/tests/vectors.rs`, `rules_table.rs` | Same |
| I-20 | **The admin cannot touch a booked ride**, and a pause blocks `book_ride` only. | rides `AdminOnly`, `BookRide` | `no instruction lets the admin touch a ride`; `pause stops new bookings and nothing else` |
| I-21 | **A verdict is the median of at least three opened votes**, each sealed by the key in its seat before any vote was opened, on the panel of this ride and this dispute, before 7 days have passed. | jury `commit_vote`, `open_vote`, `finalize_panel`; rides `resolve_dispute` | `jury.spec.ts` |
| I-22 | **A panel cannot hold up a ride or lose its rent**: concession and fallback work while it is open; the rent goes to its payer. | rides `concede`, `expire_dispute`; jury `close_panel` | `one side gives up while a panel is at work ...`; `two silent panels ...`; `close_panel` block |
| I-23 | **Nobody chooses a reviewer**: the invited follow only from the ride, the lists public 72 hours before its booking, one beacon whose number is fixed before it exists, and for a redraw the people of the first round. No role and no caller has a say. One draw per dispute and round, and none before its time by the chain's clock. | jury `draw_panel`, `Pool::serves`; `ride-core/draw.rs`; `drand::verify` | `draw.spec.ts`; `draw-validator.spec.ts`; `contracts/drand/src/tests.rs`; `ride-core/tests/draw.rs` |
| I-24 | **A claim counts while the ride waits for its panel** and that person may have a seat on it; after that anybody can release it, once. | jury `release_claim`, `Panel::is_awaited_by` | `claims.spec.ts` |
| I-25 | **Lists take effect only with both signatures on the same content**: the operator's when it is submitted, the approver's in the instruction that posts it. Neither can be used for other content; a multisig or a durable nonce can hold an approval back for later. The approver is never operator or admin, and only the approver can hand over the role. | jury `submit_pool`, `approve_pool`, `check_approver_is_separate` | `lists.spec.ts`; `jury roles` in `jury.spec.ts`; `admin.spec.ts` |
| I-26 | **Slow changes**: two postings lie 7 days or more apart, and at most a tenth of each list joins and a tenth leaves, measured against the lists posted right before. The first posting is exempt. | jury `Pool::follows`, `changed_slowly`, `may_replace`; `ride-core/draw.rs` `is_slow_change` | `lists.spec.ts`; `ride-core/tests/draw.rs` |

---

## 6. Known issues and accepted risks

Auditors should not spend time re-reporting these; they may comment on severity or the proposed fix.

| ID | Item | Status |
|---|---|---|
| ADV-F-014 / K14 | Placeholder program IDs (`kC8zx...`, `kCGg...`, `kCTN...`, `kCLG...`, `kC9z...`, `kCG8U...`, `kCAUe...`) in `declare_id!`, `Anchor.toml` and the hard-coded `DISPUTE_PROGRAM_ID` / `ESCROW_PROGRAM_ID` / `JURY_PROGRAM_ID` byte arrays. | Open; replaced in phase 7 before the final freeze (§1.1). |
| K15 | A USDC freeze on a vault is detected only off-chain; payouts fail until the thaw and no state is lost. The unused `Escrow.frozen` flag was removed. | Accepted (`escrow-state-machine.md` §11.3). |
| ADV-F-005 | `collateral::slash` halted; collateral can be locked during a dispute but never taken. | Accepted; Legal-review prerequisite. |
| D7 / owner decision | 0% escrow fee; no on-chain fee path. Listing fee `LISTING_FEE_USDC_BASE` = $0.05 placeholder. | Open owner decision (fee level and recipient). |
| K15 | Registry `active` is self-set; registry is not read by any program. | CONTRACT-005. |
| ADV-D-002 | `AFFIRMATIVE_ACCEPT_THRESHOLD_USDC_BASE` = $50 placeholder. | Open. |
| B3 / ruling 5 | Expo SDK 51 npm advisories allowlisted in `mobile/audit-ci.jsonc` (mobile only, out of scope). | Accepted until the Expo upgrade. |
| B3 | `contracts/.cargo/audit.toml` ignores 19 RUSTSEC advisories, all transitive via Solana 1.18 / Anchor 0.30.1 (curve25519-dalek 3.x timing and AVX-512 issues, ed25519-dalek 1.x signing oracle, unmaintained/unsound notices). None is reachable from on-chain code by the rationale in that file. | Accepted until the Solana 2.x / Anchor 0.31+ upgrade; auditors are asked to confirm reachability. |
| RIDE-R6 | **The jury operator and approver together fill the lists that reviewers are drawn from; with half of the keys in them they decide about 74% of disputes.** The first lists have no limit; after that a take-over is slowed to weeks (from honest lists they decide most disputes of rides booked from day 24 on, and with about 40 staged disputes on lists of 20 + 20 from day 10, when they hold a fifth: 55%; 16 give 18%). The program cannot check who may be a reviewer or whether two keys belong to one person. No pay. | Open; accepted by the owner for an undeployed draft only. Tooling refuses rides and jury outside localnet until the owner decides (`jury.md` §8). |
| RIDE-R9 | If the approver's key is lost, the lists are frozen for good. No override exists, on purpose: admin and operator could use it to get round the second signature. | Accepted for the draft. An approver of several people behind one address lowers the risk; not tested yet. |
| RIDE-R7 | The drand signature check (`contracts/drand`) is our own code. It agrees with two independent implementations on the hash to curve and with recorded beacons, and refuses the altered signatures tried. That is no proof. | Open: outside review before real money. |
| RIDE-R8 | Staged disputes can keep every listed reviewer busy, so that a real dispute gets no panel and the fallback favours the driver (`jury.md` §7). | Partly fixed: claims can be released once a dispute has ended. Open while staged disputes are open, and worse with accomplices in the lists, who stay free (`jury.md` §1). Six claims at once instead of two, approved for this draft, make it about three times as expensive and do not stop it (`docs/architecture/staged-disputes.md`). |
| RIDE-R1 | `rides::JURY_PROGRAM_ID` is the jury's placeholder ID. We hold no key for it; somebody else might, and could deploy there. | Open with ADV-F-014: real IDs before any deployment. |
| RIDE-R2 | Without a verdict, a driver who ends a started trip at once and offers nothing is owed the whole fare after 7 days. A verdict needs lists that were public in time, three claims and a submitted draw. | Open; no real money. |
| RIDE-R3 | `resolve_dispute` had never succeeded on a validator. | Fixed: `jury.spec.ts` and the SDK integration test settle rides by verdict. |
| RIDE-R5 | The app's safety hold had no on-chain counterpart: the program's clocks ran on after a safety report. | Closed: the hold is gone from the app, which now says that the payment goes on (`rides.md` §3). |
| RIDE-R4 | The start is the rider's signature. It does not prove that a trip took place, and rider and driver may be one person. | Accepted. |
| SEC-F-001..011 | Findings raised by SEC-002 (§7). | Status line in §7. |

---

## 7. Findings raised by SEC-002 (pre-audit)

Proposed severities; auditors confirm. Fixes are contract changes (CONTRACT-005), outside SEC-002's file scope.

**Status 2026-12-23.** The table keeps the original wording. Fixed by CONTRACT-005: SEC-F-001 (pause), SEC-F-002 (two-step transfer, events), SEC-F-004 (partial withdrawal), SEC-F-006 (both configs now have an admin), SEC-F-008 (`slash` accepts only the resolver PDA, and stays halted). Partly: SEC-F-003 (admin and mediator must differ; the admin still appoints instantly), SEC-F-010 (`admin.spec.ts` and `registry.spec.ts` exist; escrow still has no property tests). Accepted: SEC-F-011. Still open, as procedures: SEC-F-005, SEC-F-007, SEC-F-009.

| ID | Sev (proposed) | Finding | Recommendation |
|---|---|---|---|
| SEC-F-001 | High (ops) | **No pause / emergency stop.** No program can halt new inflows. The only response to an exploit is a program upgrade, which the upgrade multisig's time lock delays (24–48 h recommended). | Add a `paused` flag to the escrow, marketplace and dispute configs, settable by a separate guardian multisig, that blocks inflows (`init_escrow`, `fund_escrow`, `create_listing`, `open_case`, `deposit`) but never blocks refunds, expiries or payouts to parties. Until then: pilot caps, off-chain kill switch (app/backend stop creating orders), and the emergency procedure in `docs/ops/multisig-runbook.md` §8. |
| SEC-F-002 | Medium | `set_admin` (dispute, marketplace) is single-step with no event; a mistyped address loses the admin role permanently (recoverable only by upgrade). `set_fee_treasury` and `set_admin` emit nothing, so monitoring cannot see them without decoding instructions. | Two-step `propose_admin` / `accept_admin`; emit `AdminChanged`, `FeeTreasuryChanged`. |
| SEC-F-003 | Medium | **Admin → mediator → disputed funds.** The dispute admin can replace the mediator instantly; the mediator decides every open case. A compromised admin or mediator key, plus an attacker-controlled party account, can win every dispute that party is in (steal from honest counterparts). The mediator may also be the same key as the admin. | Both roles on multisigs; admin ≠ mediator; alert on `MediatorChanged`; per-order caps in the pilot; consider an on-chain delay on `set_mediator` that does not apply to already-open cases. |
| SEC-F-004 | Medium | **Collateral lock griefing.** Any open case sets `lock_count > 0`, which blocks **all** collateral withdrawals, regardless of `locked_amount` versus balance. A customer who wins or times out gets the $10 bond back, so locking an assistant's collateral for up to 14 days costs only fees and a funded order. | Allow withdrawal of `balance − locked_amount`; scale the bond; mediator SLA so locks are short. |
| SEC-F-005 | Medium | **Mediator liveness is a security property.** If the mediator does not rule within 14 days, `expire_dispute` refunds the customer in full even after delivery. Mediator key loss or absence therefore defaults every open dispute against assistants. | Mediator SLA and backup signer (multisig 2-of-3); monitor case age; runbook for mediator loss (`multisig-runbook.md` §9). |
| SEC-F-006 | Info | Escrow and collateral configs have no admin; the pinned mint can change only by upgrade. | Accepted; documented in the runbook (mint mistakes need an upgrade). |
| SEC-F-007 | Low | Hard-coded cross-program IDs must be regenerated with the real keys and the unit tests re-run; a mismatch silently breaks resolver/marketplace checks. | Deploy checklist step; freeze the audit commit after `anchor keys sync`. |
| SEC-F-008 | Info | `Slash` accounts accept any signer (`caller` unchecked). Harmless while halted. | Add the resolver-PDA check before the halt lifts. |
| SEC-F-009 | Low | `initialize_config` makes the upgrade authority the initialiser. If configs are initialised by a deployer hot key before the authority moves to the multisig, that key chooses mint, admin, mediator and treasury. | Pass vault addresses as `admin`/`mediator`/`fee_treasury` at init and verify with `scripts/ops/verify-authorities.ts` before and after the authority transfer (runbook §5). |
| SEC-F-010 | Low | Test gaps: no negative test for `initialize_config` by a non-upgrade-authority signer; no test for dispute `set_admin` or marketplace `set_admin`; registry has no tests; no fuzz/property tests for I-1/I-10. | Add before the final freeze. |
| SEC-F-011 | Info | An escrow PDA is closed by `close_settled`; the same customer can then re-use the same `order_id`. Off-chain systems must not treat `order_id` as globally unique over time. | Document in the indexer design (phase 5). |

---

## 8. Test coverage summary

- **227 Anchor tests** in `contracts/tests/` (TypeScript, local validator plus bankrun for time travel), among them the draw with recorded drand beacons (`draw.spec.ts`). The jury and list tests use the same keys in every run; awkward orders of keys are cases of their own.
- **85 Rust tests**: cross-program IDs, resolver PDA, payee follows ruling, the ride verdict with made-up signatures, the jury's vote median and voting windows, and for `ride-core` the shared vectors, the rule table, random sequences of events and how fast lists can be taken over, and for `drand` the comparison with two other implementations and every flipped bit of a signature.
- **12 SDK integration tests** against a local validator, and 4 that take a panel from beacon to verdict on a validator whose clock runs at a recorded beacon.
- `contracts/check-frames.py` looks in every built program for functions whose calls would overwrite their own stack variables. It is a heuristic; `contracts/test_check_frames.py` holds the case that crashed.
- Covered: happy path, every cancel/expiry exit, mint pinning in all four programs, listing link, dispute authority, case squatting, mediator-is-party, payee pinning, donation sweeps, pre-created vault ATAs, timeout boundaries (bankrun), collateral lock.
- Not covered: escrow property tests (SEC-F-010). No coverage measurement tool runs (Anchor programs; line coverage is not reported in CI).
- CI: `ci-contracts.yml` builds and runs `anchor test` on every PR since CI-002 (#37). The freeze commit must have a green run linked in the audit kick-off email.

---

## 9. What the auditors receive

1. Repository access at the freeze commit, this document, `docs/architecture/escrow-state-machine.md`, `docs/architecture/rides.md`, `docs/architecture/jury.md`, `docs/security/threat-model.md`, `docs/review/2026-12-13-review.md`.
2. The DECISIONS entries of 2026-12-13 (resolver PDA, dispute link, listing link, no token).
3. A green CI run at the freeze commit and the IDLs.
4. A named technical contact and a shared channel; findings tracked as GitHub issues labelled `audit`.
5. Fix-review window: fixes land as one PR per finding, each with a test that fails before the fix.

---

## 10. Audit firm shortlist (suggestions to verify)

Names are suggestions from public reputation in Solana/Anchor auditing. **None has been contacted.** Before engaging, the owner should verify current Solana practice, recent public reports on Anchor programs, availability, price, and conflicts of interest. The roadmap and `verification-criteria.md` ask for two independent audits before mainnet; the pilot gate (`COMPLIANCE_GATE.md` §8a) asks for at least one before real funds.

| Firm (verify) | Why it is on the list |
|---|---|
| OtterSec | Large volume of public Solana program audits. |
| Neodyme | Solana-focused security research and audits. |
| Zellic | Publishes Solana/Anchor audit reports. |
| Sec3 (formerly Soteria) | Solana auditing and automated analysis tooling. |
| Offside Labs | Solana audits in public report archives. |
| Ackee Blockchain | Solana/Anchor audits; also runs Solana security training. |
| Halborn | Multi-chain auditor with Solana practice. |
| Trail of Bits | General security firm with blockchain practice; useful as the second, different-style review. |

Suggested process: request quotes from three; pick one Solana specialist for the pilot audit and a second, independent firm before mainnet. The scope is now ~3,900 code lines; ask each firm for its own estimate; lead times are often weeks to months, so booking should start as soon as the owner sets the budget.

---

## 11. Bug bounty

See `docs/security/bug-bounty-plan.md` (platform options, severity/payout table in USDC, scope, safe harbor).
