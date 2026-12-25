# BlockAssist project status

## Update 2026-12-24: ride app

**Paused on 2026-12-24.** To go on, read `docs/status/HANDOFF.md`.

**Direction**: rides at one fixed price, with fare disputes decided by users (`docs/rides/SPEC.md`). Steps R1 to R8 are in `docs/ROADMAP.md`. Everything below is in draft pull requests, each based on the one before. None is merged.

| Part | State |
|---|---|
| Combined branch and backend repairs | #48. Covers #40 to #47, which broke when combined |
| `rides` program | #49. Tested on a local validator only |
| `core/` ride rules and `app/`, practice mode, English and Spanish | #50, #54. Built for web. Not run on a real phone or with a real screen reader |
| `jury` program: sealed votes, random draw, lists that change slowly and need two signatures | #51, #52, #53. Tested on a local validator only. The two people who sign the lists together still decide (`docs/architecture/jury.md`) |
| Signing in, a stand-in wallet, practice money | #55. No account with a wallet service exists |
| The app on the real programs, on one computer | #56 (rides and money), #58 (neighbors). One service plays everybody else (`docs/rides/TOWN.md`) |
| Invite a friend | #57. Shows no link until the app has a public address |
| Six open cases for a neighbor instead of two | #59. Makes staged disputes about three times dearer and does not stop them (`docs/architecture/staged-disputes.md`) |
| After a ride the driver's phone forgets the rider's name and exact places | #60. What a driver can still find out is listed in `docs/rides/SPEC.md` |
| Drivers are paid 72 hours after the ride instead of 24, unless the rider says sooner that all is good | #61. Approved by the owner for a draft (`docs/decisions/DECISIONS.md`) |
| What happens to a fare after a safety report | Decided: nothing. The hold is gone, a safety report is a note on the person's own phone, and every rider has 72 hours (`docs/architecture/safety-hold.md`). Draft: #61 (program), #62 (app) |
| Backend for the ride app, a public test network, real phones | Not started |

**Known limit in practice mode**: if somebody's clock is set back and then corrected while the app is open, the difference counts as time passed, and a ride can settle early. Found by reading the code, not tried. The programs use the chain's clock.

Nothing is deployed and no real money is held. The sections below describe the state on 2026-12-13, before this work.

---

**Last update**: 2026-12-13 (DOCS-005, after the 2026-12-13 review).
**Current phase**: Phase 0 (CI) / Phase 2 (contract fixes) in flight. Phases are defined in `docs/ROADMAP.md`.
**Review**: `docs/review/2026-12-13-review.md`. **Decisions**: `docs/decisions/DECISIONS.md` (2026-12-13 entries).

## Milestones

From `docs/ROADMAP.md`. Checked only when the exit criteria are met on `main`.

- [ ] Phase 0 — CI green (CI-002 in flight)
- [ ] Phase 1 — Anchor build and test verified, IDLs committed
- [ ] Phase 2 — Contract fixes (CONTRACT-004 in flight)
- [ ] Phase 3 — SDK generated from IDL
- [ ] Phase 4 — Mobile end-to-end on devnet (MOBILE-007 safety fixes in flight)
- [ ] Phase 5 — Off-chain backend and indexer
- [ ] Phase 6 — Dispute v1 (mediator), then jury
- [ ] Phase 7 — Audits and upgrade-authority multisig
- [ ] Phase 8 — Compliance gate
- [ ] Phase 9 — Capped invite-only Las Vegas pilot

The earlier "~35%" figure is withdrawn; it counted scaffolding and unverified code as progress.

## What is true today

- **CI**: `ci-contracts`, `ci-mobile` and `security-scan` have been red on `main` since 2026-07-05; `ci-sdk` skips because `sdk` has no lockfile. Causes: no `Cargo.lock`, so crates needing a newer rustc than the Solana 1.18 tools provide get resolved; archived `actions-rs` and no Solana CLI in the contracts job; an npm-11 lockfile that npm 10 rejects; `--ci` passed to vitest, which does not accept it; `npm audit` failing on Expo 51; the deleted `web` package still in the scan matrix. Details: review B1–B4.
- **Contracts**: the five programs have passed `cargo check` only. `anchor build` has never run in CI and no contract test (`contracts/tests/*.spec.ts`) has ever executed. The review found one critical and six high-severity issues (review K1–K7).
- **Mobile**: 177 vitest tests pass locally, with clean `tsc` and `eslint`. Not run in CI (lockfile problem). Not verified on a device or emulator. `expo prebuild` fails (review P5).
- **SDK**: two TypeScript interfaces; no build output, no lockfile, no tests.

## Stubs that look done

- Sign-in screen (no Privy integration).
- Create-listing screen (no transaction).
- Order actions (buttons without `onPress`).
- Profile buttons.
- Marketplace and orders tabs (placeholders).
- Route-sharing toggle.
- `mobile/lib/supabase.ts` (no-op client).
- `sdk/src` (two interfaces).
- Background safety escalation (task defined but never registered; review P1) and SOS (notifies no one; review P2).

## Active halts

| ID | Workstream | Halt until | State |
|---|---|---|---|
| ADV-F-005 | Collateral slashing | Slashing spec finalized + Legal-reviewed | `slash()` returns `SlashHalted`. |
| ADV-F-006 | Token launch / staker yield | LEGAL-002 securities opinion | No token code. Pilot is no-token (DECISIONS 2026-12-13). |
| ADV-F-007 | Insurance pool | Legal vehicle + funding model | Not implemented. |

## Active deferrals

| Item | Since | Note |
|---|---|---|
| LEGAL-001 — engage counsel | 2026-05-25 | Logged as a 6-hour session deferral; now about 6.5 months. Blocks phase 8. |
| LEGAL-002 — securities opinion | 2026-05-25 | Waits on LEGAL-001. |

## In-flight work

| Branch | Task | Covers |
|---|---|---|
| `feature/CI-002-green` | CI-002 | Phase 0 |
| `feature/CONTRACT-004-security-fixes` | CONTRACT-004 | Phase 2 (rulings 1–3) |
| `feature/MOBILE-007-safety-ci-fixes` | MOBILE-007 | Safety fixes (part of phase 4) |
| `feature/DOCS-005-plan-revision` | DOCS-005 | This status, roadmap, review, rulings |

## Timeline

The May 2026 estimate was mainnet + 2 cities in 14–20 months. It assumed counsel engaged in Sprint 0. LEGAL-001 is still deferred, and engineering stalled for about 5 months (no commits to `main` between 2026-07-06 and 2026-12-13). The 14–20 month estimate restarts from the date LEGAL-001 lifts; no date is committed until then.

## Open owner decisions

Listed with what they block in `docs/ROADMAP.md` ("Open owner decisions"): fee level and recipient; pay/restaurant model; pilot jurisdiction and legal budget; mediator and multisig signers; off-chain stack and evidence storage; jury parameters.

## History

Sprint 0–2 and AUDIT-001/002 detail: `grok_feedback.md`, `docs/sprint-0/README.md`, `docs/sprint-1-2026-05-25.md`, `docs/FABLE_AUDIT_002_REVIEW.md`.
