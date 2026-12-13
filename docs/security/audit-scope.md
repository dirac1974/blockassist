# External audit package — scope and readiness

**Owner**: Security Lead (drafted by Claude acting as Security Lead, SEC-002). **Date**: 2026-12-13.
**Roadmap**: phase 7 (`docs/ROADMAP.md`). Audits are commissioned by the owner; nothing here contacts a firm.
**Companion docs**: `docs/security/threat-model.md`, `docs/security/bug-bounty-plan.md`, `docs/ops/key-management.md`, `docs/ops/multisig-runbook.md`, `docs/architecture/escrow-state-machine.md`, `docs/review/2026-12-13-review.md`.

This is the document an audit firm receives with the repository. It states what is in scope, how the programs fit together, who holds which power, what the auditors should try to break, and what we already know is wrong or accepted.

---

## 1. Scope

### 1.1 Repository and commit

| Item | Value |
|---|---|
| Repository | `github.com/dirac1974/blockassist` (private; read access granted per firm) |
| Candidate freeze commit | `124e0111a0b0db0ec380d852a256dcf1a23acdfb` (`main`, 2026-12-13, after CONTRACT-004 #38) |
| Final freeze commit | **To be set by the owner** when the audit is booked. It must be the commit **after** the real program IDs are generated (`anchor keys sync`, ADV-F-014), because that change rewrites `declare_id!` and the hard-coded cross-program IDs (§6, SEC-F-007). Any change after the freeze goes to the auditors as a diff review. |
| Toolchain | Anchor 0.30.1, Solana CLI / platform tools 1.18.x (rustc 1.75 for SBF), `contracts/Cargo.lock` committed |
| Build | `cd contracts && anchor build` (verifiable build for deployment: `anchor build --verifiable` or `solana-verify build`) |
| Tests | `cd contracts && anchor test` (CI: `.github/workflows/ci-contracts.yml`) |

### 1.2 In-scope programs

Counts are lines of Rust excluding blank and comment-only lines (`contracts/programs/<name>/src/lib.rs`; total physical lines in brackets).

| Program | Path | Code lines | Instructions | Role |
|---|---|---|---|---|
| escrow | `contracts/programs/escrow/src/lib.rs` | 953 (1137) | 14 | Holds customer USDC per order; state machine; payouts. |
| dispute | `contracts/programs/dispute/src/lib.rs` | 556 (662) | 7 | Cases keyed by escrow; bond; mediator ruling; signs escrow settlement via resolver PDA; locks collateral. |
| marketplace | `contracts/programs/marketplace/src/lib.rs` | 443 (537) | 7 | Assistant listings with an anti-spam fee; accepted only by the escrow program. |
| collateral | `contracts/programs/collateral/src/lib.rs` | 377 (461) | 7 | Assistant USDC collateral; dispute locks; `slash` halted. |
| registry | `contracts/programs/registry/src/lib.rs` | 71 (95) | 2 | Assistant profile (metadata hash, `active`). Not yet read by any other program. |
| **Total** | | **2,400 (2,892)** | **37** | |

Test code: `contracts/tests/*.ts`, 1,813 lines (in scope for review of test quality, not for findings).

### 1.3 Out of scope

- `mobile/` (Expo app), `sdk/` (2 interfaces; phase 3), backend/indexer (not built; phase 5).
- Off-chain mediator console and evidence storage (phase 6).
- Jury (DISPUTE-002 VRF, DISPUTE-003 quadratic voting): not implemented. A separate audit is required before it replaces the mediator.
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
- **Fees**: escrow charges 0%. The only fee is the marketplace listing fee ($0.05 placeholder), refunded on accept/cancel and forfeited to the fee treasury on expiry.

---

## 3. Trust model

| Actor | Key type (target) | Can do | Cannot do |
|---|---|---|---|
| Customer | User wallet (Privy) | Create, fund, cancel before accept, accept delivery, dispute, open case, submit evidence, reclaim after work timeout | Rule on a dispute; move funds after delivery except through a dispute |
| Assistant | User wallet | List, accept a funded escrow against their own matching listing, mark delivered, dispute, open case, submit evidence, deposit/withdraw collateral (not while locked) | Accept someone else's escrow or listing; settle a dispute |
| Cranker (anyone) | Any | `finalize_optimistic`, `expire_dispute`, `close_settled`, `expire_listing`, `close_expired_case` | Choose a payout destination (all pinned) |
| **Resolver PDA** | PDA of the dispute program | Settle a `Disputed` escrow (`resolve_dispute`); lock/unlock collateral | Sign outside dispute-program code |
| **Mediator** | Interim: human key or Squads vault (`docs/ops/key-management.md`) | Rule on every open case: choose customer or assistant as winner of the full escrow and the bond, after the evidence deadline and before the 14-day ruling deadline | Pay a third party; rule on a case where it is a party (checked at `open_case` and `rule`); rule after the deadline |
| **Dispute admin** | Squads vault | `set_mediator`, `set_admin` — instantly, no delay | Rule directly; touch escrow funds directly |
| **Marketplace admin** | Squads vault | `set_fee_treasury`, `set_admin` | Touch listing fees other than by redirecting future forfeits |
| **Fee treasury** | Squads vault (owner of a USDC token account) | Receives forfeited listing fees | Anything else |
| **Upgrade authority** (×5) | Squads vault with time lock | Replace any program's code (therefore move every lamport and token the program controls); run `initialize_config` once per program | Nothing is out of reach: this is total control |
| Circle (USDC issuer) | External | Freeze any USDC account, including vaults | — (accepted risk CC-3; `frozen` flag not settable, see §6) |

Effective power ranking: **upgrade authority** (all funds, all programs) > **dispute admin** (picks the mediator, so indirectly decides every open dispute) ≈ **mediator** (decides every open dispute, bounded to the two parties) > **marketplace admin / treasury** (listing-fee forfeits only). The dispute program's upgrade authority alone is enough to settle every disputed escrow, because escrow trusts whatever code runs under `DISPUTE_PROGRAM_ID`.

---

## 4. Privileged instructions

| Program | Instruction | Signer required | Effect | Rotation / undo |
|---|---|---|---|---|
| escrow | `initialize_config` | Escrow upgrade authority | Creates `EscrowConfig {usdc_mint}`. Once. | Mint changeable only by program upgrade |
| collateral | `initialize_config` | Collateral upgrade authority | Creates `CollateralConfig {usdc_mint}`. Once. | Upgrade only |
| dispute | `initialize_config(admin, mediator)` | Dispute upgrade authority | Creates `DisputeConfig {admin, mediator, usdc_mint}`. Once. | `set_admin` / `set_mediator` |
| dispute | `set_mediator(mediator)` | `config.admin` | Replaces the mediator; emits `MediatorChanged` | Admin sets another |
| dispute | `set_admin(admin)` | `config.admin` | Replaces the admin; **no event**, single step (SEC-F-002) | New admin only; a wrong key is unrecoverable without an upgrade |
| dispute | `rule(refund_customer)` | `config.mediator` | Settles escrow (CPI) and bond; unlocks collateral; closes case | None (terminal) |
| marketplace | `initialize_config(admin, fee_treasury)` | Marketplace upgrade authority | Creates `MarketplaceConfig {admin, usdc_mint, fee_treasury}`. Once. | `set_admin` / `set_fee_treasury` |
| marketplace | `set_fee_treasury(fee_treasury)` | `config.admin` | Redirects future forfeited fees; **no event** | Admin sets another |
| marketplace | `set_admin(admin)` | `config.admin` | Replaces the admin; **no event**, single step (SEC-F-002) | As dispute `set_admin` |
| escrow | `resolve_dispute(refund_customer)` | Resolver PDA | Disputed → Refunded / Completed; full vault to the ruling's payee | None (terminal) |
| collateral | `lock_for_dispute`, `unlock_for_dispute` | Resolver PDA | Adds / removes a lock; withdraw refused while `lock_count > 0` | Via dispute settle / expiry |
| collateral | `slash` | Any signer (unchecked) | Always fails (`SlashHalted`) | Caller check must be added before the halt lifts (SEC-F-008) |
| all five | program upgrade (BPF upgradeable loader) | Upgrade authority | Arbitrary code change | `set-upgrade-authority`; `--final` makes it immutable |

There is **no pause, freeze or emergency-stop instruction** in any program (SEC-F-001).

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
| I-6 | **Mediator is never a party** at open and at ruling time. | `open_case`, `rule` | `rejects a mediator who is a party`; `mediator later set to a party cannot rule` |
| I-7 | **PDA uniqueness / no squatting**: escrow `[escrow, order_id, customer]`; listing `[listing, listing_id, lister]`; case `[dispute, escrow]` (only escrow parties can open); collateral `[collateral, assistant]`; lock `[lock, collateral, case]`; configs `[config]` (once). Check re-init after close (an `order_id` can be reused once its escrow is closed; SEC-F-011). | Seeds + `init` | `stranger cannot open (squat) the case PDA`; `initialize_config cannot be called again` |
| I-8 | **Mint pinning**: every USDC account and mint in every program equals the config's `usdc_mint`, and the escrow's / listing's stored mint equals it. | `address = config.usdc_mint`; `token::mint = ...` | Wrong-mint tests in all four programs |
| I-9 | **Listing link**: an escrow is accepted only by `expected_assistant`, only against a listing with the same lister, id, price (= amount) and mint, and that listing closes; a listing can back one escrow. Marketplace `accept_listing` is reachable only from an `Escrow` account owned by the escrow program. | `AcceptListing` constraints (escrow); owner + discriminator check (marketplace) | `listing link (C)` block; `stranger cannot accept a listing directly` |
| I-10 | **Timeouts monotone and non-overlapping**: for each window exactly one side is open: `mark_delivered`/`dispute_delivery` (InProgress) only before `accepted_at + 7 d`, `reclaim_expired` only at/after; below-threshold `dispute_delivery` only before `delivered_at + 72 h`, `finalize_optimistic` only at/after; `rule`/`resolve_dispute` only before `disputed_at + 14 d`, `expire_dispute`/`close_expired_case` only at/after. Timestamps are written once and never decrease. | `<` vs `>=` pairs in escrow and dispute | `escrow-time.spec.ts` (bankrun clock) |
| I-11 | **Collateral cannot leave while locked** and locks always unlock on settle or expiry; `locked_amount`, `lock_count` never underflow; locks taken only by the resolver PDA. | `withdraw` checks; `settle_case` | `assistant with collateral opens: collateral locked` |
| I-12 | **Config initialisation is gated** to the program's upgrade authority and runs once. | `InitializeConfig` ProgramData constraints | `initialize_config cannot be called again` (no negative test for a non-authority caller: SEC-F-010) |
| I-13 | **Cross-program IDs consistent**: `escrow::DISPUTE_PROGRAM_ID == dispute::ID`, `collateral::DISPUTE_PROGRAM_ID == dispute::ID`, `marketplace::ESCROW_PROGRAM_ID == escrow::ID`. | Rust unit tests `hard_coded_ids_match_this_program`, `marketplace_pins_this_program` | Unit tests (`cargo test`) |
| I-14 | **Rent goes to the payer of record** on every close (`close = ...`, CC-10). | Close constraints | Partly (`close_settled` test) |

---

## 6. Known issues and accepted risks

Auditors should not spend time re-reporting these; they may comment on severity or the proposed fix.

| ID | Item | Status |
|---|---|---|
| ADV-F-014 / K14 | Placeholder program IDs (`kC8zx...`, `kCGg...`, `kCTN...`, `kCLG...`, `kC9z...`) in `declare_id!`, `Anchor.toml` and the hard-coded `DISPUTE_PROGRAM_ID` / `ESCROW_PROGRAM_ID` byte arrays. | Open; replaced in phase 7 before the final freeze (§1.1). |
| K15 | `Escrow.frozen` is never set (`mark_frozen` deferred); a USDC freeze on a vault is detected only off-chain. | Accepted for the pilot; CONTRACT-005. |
| ADV-F-005 | `collateral::slash` halted; collateral can be locked during a dispute but never taken. | Accepted; Legal-review prerequisite. |
| D7 / owner decision | 0% escrow fee; no on-chain fee path. Listing fee `LISTING_FEE_USDC_BASE` = $0.05 placeholder. | Open owner decision (fee level and recipient). |
| K15 | Registry `active` is self-set; registry is not read by any program. | CONTRACT-005. |
| ADV-D-002 | `AFFIRMATIVE_ACCEPT_THRESHOLD_USDC_BASE` = $50 placeholder. | Open. |
| B3 / ruling 5 | Expo SDK 51 npm advisories allowlisted in `mobile/audit-ci.jsonc` (mobile only, out of scope). | Accepted until the Expo upgrade. |
| B3 | `contracts/.cargo/audit.toml` ignores 19 RUSTSEC advisories, all transitive via Solana 1.18 / Anchor 0.30.1 (curve25519-dalek 3.x timing and AVX-512 issues, ed25519-dalek 1.x signing oracle, unmaintained/unsound notices). None is reachable from on-chain code by the rationale in that file. | Accepted until the Solana 2.x / Anchor 0.31+ upgrade; auditors are asked to confirm reachability. |
| SEC-F-001..011 | New findings raised by SEC-002 (§7). | Open. |

---

## 7. Findings raised by SEC-002 (pre-audit)

Proposed severities; auditors confirm. Fixes are contract changes (CONTRACT-005), outside SEC-002's file scope.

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

- **58 Anchor tests** in `contracts/tests/` (TypeScript, local validator plus bankrun for time travel): escrow 21, dispute 16, marketplace 10, escrow time-gated 6, collateral 5.
- **4 Rust unit tests**: cross-program ID consistency (2), resolver PDA off-curve, payee follows ruling.
- Covered: happy path, every cancel/expiry exit, mint pinning in all four programs, listing link, dispute authority, case squatting, mediator-is-party, payee pinning, donation sweeps, pre-created vault ATAs, timeout boundaries (bankrun), collateral lock.
- Not covered: see SEC-F-010. No coverage measurement tool runs (Anchor programs; line coverage is not reported in CI).
- CI: `ci-contracts.yml` builds and runs `anchor test` on every PR since CI-002 (#37). The freeze commit must have a green run linked in the audit kick-off email.

---

## 9. What the auditors receive

1. Repository access at the freeze commit, this document, `docs/architecture/escrow-state-machine.md`, `docs/security/threat-model.md`, `docs/review/2026-12-13-review.md`.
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

Suggested process: request quotes from three; pick one Solana specialist for the pilot audit and a second, independent firm before mainnet. Typical scope for ~2,400 code lines is one to two auditor-weeks; lead times are often weeks to months, so booking should start as soon as the owner sets the budget.

---

## 11. Bug bounty

See `docs/security/bug-bounty-plan.md` (platform options, severity/payout table in USDC, scope, safe harbor).
