# BlockAssist roadmap (canonical)

**Owner**: PM. **Adopted**: 2026-12-13 (review `docs/review/2026-12-13-review.md`). Supersedes the phase lists in `docs/sprint-0/README.md`, `ISSUES.md`, `docs/las-vegas-backlog.md` and older status pages.

Phases gate in order: a phase starts only when the previous phase's exit criteria are met, unless a row says it can run in parallel. Current position: `docs/status/PROJECT_STATUS.md`.

## Direction since 2026-12-23: rides first

The product is now a ride app whose users settle fare disputes themselves (`docs/rides/SPEC.md`). Phases 0 to 9 below were written for the delivery marketplace. Phases 0 to 3, 5, 7 and 8 still apply. For rides, the steps below replace phases 4, 6 and 9.

| Step | Scope | Exit | Waits on |
|---|---|---|---|
| R1 | Practice app: rider, driver, problem, neighbor panel, account | Reviewed, CI green, merged | **Done** 2026-12-25 |
| R2 | `rides` program, one fare with a split payout | Reviewed, CI green, merged | **Done** 2026-12-25. Not deployed, not audited |
| R3 | On-chain neighbor panel in the seat `rides` reserves for it | A local-validator test settles a dispute by panel vote | The program with a random draw is merged, not deployed (`docs/architecture/jury.md`); lists need two signatures and change by a tenth a week at most, but the two signers together still decide. Needs an independent approver and an outside review of the drand check |
| R4 | Retire `mobile/` in its own pull request | App stores and CI use `app/` only | R1 |
| R5 | Connect `app/` to accounts, backend and devnet | Two phones finish a ride on devnet. So far the app runs on both programs on one computer (`docs/rides/TOWN.md`) | R2, R3 |
| R6 | Usability tests with people over 70; real phones and screen readers | At least 5 people book without help | R1 |
| R7 | Permit, insurance, driver checks, staffed safety line, audit, key control | Phases 7 and 8 closed for rides | Owner, counsel |
| R8 | Capped, invite-only pilot | Set by the owner | R3, R5, R6, R7 |

## Ground rules

- CI must be green before any merge to `main`.
- Every contract change lands with an Anchor test that runs in CI.
- No token code. The pilot runs no-token (DECISIONS 2026-12-13). Token, staking and yield work stays halted by ADV-F-006.
- No real user funds before phase 7 (audits + multisig) and phase 8 (compliance gate) are both done.

## Phase 0 — CI green

- **Scope**: fix `ci-contracts`, `ci-mobile`, `ci-sdk`, `security-scan` (review B1–B4). Commit `contracts/Cargo.lock`, `contracts/yarn.lock`, an `sdk` lockfile; npm-10-compatible `mobile/package-lock.json`; documented Expo SDK 51 audit allowlist.
- **Exit**: all workflows green on `main` for two consecutive pushes; `cargo-audit` actually runs; no job silently skipped.
- **Depends on**: nothing.
- **Blocking owner decisions**: none (allowlist ruled 2026-12-13).
- **In flight**: CI-002 (`feature/CI-002-green`).

## Phase 1 — Anchor build and test verified

- **Scope**: `anchor build` + `anchor test` run in CI against a local validator; IDLs generated and committed.
- **Exit**: all five programs build; every `contracts/tests/*.spec.ts` executes in CI and passes; IDLs in the repo match the build output.
- **Depends on**: phase 0.
- **Blocking owner decisions**: none.

## Phase 2 — Contract fixes

- **Scope**: review K1–K15. Escrow settled only via the dispute program's resolver PDA; protocol mediator seat; dispute cases keyed by escrow account; escrow linked to marketplace listing; mint pinning; pre-accept exit; full-balance vault sweeps; timer-race fixes; regression tests that can fail.
- **Exit**: K1–K6, K8, K10–K12 closed with a failing-then-passing test each; remaining lows triaged into a follow-up (CONTRACT-005) or explicitly accepted in DECISIONS.
- **Depends on**: phase 1 (tests must actually run).
- **Blocking owner decisions**: fee level + recipient (only if a fee is to be charged on-chain; default stays 0%).
- **In flight**: CONTRACT-004 (`feature/CONTRACT-004-security-fixes`).

## Phase 3 — SDK from IDL

- **Scope**: generate the TypeScript client from committed IDLs; typed helpers for fund / accept / deliver / release / dispute; USDC base-unit (BigInt) conversion in one place.
- **Exit**: `sdk` builds (`dist/` matches `package.json`), has tests in CI, and is consumed by mobile instead of hand-written types.
- **Depends on**: phase 2.
- **Blocking owner decisions**: none.

## Phase 4 — Mobile end-to-end on devnet

- **Scope**: Privy sign-in; real create-listing, accept, deliver, release flows against devnet; replace stubs (review P8); Expo SDK upgrade as its own step (ruling 5); `expo prebuild` passes; safety fixes from MOBILE-007 verified on device.
- **Exit**: one full order (fund → accept → deliver → release) and one cancel path completed on devnet from an Android emulator and an iOS simulator, recorded in `grok_feedback.md`; EAS build succeeds for both platforms.
- **Depends on**: phase 3. MOBILE-007 safety fixes can land earlier.
- **Blocking owner decisions**: pay/restaurant model (what the escrow holds).
- **In flight (partial)**: MOBILE-007 (`feature/MOBILE-007-safety-ci-fixes`).

## Phase 5 — Off-chain backend and indexer

- **Scope**: design doc first (matching, order records, indexer, notifications, evidence storage, SOS delivery), then build. Resolve the IPFS vs Supabase contradiction.
- **Exit**: design doc accepted in DECISIONS; indexer reflects on-chain escrow state within a stated latency; notifications and evidence upload work on devnet.
- **Depends on**: phase 4 (real flows to serve). Design doc can start in parallel with phase 3.
- **Blocking owner decisions**: off-chain stack and evidence storage.

## Phase 6 — Dispute v1 (mediator), then jury

- **Target**: a jury. **Interim**: the protocol mediator, per owner ruling 2026-12-13.
- **Scope, step 1 (v1)**: mediator console over the dispute program's mediator seat (built in CONTRACT-004); evidence from phase 5 storage; dispute and bond timeouts (review K9); collateral lock during open disputes (K7, still no slashing while ADV-F-005 holds).
- **Scope, step 2 (jury)**: DISPUTE-002 (VRF juror draw) and DISPUTE-003 (quadratic voting) implemented inside the dispute program and plugged into the mediator seat. Escrow does not change; it only trusts the dispute program's resolver PDA.
- **Exit v1**: mediator resolves a devnet dispute end to end, with timeouts tested. **Exit jury**: a devnet dispute resolved by a drawn jury with the mediator seat retired or kept only as a documented fallback.
- **Depends on**: phases 2 and 5.
- **Blocking owner decisions**: who the mediator is; jury parameters (size, juror eligibility, randomness source, vote curve).

## Phase 7 — Audits and upgrade-authority multisig

- **Scope**: external audit of all deployed programs; upgrade authority, admin (mediator-setter) and treasury keys moved to a multisig with timelock; key-management runbook; passkey recovery design; real program IDs and treasury replacing placeholders.
- **Exit**: audit report with all critical/high closed; multisig controls every upgrade and admin key on devnet and the mainnet deploy plan; no placeholder keys left.
- **Depends on**: phase 6 step 1 (code under audit must include the dispute path used in the pilot). Must finish **before** any real-funds pilot.
- **Blocking owner decisions**: multisig signers for admin / upgrade / treasury; audit budget.

## Phase 8 — Compliance gate

- **Scope**: engage counsel (lift LEGAL-001); Nevada money-transmitter analysis; worker classification (including whether surge pricing reads as platform control); KYC/OFAC screening; marketing review against `docs/legal/COMPLIANCE_GATE.md`.
- **Exit**: written counsel sign-off on the pilot structure; P0 items in `COMPLIANCE_GATE.md` closed.
- **Depends on**: owner lifting LEGAL-001. Counsel can be engaged in parallel with phases 3–7; the gate itself closes after phase 7.
- **Blocking owner decisions**: pilot jurisdiction and legal budget.

## Phase 9 — Capped, invite-only Las Vegas pilot

- **Scope**: mainnet with per-order and total-value caps; invite-only users; LV extras (event matching, hot zones, tourist mode, nightlife) switched on here, not before.
- **Exit**: defined by the owner at phase start (volume, dispute rate, incident count).
- **Depends on**: phases 7 and 8.
- **Blocking owner decisions**: fee level + recipient; pay/restaurant model.

## Open owner decisions

| Decision | Options on the table | Blocks |
|---|---|---|
| Fee level and recipient (no-token pilot) | 0% for pilot; 4.5% (no-token spec); other. Recipient: ops treasury multisig, insurance reserve, split. | Phase 2 (if on-chain fee), phase 9 |
| Pay / restaurant model | (a) Escrow covers delivery fee + tip only, customer pays restaurant directly; (b) escrow covers goods too, with a grocery/restaurant reimbursement path for the assistant. Under (a) a dispute cannot refund food. | Phase 4, phase 9 |
| Pilot jurisdiction and legal budget | Las Vegas (current) or other; counsel budget. Lifts LEGAL-001. | Phase 8, phase 9 |
| Mediator and multisig signers | Who holds the mediator key; signers and threshold for admin, upgrade and treasury multisigs. | Phase 6, phase 7 |
| Off-chain stack | Supabase vs alternatives; evidence storage (IPFS vs Supabase storage vs other). | Phase 5 |
| Jury parameters | Jury size; juror eligibility (stake, reputation, KYC); randomness source (Switchboard VRF or other); vote curve for quadratic voting. | Phase 6 step 2 |

## Timeline

The 14–20 month estimate (May 2026) assumed counsel engaged in Sprint 0. LEGAL-001 has been deferred since 2026-05-25 (about 6.5 months; engineering also stalled from 2026-07-06 to 2026-12-13). The estimate restarts from the date LEGAL-001 lifts.
