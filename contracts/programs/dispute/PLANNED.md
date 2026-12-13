# Dispute program — planned work

The shipped `dispute` program (see `src/lib.rs`) is the **only authority that
can settle a disputed escrow** (owner ruling 2026-12-13). It signs escrow
`resolve_dispute` with its resolver PDA `[b"resolver"]`; escrow verifies that
PDA and nothing else. Cases are keyed by the escrow account
(`[b"dispute", escrow]`), only the escrow's parties can open one, and only
while the escrow is Disputed.

Today the ruling source is a **protocol mediator**: a key in `DisputeConfig`
set by the config admin, never a party to the case and never the admin itself
(`admin != mediator` is enforced at init and on every change, SEC-F-003). The
admin role moves only in two steps (`propose_admin` + `accept_admin`,
SEC-F-002), and the admin can pause `open_case` only: evidence, rulings and
`close_expired_case` are never paused (SEC-F-001; see
`docs/architecture/escrow-state-machine.md` §11). The mediator rules after
the evidence deadline (or once both parties submitted) and before the escrow's
dispute response window ends. With no ruling, escrow `expire_dispute` refunds
the customer and `close_expired_case` returns the bond.

## Jury integration point

The jury (VRF draw + quadratic voting) is the next contracts milestone. It
replaces the mediator **inside this program**; escrow does not change.

- `rule` today = (mediator signer check) + settle. Settle is the CPI to escrow
  `resolve_dispute` signed by the resolver PDA, the bond payout to the winner,
  the collateral unlock, and closing the bond vault and case (`settle_case`).
- The jury adds its own accounts (juror pool, draw, votes, verdict) and an
  instruction that finalises a verdict and calls the same settle path with the
  verdict's `refund_customer`. The mediator path can stay as a fallback or be
  removed by config.
- Escrow keeps checking only the resolver PDA, so any ruling source added here
  works without an escrow upgrade. Collateral lock/unlock is also gated by the
  same resolver PDA.
- Timing stays bounded by escrow's `DISPUTE_RESPONSE_WINDOW_SECS`; a jury
  schedule must fit inside it (or the window is changed in escrow, which is an
  escrow upgrade).

## Not yet implemented (planned)

1. **Jury selection** — sortition over a staked juror pool, with a
   verifiable-randomness source (e.g. a VRF) and a documented selection spec.

2. **Voting** — juror-authenticated, weighted (quadratic), commit–reveal voting.

3. **Outcome / fairness votes** — the "max 10% influence" public vote needs a
   defined aggregation model and sybil resistance.

4. **Appeals** — an appeal bond, an escalation path, and a bounded number of
   rounds, all inside the response window.

5. **Slashing linkage** — open cases already **lock** the assistant's
   collateral: each lock records the escrow amount (capped at the collateral
   balance when the case opened) and withdrawals stop at the sum of open locks
   until the case settles or expires (SEC-F-004). `slash` now requires the
   resolver PDA as signer (SEC-F-008) and still returns `SlashHalted`. Awarding or
   slashing it depends on the collateral program's `slash`, which is **halted
   under ADV-F-005** until the slashing spec is finalized and Legal-reviewed
   (see `docs/architecture/slashing-spec.md`). Until that halt lifts, the
   dispute program must not attempt to slash.

6. **Collateral lock coverage** — the lock is taken at `open_case`. Between
   escrow `dispute_delivery` and `open_case` the assistant can still withdraw;
   closing that gap needs escrow to CPI the lock at dispute time. A lock is
   also capped at the balance at opening: collateral deposited later is not
   added to an existing lock.

7. **Jury and pause** — a jury verdict path must, like `rule`, stay open while
   the dispute program is paused.

## Dependencies before enabling the jury path

- Finalized dispute-resolution spec (`docs/dispute-resolution-system.md`) signed
  off by Security + Legal.
- ADV-F-005 slashing halt lifted (Legal review of `slashing-spec.md`).
- Randomness source selected and threat-modeled (juror grinding / bribery).
- Economic simulation of juror incentives (`docs/dispute-simulations.md`).

Until then, the mediator path in `src/lib.rs` is the supported mechanism.
