# Jury Specification (DISPUTE-002) — PROPOSED, awaiting owner sign-off

**Status**: PROPOSED 2026-12-13. No jury code is written until the owner signs the checklist in §13.
**Owner of the draft**: dispute-system design. **Reviewers needed**: Security Lead, Legal (items marked *counsel*).
**Builds on**: `contracts/programs/dispute/src/lib.rs` (mediator seat, resolver PDA), `contracts/programs/dispute/PLANNED.md` (jury integration point), `contracts/programs/escrow/src/lib.rs` (states, `DISPUTE_RESPONSE_WINDOW_SECS` = 14 days), `docs/architecture/escrow-state-machine.md`.
**Constraints**: pilot is no-token (DECISIONS 2026-12-13); no profit or yield language (`docs/legal/COMPLIANCE_GATE.md`); no slashing while ADV-F-005 holds; escrow trusts only the dispute program's resolver PDA `[b"resolver"]` and does not change for the jury.

Juror pay in this document is payment for review work. It is not a return, yield or share of protocol revenue.

---

## 1. Scope: which disputes reach a jury

Options:

| Option | How it works | For | Against |
|---|---|---|---|
| A. Mediator first, jury as appeal (**recommended**) | Mediator posts a *provisional* ruling. The losing party may appeal to a jury within 48 h by posting an appeal bond. No appeal → provisional ruling becomes final. | Most cases stay fast and cheap (deep-dive §B.2 expects 90%+ to settle at level 0). The jury checks the mediator instead of replacing it before the pool is proven. One jury per appealed case keeps pool load low. | Two steps inside one 14-day window (§8). Mediator stays a trusted party for unappealed cases. |
| B. Jury first instance above $X | Cases at or above $X go straight to a jury; below go to the mediator. | Removes the mediator from large cases. | Las Vegas pool size is unknown; every large case needs a jury even when obvious. Two first-instance paths to build and audit. |
| C. Jury for everything | Mediator retired. | Matches the long-term target. | Juror cost ($30 per case, §7) exceeds the value of many pilot orders. Pool cannot be sized yet. |

**Recommendation**: A for the pilot, with appeals allowed when the escrow `amount` ≥ $50 (same line as the affirmative-acceptance threshold, ADV-D-002). Below $50 a jury costs more than half the order and the escrow already has a short optimistic path. B becomes a config switch later (§9.6), not a new design.

## 2. Juror eligibility (no token)

A wallet is eligible for an epoch's pool when **all** hold:

1. Opted in, accepted the juror terms, completed the in-app orientation.
2. Identity verified at the pilot's KYC tier (one verified person ↔ one juror key). OFAC screen clear.
3. Account age ≥ 30 days.
4. ≥ 5 completed escrows (as customer or assistant), counting at most 2 with any single counterparty (blunts self-dealing, CC-7).
5. Not a party to any open dispute case; no dispute lost as a party in the last 90 days.
6. Not the mediator, an admin/attester key holder, or an operator employee/contractor.
7. Not on a no-show cooldown (§3).

Checks 1–7 run off-chain in the backend and are attested by the **pool attester** key into the epoch merkle root (§5). Only party exclusion and the concurrency cap are checked on-chain.

### Sybil resistance options

| Option | Cost to attacker per fake juror | Privacy / ops cost | Verdict |
|---|---|---|---|
| KYC vendor (verified person) | A real identity (mule or bought account) | Vendor cost; PII handling; already required for pilot payouts (COMPLIANCE_GATE §3) | **Use** |
| Phone number / passkey binding | A SIM or device (cheap, farmable) | Low | Supplement only (device/phone used in link checks, §3) |
| Reputation from completed escrows | N self-dealt orders (cheap without KYC, CC-7) | None | **Use** as a filter on top of KYC, not alone |
| USDC juror bond (returned, never slashed) | Locked capital only | Pay-to-participate optics; custody of juror funds; adds nothing while it cannot be slashed (ADV-F-005) | **Do not use** in pilot |

**Recommended default**: KYC + escrow-history threshold, stake-less. **Residual risk**: real, verified people acting together (friends, a crew of assistants, bought KYC'd accounts). The jury relies on random draw from a pool much larger than any one group, the overturn threshold (§6) and the link checks (§3), not on cost to enter. ADV-F-009 stays open for reputation features; this closes it only for jury eligibility.

## 3. Jury size, seats, timeouts, conflicts

- **Seats**: 5 jurors. **Alternates**: 4, drawn in the same draw (9 ordered positions). Seats go to the first 5 positions (in draw order) whose holders confirm within the seat window.
- **Seat window**: 12 h after the draw. A drawn juror who does not confirm is skipped; the next alternate is offered the seat. If fewer than 5 confirm after all 9 positions, **one** re-draw runs (new randomness, 9 fresh positions excluding everyone already drawn). If seats are still short, the jury proceeds with ≥ 3 seats; with fewer than 3 it fails (§6 fallback).
- **Verdict rule**: the side with ≥ 3 revealed votes wins. If neither side reaches 3 (2–2 ties, no-shows, or a 3-seat jury that is not unanimous), the mediator's provisional ruling stands. Odd seat count avoids ties in the normal case; the absolute threshold means bribing or scaring off jurors cannot flip a case with fewer than 3 votes.
- **Concurrency**: a juror holds at most 2 active seats; at most 6 seats per 30 days.
- **No-shows**: confirming a seat then failing to reveal = no fee, 30-day cooldown, and the event is counted on the `Juror` account. Three no-shows in 180 days → removed from the pool pending review.
- **Conflict of interest**:
  - On-chain: juror ≠ customer, assistant, opener, mediator; juror is not a party to an open case.
  - Off-chain (attester, during the seat window): shared device, phone, payment source or address with a party; any completed escrow between juror and a party in the last 180 days. The attester may **strike** a drawn juror with a reason code; at most 2 strikes per appeal; every strike is an on-chain event.
  - Juror self-recusal is always allowed in the seat window, without penalty.

## 4. Randomness

| Source | Notes | Verdict |
|---|---|---|
| Switchboard On-Demand randomness | Request binds a randomness account to a future slot; value is revealed by an oracle running in a TEE after that slot. Anyone can submit the reveal. | **Recommended** (named in CC-9 and deep-dive §B.2) |
| ORAO VRF | Verifiable VRF proof checked on-chain; per-request fee; single provider network. | Acceptable fallback; keep the draw code source-agnostic (input: 32 bytes + proof-of-freshness) |
| Slot hashes / recent blockhash / `Clock` | The leader of the slot can choose or withhold; grindable by validators. | **Reject** |

**Draw procedure**:

1. `file_appeal` fixes the pool epoch: the `Appeal` account stores `epoch`, `merkle_root`, `pool_count` of the latest root posted **before** the appeal. Later roots do not apply to this appeal.
2. `request_draw` (any cranker) binds exactly one Switchboard randomness account to the appeal. The program checks the account's seed slot is the current slot (commit happens now, value is unknown). The bound key is stored; no other randomness account is accepted for this appeal. This removes "try several requests and keep the best".
3. `draw_jury` (any cranker) reads the revealed 32-byte value `R` (must be revealed for the bound account, slot after the seed slot) and computes positions:
   - for `k = 0, 1, 2, …`: `x = u64_le(sha256(R ‖ appeal_pubkey ‖ k)[0..8])`; reject if `x ≥ floor(2^64 / n) · n` (removes modulo bias); `idx = x mod n`; skip if `idx` already chosen; stop at 9 positions (or `n` if smaller).
   - stores the 9 indices in draw order.
4. `confirm_seat`: a juror proves leaf `idx` with a merkle proof against the stored root and signs with the leaf's key.

**Bias and grinding**: the root is fixed before the randomness exists; the randomness account is fixed before its value exists; the draw is a pure function of both. The attester cannot reshape the pool for a case already appealed. Remaining influence: (a) the attester decides who is in the pool each epoch (trusted, audited off-chain, leaves published so anyone can recompute the root); (b) the attester's strike power (≤ 2, logged); (c) Switchboard oracle collusion (TEE trust). Minimum pool: draws are refused when `pool_count` < 15.

**Oracle failure**: if the value is not revealed within 2 h of `request_draw`, anyone may re-request (new account, same rules), at most 2 times. After that the appeal fails: provisional ruling stands, appeal bond refunded in full (the failure is not the appellant's fault).

## 5. Juror pool snapshot

- `post_pool_root(epoch, root, count)` by the attester key, at most daily. Leaf = `sha256(epoch ‖ index ‖ juror_pubkey)`, leaves sorted by pubkey, index = position.
- The full leaf list is published off-chain (indexer / public file) per epoch, so anyone can recompute the root and verify `count`.
- Why a root and not an on-chain registry: a registry needs stable indices; removals and self-withdrawals during a pending draw would let a juror or admin change who sits at an index after seeing `R`. An immutable per-epoch root avoids that.

## 6. Voting

**Commit–reveal**: commit window 72 h after seats close, reveal window 24 h. `commitment = sha256(appeal ‖ juror ‖ vote_u8 ‖ salt_32)`. Unrevealed commits count as no vote. Jurors do not see other votes before reveal; the app does not show who else is seated.

**"Quadratic" without a token — honest assessment**: each case asks one yes/no question (refund customer or release to assistant). If every juror gets the same N credits and spends them on one side, weight = √N for everyone, which is exactly one-person-one-vote. Quadratic voting only changes outcomes when voters have **unequal** budgets or split credits across **several** questions. Giving unequal budgets (by reputation) re-imports the Sybil and capture problems of ADV-F-009. **Recommendation**: simple majority (≥ 3 of 5 seats) for the pilot. Keep DISPUTE-003 as "vote design", and revisit QV only if the jury gets multi-issue cases (for example a split percentage plus a fault finding).

**Partial outcomes**: escrow `resolve_dispute(refund_customer: bool)` moves the full vault to one side. A split ruling needs a new escrow instruction (e.g. `resolve_dispute_split(customer_bps)`), which is an escrow upgrade and re-audit. **Not in pilot.** Flagged for the owner.

**Fallback summary**: verdict ≥ 3 → that side; otherwise provisional stands. Jury failure (seats < 3, oracle failure) → provisional stands, appeal bond refunded.

## 7. Money: bonds, juror pay, penalties

- **Case bond** (existing): ≥ $10, follows the final ruling to the winner (unchanged `settle_case`).
- **Appeal bond**: `max($30, 10% of escrow amount)`, posted by the appellant in USDC to an appeal vault PDA.
- **Juror fee**: $6 per juror who confirms, commits and reveals on time. Flat: the same whichever side they voted.
- **Who pays**: appellant loses → juror fees come out of the appeal bond; the remainder goes to the respondent (compensation for delay). Appellant wins → appeal bond refunded in full; juror fees paid from a **jury fee pool** vault funded by the operator (an operating cost, not a pool anyone invests in).
- **Coherence pay vs flat pay**: paying only jurors who vote with the majority (Kleros-style) rewards guessing the crowd rather than reading the evidence, makes pay uncertain for small sums, and in Kleros works together with stake slashing, which is halted here. **Recommended**: flat fee; coherence is recorded as a statistic for the owner's review only.
- **Penalties without slashing**: penalties are fees withheld, cooldowns and removal from the pool. No juror funds are ever held, so nothing can be slashed (ADV-F-005 respected; `slashing-spec.md` §2 already excludes jurors).
- **Counsel questions**: are jurors independent contractors under Nevada law and the worker-classification work (ADV-F-008)? Juror fees are income: information reporting (1099 thresholds), W-9 collection, OFAC screening before payout. Is a paid private review panel an arbitration agreement that must meet consumer-arbitration rules, and how does it interact with card chargebacks? Can jurors see delivery addresses and photos (privacy; evidence redaction before jurors see it)? Is paying the respondent from the appeal bond a fee-shifting term the ToS must disclose?

## 8. Timeline inside the 14-day window

All times from `disputed_at` (T0). `ruling_deadline` = T0 + 14 d (escrow-enforced). Every step after the mediator is permissionless-crankable; the backend cranks, anyone can.

| Phase | Ends at most | On-chain rule |
|---|---|---|
| Case opened | T0 + 48 h for an appealable case | Later opening still allowed, but mediator `rule` (final, no appeal) only |
| Evidence | open + 48 h | unchanged |
| Mediator provisional ruling | T0 + 6 d | `propose_ruling` refused after `ruling_deadline − 8 d`; after that the mediator uses final `rule` |
| Appeal window | provisional + 48 h (≤ T0 + 8 d) | `finalize_unappealed` after it |
| Draw + seats (incl. 1 re-draw) | ≤ T0 + 9 d | randomness 2 h, seat window 12 h, re-draw 12 h |
| Commit | + 72 h (≤ T0 + 12 d) | |
| Reveal | + 24 h (≤ T0 + 13 d) | |
| Finalize | before T0 + 14 d | `finalize_jury`; 24 h buffer for cranks |

If nothing finalizes by T0 + 14 d, escrow `expire_dispute` refunds the customer (existing default) — the backend must alert at T0 + 13 d 12 h.

**Window**: 14 days fits with ~24 h spare. A 21-day window (more review time, 2 re-draws) needs changing escrow's `DISPUTE_RESPONSE_WINDOW_SECS`, i.e. an escrow upgrade and re-audit. **Recommended**: keep 14 days for the pilot; revisit with pilot timing data.

## 9. On-chain design sketch (dispute program only)

### 9.1 Accounts

| Account | Seeds | Key fields | Size / rent (approx.) |
|---|---|---|---|
| `JuryConfig` | `[b"jury_config"]` | mode (`Off`/`Appeal`/`FirstInstanceAbove(u64)`/`JuryOnly`), attester, seats, alternates, min_pool, durations, fee, bond params, randomness queue | ~200 B, 0.0023 SOL |
| `PoolEpoch` | `[b"pool", epoch_u32]` | root, count, posted_at | ~90 B, 0.0015 SOL |
| `Juror` | `[b"juror", authority]` | active_seats, seats_30d window, no_shows, cooldown_until, cases_served | ~100 B, 0.0016 SOL |
| `Appeal` | `[b"appeal", case]` | appellant, bond, provisional, epoch, root, count, randomness acct, positions[9], seats[5], seat_status, deadlines, votes_customer, votes_assistant, strikes, state | ~600 B, 0.005 SOL |
| `VoteCommit` | `[b"vote", appeal, juror]` | commitment, revealed vote, fee_paid | ~120 B, 0.0017 SOL |
| Appeal vault, jury fee pool vault | PDA-owned USDC ATAs | | 0.002 SOL each |

`Case` gains `provisional: Option<bool>`, `provisional_at: i64`, `appeal: Pubkey`. (Not on mainnet yet, so a layout change, not a migration.) `Appeal`, `VoteCommit` and vaults close at finalize/claim; rent returns to whoever paid it. Jurors' transactions are fee-sponsored by the backend (jurors are not expected to hold SOL).

### 9.2 Instructions

`set_jury_config` (admin) · `post_pool_root` (attester) · `register_juror` (juror) · `propose_ruling` (mediator) · `finalize_unappealed` (anyone) · `file_appeal` (losing party, bond) · `request_draw` (anyone) · `draw_jury` (anyone) · `confirm_seat` (juror + proof) · `recuse` (juror) · `strike_juror` (attester, reason code) · `redraw` (anyone, when seats short) · `commit_vote` · `reveal_vote` · `finalize_jury` (anyone) · `fail_appeal` (anyone, on oracle/seat failure) · `claim_juror_fee` (juror) · `fund_fee_pool` (anyone).

### 9.3 Authority switch

`finalize_unappealed`, `finalize_jury` and `fail_appeal` all end in the **existing** settle path: escrow `resolve_dispute(refund_customer)` CPI signed by `[b"resolver"]`, then `settle_case` (case bond to winner, collateral unlock, close). Escrow sees the same signer as today, so **escrow does not change**. In mode `Appeal`, the mediator's immediate `rule` is allowed only after the provisional deadline; in `JuryOnly` it is refused and the mediator key is set to default.

### 9.4 Events

`PoolRootPosted`, `JurorRegistered`, `ProvisionalRuling`, `AppealFiled`, `DrawRequested`, `JuryDrawn{positions}`, `SeatConfirmed`, `JurorStruck{reason}`, `JurorRecused`, `VoteCommitted`, `VoteRevealed{vote}`, `JuryVerdict{votes_customer, votes_assistant, outcome, provisional_stood}`, `AppealFailed{reason}`, `JurorFeePaid`.

### 9.5 Compute (estimates, to be measured)

`draw_jury` ≤ 40k CU (≤ ~20 sha256 calls) · `confirm_seat` ≤ 30k CU (proof depth ≤ 17) · `commit/reveal` ≤ 15k CU · `finalize_jury` ≤ 120k CU (escrow CPI + 2–3 token transfers + closes). All well under the 200k default; no compute-budget increase needed.

### 9.6 Upgrade path

Mode `Off` (today, mediator) → `Appeal` (pilot jury) → `FirstInstanceAbove($X)` → `JuryOnly`. Mode changes go through the admin multisig with timelock (roadmap phase 7). Program upgrades only affect the dispute program; the resolver PDA stays the same.

## 10. Threats

| Threat | Mitigation | Residual risk |
|---|---|---|
| Bribery of jurors | Seats unknown until draw; votes hidden until reveal; overturn needs 3 of 5; appeal limited to ≥ $50 escrows; mediator ruling stands unless 3 agree | Seat pubkeys are public on-chain after `confirm_seat`; a party who can map keys to people could bribe after the draw. Commit-reveal lets a bribed juror *prove* the vote after reveal. Medium for large orders; revisit with per-case ephemeral keys |
| Collusion (crew of assistants) | KYC, random draw, counterparty cap on history, link checks, pool ≥ 15 | Pool small in pilot; a group of 5 in a pool of 30 holds ≥ 3 of 5 seats on ~2% of draws. Track seat co-occurrence |
| Juror–party links | On-chain party exclusion; attester link checks + strikes; self-recusal | Links invisible to the backend (cash relationships) |
| Attester abuse (pool shaping, strikes) | Root fixed before randomness; ≤ 2 logged strikes; published leaf lists | Attester is trusted for who enters the pool; multisig in phase 7 |
| Griefing by opening cases/appeals | Case bond ≥ $10; appeal bond ≥ $30; one appeal per case; only the losing party | Well-funded party can still delay up to the 14-day window |
| Oracle manipulation or outage | One bound randomness account per appeal; no slot-hash; 2 re-requests; then provisional stands | Switchboard TEE/oracle collusion; outage degrades to mediator ruling |
| Low participation | Alternates, one re-draw, flat fee, cooldowns, min pool | Thin pool at night/holidays; provisional ruling becomes the de facto answer |
| Herding / lazy voting | Commit-reveal; flat pay (no reward for guessing the majority); orientation | Jurors may still defer to the visible mediator ruling |
| Customer-majority bias (`dispute-gamification-risks.md` §1) | Pool includes assistants; report verdict split by juror role | Pool composition depends on who opts in |
| Evidence privacy | Seated jurors only; redaction | Data leak by a juror; *counsel* |

## 11. Proposed defaults

| Parameter | Value | Rationale | Alternative |
|---|---|---|---|
| Jury role in pilot | Appeal of mediator | Fast/cheap default, jury checks mediator | Jury first above $X |
| Appeal eligibility | Escrow ≥ $50, losing party, once | Jury cost vs order value; matches ADV-D-002 | ≥ $150 (gamification doc) |
| Appeal window | 48 h after provisional ruling | Fits 14 d | 24 h |
| Appealable case must open by | T0 + 48 h | Leaves room for jury | T0 + 72 h with 21-day window |
| Provisional ruling deadline | ruling_deadline − 8 d | Room for jury | — |
| Seats / alternates | 5 / 4 | Odd; bribe needs 3 | 3 (cheaper) or 7 (harder to bribe) |
| Verdict threshold | ≥ 3 votes for a side, else provisional stands | Absolute, not of turnout | Majority of reveals with quorum 3 |
| Min seats to proceed | 3 | Below that, no meaningful jury | 5 (more failures) |
| Re-draws | 1 | Time budget | 2 with 21-day window |
| Seat window | 12 h | Time budget | 24 h |
| Commit / reveal | 72 h / 24 h | Review time inside 14 d | 48 h / 24 h |
| Max active seats / 30-day seats | 2 / 6 | Load and influence cap | 3 / 10 |
| Eligibility | KYC, age ≥ 30 d, ≥ 5 escrows (≤ 2 per counterparty), no open/recently lost dispute, not staff | Sybil and conflict control without a token | Add phone binding; raise to 10 escrows |
| Juror bond | None | No slashing; avoids custody and pay-to-play | Returned USDC bond |
| Min pool | 15 | Below that, draws are predictable | 25 |
| Pool root cadence | ≤ daily, attester key | Snapshot fixed before randomness | On-chain registry |
| Randomness | Switchboard On-Demand | Production on Solana; CC-9 | ORAO VRF |
| Randomness timeout / re-requests | 2 h / 2 | Liveness | 6 h / 1 |
| Oracle or seat failure | Provisional stands, appeal bond refunded | Not the appellant's fault | Customer refund via expiry |
| Vote rule | Simple majority, commit–reveal | QV equals majority with equal credits on one question | QV with N equal credits (same result, more code) |
| Split rulings | Not in pilot | Needs escrow upgrade | `resolve_dispute_split` |
| Appeal bond | max($30, 10% of amount) | Covers 5 × $6 fees | Flat $30; 2× case bond |
| Juror fee | $6 flat per on-time reveal | Pay for work, no herding incentive | Coherence-only pay |
| Fees when appellant wins | Operator-funded jury fee pool | Winner should not pay | Split between bond and pool |
| Appeal bond remainder on loss | To respondent | Compensates delay | To fee pool |
| No-show penalty | No fee, 30-day cooldown, removal after 3 in 180 d | Penalty = withheld pay, no slashing | 90-day cooldown |
| Attester strikes | ≤ 2 per appeal, logged with reason | Link checks without unlimited power | None (self-recusal only) |
| Dispute window | Keep 14 d | No escrow change | 21 d (escrow upgrade) |

## 12. Test plan (when built)

**Unit (Rust)**: draw function — rejection sampling has no modulo bias (exhaustive for small `n`), no duplicates, deterministic for fixed inputs, stops at `min(9, n)`; merkle verify (valid, wrong index, wrong epoch); commitment hash matches the TypeScript helper; verdict table for every (seats, votes) combination; bond/fee arithmetic with checked math at $50, $400, $10,000.

**Program tests (bankrun, time travel)**: full happy path T0 → finalize; each deadline boundary (−1 s / +1 s) for propose, appeal, seat, commit, reveal, finalize, and `expire_dispute` racing `finalize_jury`; rejected randomness account not bound to the appeal; draw before reveal; pool root posted after appeal is ignored; juror equal to a party refused; concurrency cap; strike limit; re-draw excludes earlier positions; oracle timeout → re-request ×2 → `fail_appeal`; no-show paths; resolver PDA is the only escrow signer (escrow tests unchanged and still pass); rent returned on every close.

**Simulation (off-chain, N = 10,000 disputes)** using `docs/dispute-simulations.md` scenarios 4–6 as cases: pool sizes 15/30/100; appeal rates 5–20%; no-show rates 0–40%; colluding group sizes 2–8 (probability they hold ≥ 3 seats); briber with budget B and per-juror refusal probability; measure verdict-flip rate, failed-jury rate, operator fee-pool spend per month, share of cases finalized before T0 + 13 d. Gate to enable mode `Appeal` on devnet: failed-jury rate < 5% at the expected pool size, and colluding-group capture < 1% for groups ≤ 10% of the pool.

## 13. Decisions for owner sign-off

- [ ] D1. Pilot scope: mediator first instance, jury as appeal only (not jury-first above $X).
- [ ] D2. Appeal eligibility: escrow ≥ $50, losing party only, one appeal per case.
- [ ] D3. Eligibility: KYC + 30-day account + ≥ 5 escrows (≤ 2 per counterparty) + no open/recently lost dispute; **no juror bond**.
- [ ] D4. Jury of 5 with 4 alternates; overturn needs ≥ 3 votes; otherwise the mediator's ruling stands.
- [ ] D5. Randomness: Switchboard On-Demand; slot hashes rejected; ORAO as fallback only.
- [ ] D6. Pool snapshot by an attester-posted merkle root per epoch, leaf lists published; attester may strike ≤ 2 jurors per appeal.
- [ ] D7. **Simple majority instead of quadratic voting** for the pilot (QV gives the same result with equal credits on one question). DISPUTE-003 renamed "vote design".
- [ ] D8. No split rulings in the pilot (would need an escrow upgrade).
- [ ] D9. Money: appeal bond max($30, 10%); $6 flat juror fee; operator-funded fee pool when the appellant wins; bond remainder to respondent on loss; penalties are withheld pay and cooldowns only.
- [ ] D10. Keep the 14-day escrow dispute window; compressed schedule in §8.
- [ ] D11. Send the §7 counsel questions to Legal before jurors are paid real USDC.
- [ ] D12. Modes `Off → Appeal → FirstInstanceAbove → JuryOnly`, switched by admin multisig with timelock.
