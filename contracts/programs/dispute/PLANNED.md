# Dispute program — planned work

The shipped `dispute` program (see `src/lib.rs`) implements the **pilot**
mechanism: an **arbiter-resolved bond escrow**. A customer opens a dispute and
posts a USDC bond; either party attaches evidence hashes; the recorded arbiter
rules and the bond is paid to the winner. This compiles, custodies funds
safely, and mirrors the escrow program's own arbiter-gated `resolve_dispute`
(AUDIT-002 M-2).

The original sketch also gestured at a **decentralised jury** system. That is
intentionally **not** shipped and is tracked here as planned work. It must not
be enabled until the items below are complete, because every part of it moves
or gates real funds.

## Not yet implemented (planned)

1. **Jury selection** — sortition over a staked juror pool, with a
   verifiable-randomness source (e.g. a VRF) and a documented selection spec.
   The previous `select_jury` was a no-op that flipped a boolean.

2. **Voting** — juror-authenticated, weighted, commit–reveal voting. The
   previous `cast_vote` incremented an unbounded, unauthenticated counter that
   anyone could call any number of times.

3. **Outcome / fairness votes** — the "max 10% influence" public vote
   (`cast_outcome_vote`) had no recording or weighting logic. Needs a defined
   aggregation model and sybil resistance.

4. **Appeals** — `appeal_dispute` only changed a status field. Needs an appeal
   bond, an escalation path, and a bounded number of rounds.

5. **Slashing linkage** — awarding/slashing assistant collateral on a dispute
   loss depends on the collateral program's `slash`, which is **halted under
   ADV-F-005** until the slashing spec is finalized and Legal-reviewed
   (see `docs/architecture/slashing-spec.md`). Until that halt lifts, the
   dispute program must not attempt to slash.

## Dependencies before enabling the jury path

- Finalized dispute-resolution spec (`docs/dispute-resolution-system.md`) signed
  off by Security + Legal.
- ADV-F-005 slashing halt lifted (Legal review of `slashing-spec.md`).
- Randomness source selected and threat-modeled (juror grinding / bribery).
- Economic simulation of juror incentives (`docs/dispute-simulations.md`).

Until then, the arbiter-resolution path in `src/lib.rs` is the supported
mechanism.
