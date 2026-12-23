# Escrow State Machine

**Owner**: Lead Smart Contract Engineer
**Closes**: `ADV-F-003` (see `docs/adversarial/v2.1-review.md`).
**Cross-refs**: `ADV-D-002` (affirmative-acceptance threshold), `ADV-D-005` (USDC freeze handling, see §11.3), §A.2 of `docs/adversarial/v2.1-review-deep-dive.md` (silent-accept griefing), SEC-002 findings `SEC-F-001`..`SEC-F-011` (pause, admin model, collateral locks, events; §11).
**Code**: `contracts/programs/escrow/src/lib.rs` (this document matches it as of CONTRACT-005; change both together).

## 1. Goals & non-goals

**Goals**
- Custody USDC for a single order between exactly two parties (customer + assistant).
- Make release safe under common failure modes: assistant disappears, customer disappears, dispute, mediator absent.
- Be cheap (one PDA + one vault per order, both closable).
- Be reviewable: each transition has a single instruction handler.

**Non-goals**
- Multi-party escrow (3+ parties).
- Multi-asset escrow — USDC only, mint pinned in config.
- Protocol fees — none in code until the owner decides fee level and recipient.

## 2. Actors

- **Customer**: pays for the order; creates and funds the escrow; accepts delivery.
- **Assistant**: the lister of the marketplace listing the customer chose (`expected_assistant`). Accepts against that listing, marks delivery.
- **Disputer**: the customer or the assistant (`dispute_delivery`).
- **Resolver**: the dispute program's PDA `[b"resolver"]` (program `DISPUTE_PROGRAM_ID`). The only signer that can settle a disputed escrow. It signs only from inside the dispute program, which today rules through an admin-set mediator (never a party) and later through a jury, without any escrow change.
- **Cranker**: anyone — `finalize_optimistic`, `expire_dispute`, `close_settled`. No privileges beyond paying fees; every payout destination is pinned on-chain.
- **Upgrade authority**: initialises `EscrowConfig` (the USDC mint and the first admin) once.
- **Admin**: `EscrowConfig.admin`. Can only pause / unpause entry actions and hand the role on in two steps (§11). Has no power over any escrow's funds or state.

## 3. States

```
            cancel_pre_fund (customer) ─────────────────────────────► Cancelled (accounts closed)
           ╱
Initialized ──fund_escrow──► Funded ──accept_listing──► InProgress ──mark_delivered──► AwaitingAcceptance
                               │                          │    │                        │   │   │
     cancel_pre_progress ──────┘                          │    │                        │   │   └─accept_delivery / finalize_optimistic─► Completed
     (customer) ─► Cancelled (refund, accounts closed)    │    │                        │   │
                                                          │    └─reclaim_expired (after WORK_TIMEOUT) ─► Refunded
                                                          │                             │
                                                          └──────dispute_delivery───────┴──► Disputed
                                                                                               │
                                       resolve_dispute (resolver PDA, before window end) ──────┼─► Refunded | Completed
                                       expire_dispute (anyone, after window end) ──────────────┴─► Refunded

Completed / Refunded ── close_settled (anyone) ──► accounts closed (rent → customer)
```

Terminal states: **Completed**, **Refunded**, **Cancelled**. Cancelled closes its accounts in the same instruction; Completed and Refunded close them with `close_settled`.

There is no frozen state: see §11.3 for why a frozen USDC account needs none. While the escrow program is paused, `init_escrow`, `fund_escrow` and `accept_listing` are refused; every other transition above works unchanged (§11.1).

## 4. Transitions

| From | Instruction | To | Signer | Conditions / effect |
|---|---|---|---|---|
| — | `initialize_config(admin)` | — | Escrow program upgrade authority | Creates `EscrowConfig` `[b"config"]` with `usdc_mint` and `admin` (non-default). Once. |
| — | `propose_admin(new_admin)` / `accept_admin` / `set_paused(paused)` | — | Admin / proposed admin / admin | §11. No escrow is touched. |
| (none) | `init_escrow(order_id, listing_id, order_hash, terms_hash, amount, expected_assistant)` | Initialized | Customer | Not paused. Mint must equal `config.usdc_mint`. `amount > 0`; `expected_assistant` non-default and ≠ customer. Creates the escrow PDA and its vault ATA (`init_if_needed`, mint + authority enforced). |
| Initialized | `cancel_pre_fund` | Cancelled | Customer | Sweeps any vault balance to the customer, closes vault and escrow; rent → customer. |
| Initialized | `fund_escrow` | Funded | Customer | Not paused. Transfers `amount` from the customer's USDC account to the vault. |
| Funded | `accept_listing` | InProgress | Assistant | Neither escrow nor marketplace paused. See §6. `assistant == expected_assistant == listing.lister`, `listing.listing_id == escrow.listing_id`, `listing.price_usdc_base == amount`, `listing.usdc_mint == escrow.usdc_mint`, listing Open. CPIs marketplace `accept_listing` signed by the escrow PDA (listing fee refunded to the assistant, listing closed). Sets `assistant`, `accepted_at`. |
| Funded | `cancel_pre_progress` | Cancelled | Customer | Refunds the full vault balance, closes vault and escrow; rent → customer. |
| InProgress | `mark_delivered(deliverable_hash)` | AwaitingAcceptance | Assistant | `now < accepted_at + WORK_TIMEOUT`; hash non-zero, stored. Sets `delivered_at`. |
| InProgress | `reclaim_expired` | Refunded | Customer | `now ≥ accepted_at + WORK_TIMEOUT`. Full vault balance → customer. |
| InProgress | `dispute_delivery` | Disputed | Customer or Assistant | `now < accepted_at + WORK_TIMEOUT`. Sets `disputed_at`. |
| AwaitingAcceptance | `accept_delivery` | Completed | Customer | Full vault balance → assistant. |
| AwaitingAcceptance | `finalize_optimistic` | Completed | Anyone | `amount < AFFIRMATIVE_ACCEPT_THRESHOLD` and `now ≥ delivered_at + CHALLENGE_WINDOW`. Full vault balance → assistant. |
| AwaitingAcceptance | `dispute_delivery` | Disputed | Customer or Assistant | Below the threshold: only while `now < delivered_at + CHALLENGE_WINDOW`. At or above it: any time (no optimistic release exists; this is also the assistant's fallback against a customer who never accepts). Sets `disputed_at`. |
| Disputed | `resolve_dispute(refund_customer)` | Refunded / Completed | Resolver PDA only | `now < disputed_at + DISPUTE_RESPONSE_WINDOW`. Full vault balance → the ruling's payee (one destination account, owner pinned to customer or assistant per the ruling). |
| Disputed | `expire_dispute` | Refunded | Anyone | `now ≥ disputed_at + DISPUTE_RESPONSE_WINDOW`. Full vault balance → customer. |
| Completed, Refunded | `close_settled` | (closed) | Anyone | Sweeps any residual vault balance to the party that was paid (assistant if Completed, customer if Refunded), closes vault and escrow; rent → customer. |

Every payout moves the vault's **full** balance, and every token-account close is preceded by a full sweep, so a donation into a vault can never block a close.

## 5. Time parameters

| Name | Value | Enforced by |
|---|---|---|
| `WORK_TIMEOUT_SECS` | 7 days | `mark_delivered` and InProgress `dispute_delivery` only before `accepted_at + WORK_TIMEOUT`; `reclaim_expired` only after. No overlap, so a late delivery or dispute cannot front-run the refund. |
| `CHALLENGE_WINDOW_SECS` | 72 hours | Below-threshold `dispute_delivery` only before `delivered_at + CHALLENGE_WINDOW`; `finalize_optimistic` only after. |
| `DISPUTE_RESPONSE_WINDOW_SECS` | 14 days | `resolve_dispute` only before `disputed_at + window`; `expire_dispute` (default: customer refund) only after. The dispute program uses the same deadline. |
| `AFFIRMATIVE_ACCEPT_THRESHOLD_USDC_BASE` | $50 (placeholder, ADV-D-002) | At or above it `finalize_optimistic` is disabled; the customer must accept or either party disputes. |

All times use the `Clock` sysvar `unix_timestamp`.

Consequence of the dispute default: if a dispute is raised and **no dispute case is opened** (or the mediator does not rule in time), the customer is refunded after 14 days. An assistant who wants the dispute decided must open a case in the dispute program (posting a bond) — see §8.

## 6. Marketplace link

- A listing is `[b"listing", listing_id, lister]` in the marketplace program; the escrow stores `listing_id` and `expected_assistant`, which together pin exactly one listing PDA.
- `accept_listing` reads the `Listing` account through the marketplace crate (`Account<Listing>`: owner must be the marketplace program, discriminator checked) and checks lister, listing_id, price, mint and Open state.
- The listing is then accepted by a **CPI to marketplace `accept_listing` signed by the escrow PDA**. The marketplace only accepts a taker that signs, is owned by the escrow program (`ESCROW_PROGRAM_ID`) and carries the `Escrow` account discriminator.

Why this scheme: only the escrow program can make one of its PDAs sign, so marketplace acceptance is only reachable through escrow's checks; an account created with a keypair and assigned to the escrow program has zeroed data and fails the discriminator check. The marketplace does not need the escrow crate (which would create a crate cycle, since escrow depends on marketplace to read `Listing`): it hard-codes the escrow program ID and computes the discriminator, both asserted by escrow's unit tests. The alternative — leaving marketplace `accept_listing` open and only reading the listing from escrow — would keep the "any stranger can accept and close any listing" denial of service.

A listing backs one escrow: it is closed when accepted. Other customers who funded escrows against the same listing exit with `cancel_pre_progress`.

## 7. Account layout

`EscrowConfig`, seeds `[b"config"]`: `admin`, `pending_admin` (default key = no proposal), `usdc_mint`, `paused`, `bump`. The marketplace, collateral and dispute configs carry the same `admin`, `pending_admin`, `paused` fields (dispute also `mediator`, marketplace also `fee_treasury`). CONTRACT-005 changed every config layout: configs created by earlier builds must be re-initialised (redeploy to fresh program IDs on devnet).

`Escrow`, seeds `[b"escrow", order_id, customer]`:
- `customer: Pubkey`
- `assistant: Pubkey` (zero until `accept_listing`)
- `expected_assistant: Pubkey` (lister of the selected listing)
- `order_id: [u8; 32]`
- `listing_id: [u8; 32]`
- `order_hash: [u8; 32]`, `terms_hash: [u8; 32]`
- `deliverable_hash: [u8; 32]` (set by `mark_delivered`)
- `usdc_mint: Pubkey`
- `amount: u64` (USDC base units, 6 decimals)
- `state: EscrowState`
- `created_at`, `funded_at`, `accepted_at`, `delivered_at`, `disputed_at`, `resolved_at: i64`
- `bump: u8`

Vault: the escrow PDA's associated token account for `usdc_mint`.

## 8. Dispute resolution path

1. A party calls escrow `dispute_delivery` → Disputed, `disputed_at` set.
2. A party opens a case in the dispute program (`open_case`, case PDA `[b"dispute", escrow]`, bond in pinned USDC). Only the escrow's customer or assistant can open it, only while the escrow is Disputed, not while the dispute program is paused, and not in the last 48 h of the response window (`CaseTooLate`): evidence needs at least 24 h (`MIN_EVIDENCE_WINDOW_SECS`) and the ruling another 24 h (`RULING_RESERVE_SECS`). A case can be opened while the current mediator is a party to it; the admin must then appoint another in time. If the assistant has a collateral account, a lock for the escrow amount (capped at the collateral vault balance) is recorded until the case settles; the assistant can withdraw collateral only down to the sum of open locks (SEC-F-004).
3. Each party may submit an evidence hash before the evidence deadline (48 h after opening, but at least 24 h before the response window ends).
4. The mediator (admin-set; a mediator who is a party is refused) rules — not before the evidence deadline unless both parties submitted, not after the response window. The dispute program CPIs escrow `resolve_dispute` signed by the resolver PDA; the bond goes to the ruling's winner; collateral is unlocked; the case and bond vault close.
5. With no ruling by the window end: anyone calls escrow `expire_dispute` (customer refund) and dispute `close_expired_case` (bond back to the opener, collateral unlocked).

## 9. Events

All five programs emit with `emit_cpi!` (anchor `event-cpi`): each event is a self-CPI whose data is the event tag `e445a52e51cb9a1d`, the event discriminator and the Borsh payload, signed by the program's `[b"__event_authority"]` PDA. Unlike log lines these cannot be truncated by the runtime log limit, and only the program can produce them (its event handler requires the authority PDA to sign). Indexers read them from the transaction's inner instructions; the SDK's `parseTransactionEvents` does this and falls back to logs for older deployments. Every instruction that emits carries two extra accounts, `event_authority` and `program`, and an instruction that CPIs into another program also passes that program's event authority.

Every escrow event names its escrow account first, so the backend keys rows by escrow pubkey (plus the creation signature, see §11.4), never by `order_id` alone.

On every transition:
```
EscrowEvent { escrow, order_id, from, to, actor, slot }
```
`actor` is the transaction's acting signer (customer, assistant, cranker or resolver PDA).

Instruction-specific:
- `EscrowFunded { escrow, amount }`
- `EscrowDelivered { escrow, delivered_at, finalize_eligible_at, deliverable_hash }`
- `EscrowFinalized { escrow, amount, mode: Manual | Optimistic }`
- `EscrowDisputed { escrow, disputer, resolve_deadline }`
- `EscrowResolved { escrow, refund_customer, amount }`
- `EscrowRefunded { escrow, amount }` (`cancel_pre_progress`, `expire_dispute`)
- `EscrowReclaimed { escrow, amount, deadline }`
- `EscrowClosed { escrow, order_id, actor }`

Admin (all four admin programs): `AdminProposed { admin, proposed }`, `AdminChanged { previous, admin }`, `PauseChanged { paused, admin }`; marketplace `FeeTreasuryChanged { previous, fee_treasury }`; dispute `MediatorChanged { previous, mediator }`. Dispute events carry `case` first, marketplace events `listing`.

## 10. Errors

`InvalidStateTransition`, `Unauthorized`, `AmountMismatch`, `WindowNotElapsed`, `Paused` (6004; this code was the never-raised `EscrowFrozen`, reused so every other code keeps its number), `OverThreshold`, `BadOrderHash` (zero or mismatched hash), `MathOverflow`, `WindowElapsed`, `WrongMint`, `ListingMismatch`, `InvalidKey`. Account-constraint failures surface as Anchor errors (e.g. `ConstraintSeeds` for a non-resolver signer on `resolve_dispute`, `ConstraintTokenOwner` for a payout account not owned by the pinned party).

## 11. Admin, pause and frozen USDC

### 11.1 Pause (SEC-F-001)

Each of escrow, marketplace, collateral and dispute has `config.paused`, set by its admin with `set_paused` (emits `PauseChanged`). The rule: **pause blocks only actions that put new money or new obligations into the protocol; it never blocks a way out.** A paused protocol must still let every party reach the outcome they could reach before the pause, on the same clock.

| Program | Refused while paused | Never paused (selection) |
|---|---|---|
| escrow | `init_escrow`, `fund_escrow`, `accept_listing` | `cancel_pre_fund`, `cancel_pre_progress`, `mark_delivered`, `accept_delivery`, `finalize_optimistic`, `dispute_delivery`, `reclaim_expired`, `resolve_dispute`, `expire_dispute`, `close_settled` |
| marketplace | `create_listing`, `accept_listing` (also refused by the marketplace inside escrow `accept_listing`) | `cancel_listing`, `expire_listing` |
| collateral | `deposit` | `withdraw` (down to open locks), `lock_for_dispute`, `unlock_for_dispute` |
| dispute | `open_case` | `submit_evidence`, `rule`, `close_expired_case` |

Why the forward actions after acceptance stay open: `mark_delivered`, `dispute_delivery` and `accept_delivery` protect a party against a deadline that keeps running during a pause (an assistant who could not mark delivery would lose the order to `reclaim_expired`). `lock_for_dispute` stays open because a case may be opened in the same moment the collateral program is paused, and skipping the lock would let the assistant withdraw collateral that backs an open case.

Consequence: a dispute raised while the dispute program is paused cannot get a case; after 14 days `expire_dispute` refunds the customer (the §5 default). An admin who pauses dispute for longer than that decides those disputes for the customer; unpause before the window ends to avoid it.

The registry has no admin and no pause: it holds no funds.

### 11.2 Admin model (SEC-F-002, -003, -006)

- Every admin program has `admin` and `pending_admin`. `propose_admin(new)` (admin only, `AdminProposed`) sets `pending_admin`; `accept_admin` signed by exactly that key makes it the admin (`AdminChanged`) and clears the proposal; proposing the default key cancels. A typo can therefore never hand the role to a key nobody holds. The single-step `set_admin` of marketplace and dispute is removed.
- Escrow and collateral configs gained an admin (SEC-F-006); it is set at `initialize_config`, which only the program's upgrade authority can call.
- Dispute: `admin != mediator` at `initialize_config`, `set_mediator` (also `!= pending_admin`), `propose_admin` and `accept_admin` (`AdminIsMediator`). One key can never both pause/reconfigure and rule.
- What an admin can do: pause/unpause entry actions; marketplace `set_fee_treasury`; dispute `set_mediator`. Nothing else, and none of it moves escrowed, bonded or collateral funds.

### 11.3 Frozen USDC (ADV-D-005, review L1)

The `Escrow.frozen` flag was never set by any instruction and is removed. If Circle freezes an escrow vault (or a payout account), every SPL transfer out of it fails and the whole instruction reverts: no state changes, no partial payout. The escrow stays in its current state and every exit (including the time-based defaults) works again as soon as the account is unfrozen. A graceful frozen state would need an oracle for "frozen" that the token account itself already provides, and a second exit path whose payout would also be frozen. Nothing is gained, so the dead flag and its checks are gone (error 6004 now means `Paused`).

### 11.4 `order_id` reuse (SEC-F-011, accepted)

The escrow PDA is `[b"escrow", order_id, customer]`: only the customer can create it, and once closed the same customer may reuse the `order_id`. This is accepted: no other party can occupy or collide with a customer's escrow, and funds of an old escrow cannot reach a new one (the vault is swept and closed). The backend keys an order by escrow pubkey plus the signature of the transaction that created it (every escrow event carries the escrow pubkey), so a reused `order_id` never merges two orders.

## 12. Adversarial scenarios closed

- **Self-arbitration (CRITICAL)**: no per-escrow arbiter; only the dispute program's resolver PDA can settle, and its mediator cannot be a party.
- **A.2 silent-accept griefing**: `AFFIRMATIVE_ACCEPT_THRESHOLD` forces explicit accept on high-value orders.
- **Fund lock before accept**: `cancel_pre_progress`.
- **Fund lock in Disputed**: `expire_dispute` after the response window.
- **Fake-token funding**: mint pinned in `EscrowConfig`.
- **Unlinked listing / price**: §6.
- **Timer races**: §5.
- **Vault front-running / donation bricking**: `init_if_needed` vaults with mint + authority constraints; full-balance sweeps before every close.
- **Payout redirection (AUDIT-001 C-1)**: every destination is pinned by `token::authority` or an owner constraint.
- **Admin trapping funds (SEC-F-001)**: pause refuses only entry actions (§11.1); `pause.spec.ts` and the full-pause bankrun test in `escrow-time.spec.ts` run every exit while paused.
- **Admin key typo / takeover (SEC-F-002, -003)**: two-step transfer; admin and mediator always distinct keys.
- **Collateral drained under an open case (SEC-F-004)**: withdrawals stop at the sum of open lock amounts.
- **Event truncation (backend)**: `emit_cpi!` events are inner instructions, not log lines.

## 13. Open questions

1. Partial refunds / split rulings — not supported; the ruling is all-or-nothing.
2. Fee deduction — owner decision pending; no fee logic in code.
3. Should the dispute default (refund after 14 days with no ruling) instead require an opened case before refunding?
4. Should `admin` be a multisig (Squads) before mainnet? The model supports it unchanged: propose the multisig's vault key, accept from the multisig.

## 14. Verification plan

- `cargo test`: program-ID and discriminator consistency between the crates, resolver PDA derivation.
- `anchor test`: every transition (happy + sad) in `contracts/tests/escrow.spec.ts`, `marketplace.spec.ts`, `dispute.spec.ts`, `collateral.spec.ts`; time-gated paths under bankrun in `escrow-time.spec.ts` (including every time-gated exit under a full pause); pause both ways in `pause.spec.ts`; initialize_config gating, two-step admin and admin != mediator in `admin.spec.ts`; registry in `registry.spec.ts`.
- SDK: `sdk/test/integration.spec.ts` against a local validator (pause, two-step admin, emit_cpi event parsing).
- Still to add: property tests (only valid transitions accepted from any state; USDC conserved), devnet end-to-end, formal verification of the release paths (`docs/testing/verification-criteria.md`).
