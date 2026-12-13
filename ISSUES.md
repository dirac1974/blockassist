# BlockAssist issues

Current list, derived from `docs/ROADMAP.md` (2026-12-13). Finding IDs (K, B, P, D) refer to `docs/review/2026-12-13-review.md`.

## Sprint 0 (2026-05-25) — final state

- [ ] LEGAL-001: Engage crypto-specialist law firm — **deferred** since 2026-05-25; blocks phase 8.
- [ ] LEGAL-002: Securities opinion on $ASSIST yield — **paused** (waits on LEGAL-001); not needed for the no-token pilot.
- [x] LEGAL-003: No-token alternative spec — done (`docs/alternatives/no-token-spec.md`); chosen for pilot 2026-12-13.
- [x] COMPLIANCE-001: Compliance Gate checklist — done (`docs/legal/COMPLIANCE_GATE.md`); gate items themselves open.
- [x] ADV-001: Adversarial review — done (`docs/adversarial/`).
- [x] DOCS-001: Documentation templates — done (`docs/templates/`).
- [ ] CONTRACT-001: Monorepo + CI/CD — workflows added but red on `main` since 2026-07-05; continued as CI-002.
- [x] SEC-001: Initial threat model — done (`docs/security/threat-model.md`).

## Phase 0 — CI green

- [ ] CI-002: fix `ci-contracts`, `ci-mobile`, `ci-sdk`, `security-scan`; commit lockfiles; Expo 51 audit allowlist (B1–B4). In flight.

## Phase 1 — Anchor build and test verified

- [ ] `anchor build` + `anchor test` in CI; commit IDLs.

## Phase 2 — Contract fixes

- [ ] CONTRACT-004: resolver PDA + mediator seat, dispute linked to escrow, escrow linked to listing, mint pinning, pre-accept exit, vault sweeps, timer races, test fixes (K1–K6, K8, K10–K12). In flight.
- [ ] CONTRACT-005: remaining lows (K13 rest, K14, K15).

## Phase 3 — SDK

- [ ] Generate TypeScript client from IDL; build, lockfile, tests.

## Phase 4 — Mobile end-to-end on devnet

- [ ] MOBILE-007: safety background task, SOS, SecureStore accessibility, tick race, validation fixes (P1–P4, part of P6). In flight.
- [ ] Expo SDK upgrade; `expo prebuild` passing (P5).
- [ ] Privy sign-in and real order flows replacing stubs (P8).
- [ ] Remaining mobile mediums/lows (P6, P7).

## Phase 5 — Off-chain backend

- [ ] Design doc: matching, orders, indexer, notifications, evidence storage (D6).

## Phase 6 — Disputes

- [ ] Mediator console; dispute and bond timeouts (K9); collateral lock during disputes (K7).
- [ ] DISPUTE-002: VRF juror draw.
- [ ] DISPUTE-003: quadratic voting.

## Phase 7 — Audits and multisig

- [ ] External audit; multisig for upgrade, admin and treasury keys; key-management runbook; passkey recovery; real program IDs (D8).

## Phase 8 — Compliance gate

- [ ] Lift LEGAL-001; Nevada money-transmitter analysis; worker classification; KYC/OFAC (D5).

## Phase 9 — Pilot

- [ ] Capped, invite-only Las Vegas pilot; LV extras switched on.

## Owner decisions

See `docs/ROADMAP.md` "Open owner decisions".
