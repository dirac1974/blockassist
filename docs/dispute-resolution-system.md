# BlockAssist v2.1 - Dispute Resolution System

**Updated**: 2026-12-13 (DOCS-005). Replaces the 2026-05-25 tokenomics-integration page.

> **Pilot runs no-token (DECISIONS 2026-12-13); token, staking and yield content is halted by ADV-F-006 and is not an offer or projection.** The earlier bond-buyback and $ASSIST juror-reward split is withdrawn.

## How disputes work (owner rulings 2026-12-13)

- **Escrow** holds the order's USDC. Once an escrow is `Disputed`, its funds can move only by a signer PDA `[b"resolver"]` derived from the dispute program ID. No customer-chosen arbiter.
- **Dispute program** is linked to escrow: one case per escrow account, opened only by that escrow's customer or assistant, and only while the escrow is `Disputed`. Parties attach evidence hashes; a USDC bond is posted.
- **Who rules, now**: an admin-set protocol mediator key, never a party to the order. This is the interim.
- **Who rules, target**: a jury drawn by VRF (DISPUTE-002) voting with quadratic weighting (DISPUTE-003), plugged into the same mediator seat inside the dispute program. Escrow does not change when the jury replaces the mediator.
- **Not yet**: dispute and bond timeouts, collateral lock during disputes, slashing (halted, ADV-F-005), appeals.

## Status

Escrow-linked mediator path is being built in CONTRACT-004 (`feature/CONTRACT-004-security-fixes`). Mediator console and timeouts are roadmap phase 6 step 1; the jury is phase 6 step 2. See `docs/ROADMAP.md`.

## Related

- `contracts/programs/dispute/PLANNED.md` — jury, voting, appeals: unshipped work and its preconditions.
- `docs/architecture/v2-architecture.md` §4 — phased dispute plan.
- `docs/dispute-simulations.md`, `docs/dispute-gamification-risks.md`, `docs/dispute-ui-spec.md` — design notes (pre-ruling; token references there are halted).
- `docs/decisions/DECISIONS.md` — 2026-12-13 entries.
