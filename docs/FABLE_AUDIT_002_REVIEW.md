# FABLE review — AUDIT-002 remediation

**Branch:** `feature/AUDIT-002-recommendations` (5 commits, on top of AUDIT-001)
**Date:** 2026-07-05
**Reviewer:** Fable (Opus 4.8)
**Verdict:** ✅ Approved for merge. No critical or blocking issues. Contracts compile; mobile is green. Findings below are all low-severity follow-ups, not merge blockers.

---

## What was actually verified (not just read)

Opus flagged "the contract code was not compiled" as the #1 open risk. This environment has **cargo 1.96.1** (no `anchor`/`solana` CLI), which is enough to type- and borrow-check the programs on the host target.

| Check | Command | Result |
|---|---|---|
| Contracts compile (host target) | `cargo check --workspace` | **exit 0** — all 5 programs. Only the benign `unexpected cfg: anchor-debug` warnings Anchor 0.30.1 always emits under recent rustc. No real warnings (no unused vars, no dead code). |
| Mobile unit/integration tests | `npx vitest run` | **177/177 passed** (15 files) |
| Mobile lint (new config) | `npm run lint` (`eslint . --max-warnings 0`) | **exit 0** — the new `.eslintrc.js` works |

This retires most of the compile risk: the code is type-correct, borrow-correct, and the Anchor `#[derive(Accounts)]` / `#[account]` / `#[program]` macros all expand cleanly. See **Still unverified** for what `cargo check` does *not* cover.

---

## Contract correctness — confirmed good

- **C-1 (AUDIT-001) payout pinning** — every release path pins the destination with `token::authority = escrow.assistant` (`accept_delivery`, `finalize_optimistic`) / `escrow.customer` (`reclaim_expired`) / both (`resolve_dispute`). A caller cannot redirect the vault.
- **C-2 assistant binding** — `init_escrow` records `expected_assistant`; `accept_listing` enforces it **twice** (the `AcceptListing` account `constraint` *and* a defensive handler `require_keys_eq!`), plus `assistant == Pubkey::default()` guards double-binding. An arbitrary signer cannot attach to a funded escrow. Negative test present (`escrow.spec.ts:393`).
- **M-2 dispute resolution** — `resolve_dispute(refund_customer)` is arbiter-gated (constraint + handler), requires `Disputed` state, signs the vault with escrow PDA seeds, and routes to exactly one pinned destination. Both paths + the non-arbiter rejection are tested (`escrow.spec.ts:471/489/507`).
- **`reclaim_expired` is not gameable early** — requires `InProgress`, `has_one = customer`, and `now >= accepted_at + WORK_TIMEOUT_SECS` (checked-add). Only the customer benefits and only after the timeout. Positive path tested under bankrun (`escrow-time.spec.ts:139`).
- **Marketplace rent/PDA closures are safe** — `close = lister` with the recipient pinned by `address = listing.lister` / `has_one = lister`; the fee vault is emptied then closed via a PDA-signed `close_account`. A taker/cranker cannot redirect the refunded fee or the rent (M-4 fix intact). Forfeited fee swept to `FEE_TREASURY` on expire.
- **Dispute program (C-4)** — the previously non-compiling jury sketch is replaced with a complete arbiter-resolved bond escrow: bond custodied in a PDA vault, evidence-hash submission gated by party + deadline, arbiter-only payout to one pinned destination. Jury path explicitly deferred and documented (`PLANNED.md`). Tests cover raise/resolve-both-ways/non-arbiter/bond-too-low.
- **Collateral** — deposit/withdraw only; `slash` returns `SlashHalted` unconditionally (ADV-F-005 halt honored).
- **Program IDs** — 5 distinct, valid base58 keys (all parsed by `declare_id!` during `cargo check`); consistent between `Anchor.toml` and each `lib.rs`.
- **Per-program Cargo.toml** — correct `idl-build = ["anchor-lang/idl-build", "anchor-spl/idl-build"]` feature (anchor-spl omitted for the SPL-free `registry`), matching `anchor-lang`/`anchor-spl` 0.30.1 pins.

---

## Findings (all low-severity, none blocking)

### F1 — `cancel_pre_fund` orphans the vault ATA (Low→Med)
`escrow/src/lib.rs:254` closes the escrow PDA (`close = customer`) but never closes the `vault_usdc` ATA that `init_escrow` created. Consequences:
1. ~0.002 SOL of rent (paid by the customer) is stranded.
2. **Re-init foot-gun:** because the ATA still exists, a later `init_escrow` for the *same* `(customer, order_id)` fails (`init` on an existing ATA), effectively bricking that order_id.

The marketplace got the analogous rent fix; the escrow cancel path did not. **Recommended fix:** add `vault_usdc` to `CancelPreFund` and `close_account` it (signed by the escrow PDA) before the PDA is closed — mirror `marketplace::close_fee_vault`. Not blocking (users can pick a fresh order_id), so left as a scoped follow-up rather than a merge-time change to a money contract with no runnable test here.

### F2 — terminal states don't reclaim escrow rent (Low)
After `accept_delivery` / `finalize_optimistic` / `resolve_dispute` / `reclaim_expired`, the vault ATA and escrow PDA persist with their rent. Unlike F1 the escrow account still exists, so this is recoverable in principle via a future close-crank, but today it's a steady rent drip. Consider a `close_settled` crank on terminal states.

### F3 — large orders can stall on a ghosting customer (Low, by design)
Orders `>= AFFIRMATIVE_ACCEPT_THRESHOLD_USDC_BASE` ($50) intentionally disable `finalize_optimistic`, and there is no timeout on the `AwaitingAcceptance` state. If the customer never accepts and never disputes, the assistant's delivered funds sit until *someone* disputes and the arbiter resolves. The escape hatch is "assistant calls `dispute_delivery` on their own delivery → arbiter releases." That's fine, but it should be documented as the intended large-order fallback.

### F4 — resolve requires both party ATAs to exist (Low)
`resolve_dispute` (both escrow and dispute programs) lists `customer_usdc` **and** `assistant_usdc` as required, even though only one is paid. If the non-receiving party never created a USDC ATA, resolution reverts. Minor availability/UX foot-gun; consider making the unused side optional or having the arbiter pass a throwaway.

### F5 — stale comments (Nit)
- `escrow/src/lib.rs:128-135` — comment claims `AcceptListing` "additionally proves a marketplace Listing PDA exists for this (listing_id, assistant)". The struct references no marketplace account; the only check is `expected_assistant`. Fix the comment (the binding is correct; the description is not).
- `collateral/src/lib.rs:127-129` — comment says `slash` "returns Unauthorized"; it actually returns `SlashHalted`.

### F6 — placeholders before any deploy (Low, already tracked)
All 5 program IDs and `FEE_TREASURY` are deterministic placeholders. `expire_listing` reverts unless a real USDC token account authored by `FEE_TREASURY` exists. Run `anchor keys sync` and provision the treasury ATA before devnet (tracked ADV-F-014 / ADV-D-007).

---

## Still unverified (needs the full Solana/Anchor toolchain)

`cargo check` on the host target does **not** exercise these — they remain the true open items:
1. **`anchor build`** — SBF/BPF compile + IDL generation. The `idl-build` features are declared correctly, but IDL generation itself is unrun.
2. **On-chain / bankrun test execution** — the specs are interface-consistent with the programs (account names, arg order, PDA seeds all match), but require `anchor build` artifacts + a validator/bankrun to run.
3. **No `Cargo.lock` committed** — CI resolves dependencies fresh each run; pin a lockfile for reproducibility.

**#1 open item is now "run `anchor build && anchor test` on a toolchain host"**, down from "does this even compile."

---

## Mobile & docs

- **ESLint config** (`mobile/.eslintrc.js`) is correct: extends `expo` + `@typescript-eslint/recommended`, disables the import-resolver rules that need a TS resolver (sensibly, to avoid false positives), and keeps `no-unused-vars` as an error with `^_` escape hatches. `npm run lint` passes at `--max-warnings 0`.
- **Docs/dead-code removal** is clean: `web/` (+ `ci-web.yml`), root `tests/`, and root duplicate status docs are gone; `documents/`→`docs/spec/` and `sprint-0/`→`docs/sprint-0/` moves are consistent. No dangling references to removed paths in code or CI (`git grep` clean; `sdk/` referenced by `ci-sdk.yml` still exists).

---

## Merge

Merged to `main` per David's approval: AUDIT-001 (critical bugfixes) then AUDIT-002 (build system, auth binding, dispute resolution, timeout, cleanup), both `--no-ff`. See the merge commits for conflict-resolution notes against the diverged `origin/main` doc commits.
