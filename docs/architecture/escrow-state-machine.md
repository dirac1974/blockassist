# Escrow State Machine

**Owner**: Lead Smart Contract Engineer
**Closes**: `ADV-F-003` (see `docs/adversarial/v2.1-review.md`).
**Cross-refs**: `ADV-D-002` (affirmative-acceptance threshold), `ADV-D-005` (`escrow_frozen` for USDC freeze handling), §A.2 of `docs/adversarial/v2.1-review-deep-dive.md` (silent-accept griefing).
**Code**: `contracts/programs/escrow/src/lib.rs` (this document matches it as of CONTRACT-004; change both together).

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
- **Upgrade authority**: initialises `EscrowConfig` (the USDC mint) once.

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

`frozen` exists on the account but is never set yet: `mark_frozen` (USDC freeze detection + unfreeze path) is deferred. Every transition except `cancel_pre_fund` and `close_settled` already refuses a frozen escrow.

## 4. Transitions

| From | Instruction | To | Signer | Conditions / effect |
|---|---|---|---|---|
| — | `initialize_config` | — | Escrow program upgrade authority | Creates `EscrowConfig` `[b"config"]` with `usdc_mint`. Once. |
| (none) | `init_escrow(order_id, listing_id, order_hash, terms_hash, amount, expected_assistant)` | Initialized | Customer | Mint must equal `config.usdc_mint`. `amount > 0`; `expected_assistant` non-default and ≠ customer. Creates the escrow PDA and its vault ATA (`init_if_needed`, mint + authority enforced). |
| Initialized | `cancel_pre_fund` | Cancelled | Customer | Sweeps any vault balance to the customer, closes vault and escrow; rent → customer. |
| Initialized | `fund_escrow` | Funded | Customer | Transfers `amount` from the customer's USDC account to the vault. |
| Funded | `accept_listing` | InProgress | Assistant | See §6. `assistant == expected_assistant == listing.lister`, `listing.listing_id == escrow.listing_id`, `listing.price_usdc_base == amount`, `listing.usdc_mint == escrow.usdc_mint`, listing Open. CPIs marketplace `accept_listing` signed by the escrow PDA (listing fee refunded to the assistant, listing closed). Sets `assistant`, `accepted_at`. |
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

`EscrowConfig`, seeds `[b"config"]`: `usdc_mint`, `bump`.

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
- `frozen: bool` (never set yet, see §3)
- `bump: u8`

Vault: the escrow PDA's associated token account for `usdc_mint`.

## 8. Dispute resolution path

1. A party calls escrow `dispute_delivery` → Disputed, `disputed_at` set.
2. A party opens a case in the dispute program (`open_case`, case PDA `[b"dispute", escrow]`, bond in pinned USDC). Only the escrow's customer or assistant can open it, and only while the escrow is Disputed. If the assistant has a collateral account it is locked until the case settles.
3. Each party may submit an evidence hash before the evidence deadline (48 h after opening, capped at the response-window end).
4. The mediator (admin-set, never a party) rules — not before the evidence deadline unless both parties submitted, not after the response window. The dispute program CPIs escrow `resolve_dispute` signed by the resolver PDA; the bond goes to the ruling's winner; collateral is unlocked; the case and bond vault close.
5. With no ruling by the window end: anyone calls escrow `expire_dispute` (customer refund) and dispute `close_expired_case` (bond back to the opener, collateral unlocked).

## 9. Events

On every transition:
```
EscrowEvent { order_id, from, to, actor, slot }
```
`actor` is the transaction's acting signer (customer, assistant, cranker or resolver PDA).

Instruction-specific:
- `EscrowFunded { amount }`
- `EscrowDelivered { delivered_at, finalize_eligible_at, deliverable_hash }`
- `EscrowFinalized { amount, mode: Manual | Optimistic }`
- `EscrowDisputed { disputer, resolve_deadline }`
- `EscrowResolved { refund_customer, amount }`
- `EscrowRefunded { amount }` (`cancel_pre_progress`, `expire_dispute`)
- `EscrowReclaimed { amount, deadline }`
- `EscrowClosed { order_id, actor }`

## 10. Errors

`InvalidStateTransition`, `Unauthorized`, `AmountMismatch`, `WindowNotElapsed`, `EscrowFrozen`, `OverThreshold`, `BadOrderHash` (zero or mismatched hash), `MathOverflow`, `WindowElapsed`, `WrongMint`, `ListingMismatch`, `InvalidKey`. Account-constraint failures surface as Anchor errors (e.g. `ConstraintSeeds` for a non-resolver signer on `resolve_dispute`, `ConstraintTokenOwner` for a payout account not owned by the pinned party).

## 11. Adversarial scenarios closed

- **Self-arbitration (CRITICAL)**: no per-escrow arbiter; only the dispute program's resolver PDA can settle, and its mediator cannot be a party.
- **A.2 silent-accept griefing**: `AFFIRMATIVE_ACCEPT_THRESHOLD` forces explicit accept on high-value orders.
- **Fund lock before accept**: `cancel_pre_progress`.
- **Fund lock in Disputed**: `expire_dispute` after the response window.
- **Fake-token funding**: mint pinned in `EscrowConfig`.
- **Unlinked listing / price**: §6.
- **Timer races**: §5.
- **Vault front-running / donation bricking**: `init_if_needed` vaults with mint + authority constraints; full-balance sweeps before every close.
- **Payout redirection (AUDIT-001 C-1)**: every destination is pinned by `token::authority` or an owner constraint.

## 12. Open questions

1. Partial refunds / split rulings — not supported; the ruling is all-or-nothing.
2. `mark_frozen` design (permissionless flag on an externally frozen vault, plus unfreeze).
3. Fee deduction — owner decision pending; no fee logic in code.
4. Should the dispute default (refund after 14 days with no ruling) instead require an opened case before refunding?

## 13. Verification plan

- `cargo test`: program-ID and discriminator consistency between the crates, resolver PDA derivation.
- `anchor test`: every transition (happy + sad) in `contracts/tests/escrow.spec.ts`, `marketplace.spec.ts`, `dispute.spec.ts`, `collateral.spec.ts`; time-gated paths under bankrun in `escrow-time.spec.ts`.
- Still to add: property tests (only valid transitions accepted from any state; USDC conserved), devnet end-to-end, formal verification of the release paths (`docs/testing/verification-criteria.md`).
