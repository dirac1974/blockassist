# BlockAssist v2.1 — Initial Threat Model

**Owner**: Security Lead (drafted by Claude acting as Security Lead, per `AGENTS.md`)
**Date**: 2026-05-25
**Status**: Initial draft. Updates required as components are designed and implemented.
**Revision 2026-12-13 (SEC-002)**: assets A13–A15, §3.10 (resolver PDA, mediator and config-admin keys, collateral-lock griefing, listing link, future jury oracle), CC-11 (no pause), backlog items 16–20. Pre-audit findings SEC-F-001..011 are in `docs/security/audit-scope.md` §7; key handling in `docs/ops/key-management.md`. To be logged in `docs/decisions/DECISIONS.md` by the PM (§7).
**Revision 2026-12-23 (RIDE-002)**: assets A16–A17, §3.11 (rides program), CC-11 updated for the pause added by CONTRACT-005, CC-12 (reserved program IDs), backlog items 21–23. Same day (RIDE-003, RIDE-004): a jury program holds the jury seat; it draws the reviewers from lists that its operator writes (A17, §3.11, CC-9).
**Scope**: All components described in v2.1 architecture, including off-chain mobile/web clients, on-chain Anchor programs, dispute oracles, and operational infrastructure.
**Method**: STRIDE per component, cross-cutting threats, and an asset-driven supplement (because some threats — e.g., custody loss — are easier to reason about asset-first).

> This document is **not** a substitute for professional audits. It is the engineering team's working risk model, used to prioritize mitigations and scope audit firms. Per `docs/testing/verification-criteria.md`, two independent audits are required before mainnet.

---

## 1. Assets (what we protect)

| ID | Asset | Owner | Loss impact | Notes |
|---|---|---|---|---|
| A1 | USDC in escrow PDA | Order parties | High | One incident can drain protocol; user-visible. |
| A2 | USDC in collateral PDA | Assistant | High | Wrongful slash = consumer-protection event. |
| A3 | USDC in insurance pool | Protocol | High | Drained pool means uncovered losses. |
| A4 | Program upgrade authority key | Multisig signers | Critical | Compromise = total protocol takeover. |
| A5 | User passkey / Privy session | User | High | Loss = locked funds; theft = drained funds. |
| A6 | Assistant identity (KYC PII) | Protocol + user | High | Breach is GDPR/CCPA event. |
| A7 | Reputation state (on-chain) | Assistant | Medium | Integrity affects yield + jury selection. |
| A8 | Dispute oracle output | Protocol | High | Manipulated outcome = unjust resolution. |
| A9 | Off-chain order metadata (IPFS) | Order parties | Medium | Tampering or unavailability blocks completion. |
| A10 | Marketplace listing data | Assistant + protocol | Medium | Front-running or spam degrades UX. |
| A11 | Fee/treasury accounts | Protocol | Medium | Theft of accumulated fees. |
| A12 | $ASSIST mint authority (if token launches) | Multisig signers | Critical | Unbounded inflation. No token in the pilot (DECISIONS 2026-12-13). |
| A13 | Dispute mediator key (`DisputeConfig.mediator`) | Protocol (interim human or MS-MEDIATOR) | High | Decides every open dispute (full escrow + bond, bounded to the two parties). |
| A14 | Config admin keys (`DisputeConfig.admin`, `MarketplaceConfig.admin`) | MS-ADMIN | High | Dispute admin appoints the mediator, so effectively A13; marketplace admin redirects forfeited fees. |
| A15 | Dispute resolver PDA `[b"resolver"]` | Dispute program code | Critical | No key exists; whoever controls dispute-program code (its upgrade authority, A4) controls every disputed escrow and collateral lock. |
| A16 | USDC in ride vaults | Rider and driver | High | One fixed fare ($7–$250) per ride, held by the rides program. |
| A17 | The jury seat (`rides::JURY_PROGRAM_ID`) and the keys of the jury's operator and approver | Jury program; its operator and approver | Critical | Whoever controls the seat decides every disputed fare. Operator and approver together write the lists that reviewers are drawn from; with half of the keys in them, they decide about 74% of disputes. |

---

## 2. Trust Boundaries

```
[User device]                  [Privy infra]            [Solana cluster]
   passkey   ──TLS──►   auth/session   ──tx sign──►   programs + PDAs
       ▲                                                    │
       │                                                    ▼
   [Mobile app]                                       [IPFS network]
   [Web dashboard] ────── RPC/relayer ─────────►   [RPC providers]
                                                  [Indexers / The Graph]
                                                  [Off-chain dispute oracle?]
```

Trust boundaries crossed:
- B1 User device ↔ Privy (TLS, third-party SaaS)
- B2 User device ↔ RPC provider (TLS, third-party)
- B3 Client ↔ Solana cluster (signed transactions; consensus-trusted)
- B4 Programs ↔ IPFS network (content-addressed; pinning provider trust)
- B5 Programs ↔ Dispute oracle (off-chain → on-chain attestation; trust depends on jury design)
- B6 Programs ↔ Circle (USDC freeze authority is implicit cross-boundary)

---

## 3. STRIDE per Component

### 3.1 Registry program

| Threat | Description | Impact | Mitigation |
|---|---|---|---|
| **S**poofing | Attacker registers another user's wallet address | A6, A7 | Require signed attestation linking off-chain identity to wallet via Privy session token; rate-limit registrations per IP |
| **T**ampering | Reputation history modified | A7 | All writes signed by program; no admin write path; replay protection via slot/nonce |
| **R**epudiation | Assistant denies prior bad behavior | A7 | Immutable on-chain history; signed attestation on each order |
| **I**nformation disclosure | KYC PII leaks via on-chain registry | A6 | Store only hash of PII on chain; PII in encrypted off-chain store with access logs |
| **D**oS | Spam registrations exhaust account allocation | A10 | Registration fee in lamports; rate-limit |
| **E**oP | Anyone updates anyone else's record | A7 | Signer check; PDA seeded by owner |

### 3.2 Escrow program

| Threat | Description | Impact | Mitigation |
|---|---|---|---|
| **S**poofing | Attacker initiates escrow as another user | A1 | Require user signature; PDA seeded by user pubkey |
| **T**ampering | Release condition forged | A1 | All state transitions in program code, deterministic; no off-chain "release authority" |
| **R**epudiation | Party claims they never agreed to terms | A1 | Order hash committed on chain at escrow creation; signed by both parties |
| **I**nformation disclosure | Order details visible on-chain to unrelated parties | A9 | Store order hash on chain; details in encrypted IPFS payload |
| **D**oS | Griefing by initiating escrows that never complete | A1 (lock) | Timeout + auto-cancel + cancellation fee; refund to original payer |
| **E**oP | Caller without signer rights triggers release | A1 | Strict signer + PDA constraints; Anchor `#[account]` checks |

Open: optimistic-release challenge window must be defined (ADV-F-003). Until it is, all D and R threats are unmitigated.

### 3.3 Dispute program

| Threat | Description | Impact | Mitigation |
|---|---|---|---|
| **S**poofing | Attacker submits dispute on behalf of another | A8 | Signer check + escrow-party check |
| **T**ampering | Evidence hash replaced after submission | A8, A9 | Hash committed at submission; IPFS content-addressed; reveal must match hash |
| **R**epudiation | Juror claims they didn't vote | A8 | All votes signed; on-chain ledger |
| **I**nformation disclosure | Juror identity revealed pre-vote enables bribery | A8 | Commit-reveal voting; jurors selected via VRF |
| **D**oS | Mass-spam disputes drain juror time | A8 | Dispute fee (refundable on win); cap concurrent disputes per party |
| **E**oP | Single juror finalizes outcome | A8 | Quorum threshold; appeal mechanism |

Open: jury implementation has no existence proof on Solana (ADV-F-004). Until cited or built, this section is aspirational.

### 3.4 Collateral program

| Threat | Description | Impact | Mitigation |
|---|---|---|---|
| **S**poofing | Slash triggered by non-authorized caller | A2 | Only Dispute program can call slash via CPI; verify caller program ID |
| **T**ampering | Slash amount altered | A2 | Amount derived from on-chain rule, not parameter |
| **R**epudiation | Assistant claims they didn't stake | A2 | Signed deposit tx + program-emitted event |
| **I**nformation disclosure | Per-assistant collateral amount reveals income | A2, A6 | Acceptable trade-off given transparency benefits; document in privacy policy |
| **D**oS | Bug locks collateral indefinitely | A2 | Time-bounded withdraw queue; emergency unstake via governance |
| **E**oP | Direct slash without due process | A2 | **HALT (ADV-F-005)** — design before implementation |

### 3.5 Marketplace program

| Threat | Description | Impact | Mitigation |
|---|---|---|---|
| **S**poofing | Listing falsely attributed to another assistant | A10 | Listings signed by lister; reputation tied to listing wallet |
| **T**ampering | Listing terms changed after acceptance | A10 | On acceptance, terms hash committed to escrow |
| **R**epudiation | Lister claims order never accepted | A10 | Acceptance is on-chain tx with signature |
| **I**nformation disclosure | Listing reveals user location/pattern | A6, A10 | Coarse location buckets; off-chain geofence |
| **D**oS | Spam listings | A10 | Listing fee; collateral lockup until expiration |
| **E**oP | Listing taker bypasses fee | A11 | Fee deducted at escrow creation, not at listing |

### 3.6 Off-chain: Mobile app

| Threat | Description | Impact | Mitigation |
|---|---|---|---|
| **S**poofing | Malicious app impersonates BlockAssist | A5 | App-store signing, certificate pinning, deep-link verification |
| **T**ampering | App tampering injects fake tx data | A1, A5 | Show full tx details before sign; Privy enclave for signing |
| **R**epudiation | User denies signing | A1 | Privy session logs; passkey biometric tied to device |
| **I**nformation disclosure | Local state contains plaintext PII | A6 | Encrypted at rest with OS keychain |
| **D**oS | Push-notification abuse | UX | Standard rate-limit at backend |
| **E**oP | Compromised library escalates to signing | A1, A5 | SBOM; dependency pinning; Snyk/Renovate CI |

### 3.7 Off-chain: Web dashboard

| Threat | Description | Impact | Mitigation |
|---|---|---|---|
| **S**poofing | DNS hijack | A1, A5 | HSTS, DNSSEC, CAA records |
| **T**ampering | Supply-chain attack on JS bundle | A1, A5 | SRI on script tags; pinned deps; review-required Renovate |
| **R**epudiation | User says "I didn't click that" | A1 | Wallet sign confirmation; transaction details visible |
| **I**nformation disclosure | XSS leaks session | A5 | CSP strict; framework-default escaping; no inline scripts |
| **D**oS | API abuse | UX | Cloudflare; rate-limit |
| **E**oP | Logged-out user reaches admin route | UX, A11 | Server-side auth check on every API call |

### 3.8 Off-chain: Dispute oracle / juror UI

Out of scope until ADV-F-004 lands an implementation choice. Add when chosen.

### 3.9 Operational: Upgrade-authority multisig

| Threat | Description | Impact | Mitigation |
|---|---|---|---|
| **S**poofing | Phished signer | A4 | Hardware-wallet-only policy for signers; out-of-band confirmation for any tx |
| **T**ampering | Tx payload swapped pre-sign | A4 | Squads-style on-screen verification; documented "what to check" runbook |
| **R**epudiation | Signer denies signing | A4 | All signers identified; on-chain log; insurance |
| **I**nformation disclosure | Signer list public → targets phishers | A4 | Acceptable; transparency outweighs phishing surface |
| **D**oS | One signer goes dark | A4 | Threshold ≤ N−1; warm reserves; on-call rotation |
| **E**oP | Single signer holds majority quorum | A4 | Threshold ≥ 3-of-5; signers from independent orgs where possible |

### 3.10 Dispute settlement and authority model (CONTRACT-004 design, added 2026-12-13)

Design: escrow trusts only the dispute program's resolver PDA; the dispute program rules through an admin-set mediator; cases keyed by escrow; escrow bound to a marketplace listing; collateral locked during open cases (`docs/architecture/escrow-state-machine.md`, DECISIONS 2026-12-13). Finding IDs refer to `docs/security/audit-scope.md` §7.

| Threat | Description | Impact | Mitigation |
|---|---|---|---|
| **E**oP — resolver PDA forged | Attacker gets a `resolve_dispute` / `lock_for_dispute` signature without the dispute program (wrong seeds, wrong `seeds::program`, or a mismatched hard-coded `DISPUTE_PROGRAM_ID` after real IDs are set). | A1, A2, A15 | Seeds + `seeds::program` constraints; unit tests assert hard-coded IDs equal `dispute::ID`; re-run after `anchor keys sync` (SEC-F-007); audit invariant I-5. |
| **E**oP — dispute program upgraded maliciously | Whoever can upgrade the dispute program can sign as the resolver and settle every disputed escrow to anyone allowed by escrow's payee pin. | A1, A15 | Dispute upgrade authority on MS-UPGRADE with the same threshold and time lock as escrow; upgrade monitoring (`key-management.md` §7). |
| **S**poofing / **T**ampering — mediator key compromise | Attacker with the mediator key rules every open case for a party they control (attacker opens orders as customer or assistant against honest counterparts). Funds can only go to the two parties, so theft needs a colluding party account. | A1, A13 | Mediator on MS-MEDIATOR 2-of-3 or interim hardware key with a backup (`key-management.md` §4); MS-ADMIN can `set_mediator` instantly; alert on `CaseRuled` patterns and `MediatorChanged`; pilot per-order caps; ruling allowed only after the evidence deadline (K9). |
| **D**oS — mediator absent or key lost | No ruling in 14 days: `expire_dispute` refunds the customer even after delivery. The same happens if the mediator is a party and is not replaced, or if no case is opened in the first 12 days (`CaseTooLate`). | A1 (assistant side) | Backup mediator; case-age alerts at 7 days; MS-ADMIN swaps the mediator the same day (SEC-F-005; runbook §9.6). |
| **E**oP — config admin compromise | Dispute admin sets a hostile mediator (instant, no delay) or hands the role to their own key; marketplace admin redirects forfeited fees. Any admin can pause inflows. | A13, A14, A11 | Admins on MS-ADMIN 3-of-5; admin ≠ mediator; alerts on the admin, mediator, treasury and pause events; two-step transfer (SEC-F-002); recovery by dispute-program upgrade (runbook §9.4). |
| **D**oS — collateral lock griefing | An open case locks collateral up to the escrow amount for up to 14 days. A customer who wins or reaches the 14-day expiry gets the $10 bond back, so locking an assistant's collateral costs little. | A2 | The assistant can withdraw what is not locked (SEC-F-004, fixed); mediator SLA; bond sizing; monitor repeat openers. Slashing stays halted (ADV-F-005). |
| **T**ampering — listing link | Escrow amount or terms differ from the listing the assistant accepts; a stranger accepts or closes a listing; one listing backs two escrows; listing recreated with the same id at another price. | A1, A10 | Escrow checks lister = `expected_assistant` = signer, listing id, price = amount, mint, Open state; marketplace `accept_listing` only from an escrow-program `Escrow` account; listing closes on accept (invariant I-9). Residual: a listing can expire before acceptance; the customer exits with `cancel_pre_progress`. |
| **D**oS — PDA squatting / id reuse | Pre-creating a case, vault ATA or config. After `close_settled`, a customer can reuse an `order_id`. | A1, A9 | Case seeds bound to the escrow and opener checked; `init_if_needed` with mint/authority constraints for vaults; config `init` gated by upgrade authority; indexer must not treat `order_id` as unique over time (SEC-F-011). |
| **E**oP — config initialiser | `initialize_config` is signed by the current upgrade authority; if a deployer hot key initialises, it picks mint, admin, mediator and treasury. | A11, A13, A14 | Pass vault addresses at init; verify with `scripts/ops/verify-authorities.ts` before and after the authority transfer (SEC-F-009; runbook §4.4–4.5). |
| **S**poofing / **T**ampering — future jury oracle | When the jury replaces the mediator: biased or predictable juror draw (VRF misuse, re-rolls), bribery or collusion, Sybil jurors, stale verdict accounts, a verdict applied to the wrong case, juror rewards creating gambling/securities questions. | A1, A8 | Jury lives inside the dispute program behind the same resolver PDA (no escrow change); VRF with request-before-reveal and no re-roll (CC-9); commit-reveal votes; juror eligibility by collateral/reputation/KYC (ADV-F-009); verdict account keyed by case; separate audit before the mediator seat is retired; counsel review of juror pay (`counsel-brief.md` §4.8). Open until DISPUTE-002/003 designs exist. |

### 3.11 Rides program (RIDE-002, added 2026-12-23)

Design, states, clocks and the attacks tested: `docs/architecture/rides.md` and `docs/architecture/jury.md`. Both programs are refused on every cluster but localnet until the owner decides otherwise. The random draw and the two signatures on the lists exist as drafts.

| Threat | Description | Impact | Mitigation |
|---|---|---|---|
| **E**oP — **operator and approver fill the lists with their own accounts (open)** | Whoever controls half of both lists decides about 74% of disputes, a third about 42%. With one side's help they take the whole fare. One person with both keys is enough, or an approver who signs without looking. | A16, A17 | Slowed, not prevented: a posting needs both signatures, comes a week after the last one, and brings in at most a tenth of each list. From honest lists they decide most disputes of rides booked after 24 days and hold half of the lists after 31, all of it in public. An honest admin can stop it by a new operator. **The first lists have no limit.** The program cannot check who may be a reviewer (`docs/architecture/jury.md` §1). |
| **E**oP — getting round the second signature | Changing lists after approval, using an approval twice, several drafts, comparing with older lists, admin and operator replacing the approver, a dismissed operator's draft. | A17 | Submitted lists are final; the approver signs their hash and they take effect in the same instruction; only the latest posted lists count; only the approver hands over the role, never to operator or admin (`contracts/tests/lists.spec.ts`, `jury.spec.ts`). |
| **D**oS — the approver refuses, or the key is lost | No new lists, for good if the key is gone. Good people cannot join, bad ones cannot be removed. | A17 | Accepted for the draft: the last lists stay in use, so panels go on. An override by the admin would remove the protection. An approver of several people behind one address lowers the risk (`docs/ops/key-management.md` §1). |
| **T**ampering — the draw is steered | A made-up or second valid encoding of a beacon, another round, a repeated draw, lists swapped after the dispute, a role changed once the beacon is out, a third-party account passed as a list. | A16, A17 | The signature of one beacon, whose number is fixed a day ahead, is checked in the program against a fixed key; one accepted encoding; one address per dispute and round; the lists follow from the booking time; no role or caller has a say; beacons come an hour after offers and votes close, in case Solana's clock is behind (`contracts/tests/draw.spec.ts`). The check is our own code without an outside review. **Open until reviewed.** |
| **D**oS — **staged disputes use up the reviewers (open)** | A rider and driver who work together open many disputes. The invited claim seats, at most six at once, and a real panel finds fewer than three people free. The fallback then favours the driver. With 20 + 20 people in the lists, 40 open disputes block about 99% of real panels (16 did when the limit was two). | A16 | Partly: once a dispute ends, anybody can release its claims, also of those who had a seat. While the staged disputes are open the attack works; it locks at least $7 for each and loses only network fees. Six claims at once instead of two make it about three times as expensive, no more. Longer lists help (`docs/architecture/jury.md` §7, `staged-disputes.md`). |
| **D**oS — drand stops or changes its key | No beacon, so no panel. The fallback decides, and it favours the driver. | A16 | None on-chain: a second key or source would be a way round the draw. A new key needs a program upgrade. **Accepted for the draft.** |
| **T**ampering — reviewers approached or bought | The invited are public for about 66 hours. | A16, A17 | Votes stay sealed until voting ends. No pay, no deposit. **Open.** |
| **E**oP — somebody else gives the verdict | A signature as the resolver of `JURY_PROGRAM_ID` divides any fare in `Panel`. | A16, A17 | Only the program at that ID can sign. `contracts/programs/rides/src/verdict_tests.rs` refuses the signed resolver of every other program; CI fails if the constant is not the jury's ID, also behind a build flag. The ID is a placeholder whose key we do not hold (ADV-F-014), and an upgrade can change either program (A4). |
| **T**ampering — votes copied, late or withheld | A reviewer copies a sealed vote, votes after seeing others, or does not open theirs. | A16 | The hash names panel, round and reviewer; nothing opens while a vote can still be cast; an unopened vote stops counting after 6 hours. Whoever holds the salts can still read votes early or hold one back. |
| **D**oS — sponsor's rent locked | A side signs its ATA over to somebody else; nobody could pay it, so the ride could never be closed. | A16 | From 30 days after settling, anyone can pay into any token account that side owns. |
| **E**oP — upgrade key | Replacing the code moves every fare. | A4, A16 | MS-UPGRADE with a time lock before any real money; freezing the program later. **Open.** |
| **T**ampering — no verdict possible | A driver ends a started trip at once and offers nothing. The dispute runs 7 days and the driver is owed the whole fare. | A16 | None on-chain. No real money before a verdict is possible; reputation and safety reports are off-chain. **Open.** |
| **S**poofing — acting for a side, forged verdict | A stranger accepts, cancels, starts, disputes or rules. | A16 | Signer compared with the ride's rider or driver per instruction; resolver seeds with `seeds::program`; tests for each. |
| **T**ampering — changed between reading and signing | The rider rebooks the same `ride_id` for less while the driver accepts; an offer is lowered before it is accepted. | A16 | `accept_ride` names fare and terms; `accept_offer` names the amount. |
| **T**ampering — payout redirection, double payout | A stranger names their own account, another ride's vault, or claims twice. | A16 | Destination always owned by the side; its own associated account unless it signs or 30 days have passed; vault pinned to the ride; amount due is zeroed. |
| **D**oS — fare trapped | A side stays silent, closes its account, is frozen, or the admin pauses. | A16 | Each state has a deadline anyone can use; settling needs no token account; pause blocks bookings only. An issuer freeze of the vault delays payouts until the thaw (CC-3). |
| **R**epudiation — "we never met" | The driver claims a trip that never began. | A16 | Only the rider can sign the start; without it the fare goes back in full after 2 hours. The start proves the rider signed, not that a trip took place. |
| **I**nformation disclosure | Rider, driver, amounts and times are public and linkable (CC-6). An unsalted terms hash would reveal an address or name by guessing. | A6 | No location, name or plate on-chain; terms hash salted with 32 random bytes by the app; payer can differ from the rider. |

---

## 4. Cross-Cutting Threats

### CC-1 — Solana cluster halt

If the cluster halts during an active escrow or dispute window, timeouts misfire. Programs should anchor timeouts to slot or recent-blockhash arithmetic and document expected behavior during halts.

### CC-2 — RPC provider compromise

A malicious or compromised RPC can lie to clients (front-running, censorship). Mitigations: multiple RPC providers, client cross-checks on critical reads, sanity-check tx receipts.

### CC-3 — USDC freeze (ADV-F-001)

Circle can freeze any USDC account. The protocol must continue to function (read, dispute, etc.) when escrow USDC is frozen. Add an `escrow_frozen` terminal state.

### CC-4 — Wormhole/bridge dependency

If any wrapped asset crosses a bridge, bridge compromise = asset loss. Avoid in v2.1 (current architecture is Solana-native).

### CC-5 — Front-running / MEV on order matching

Solana has limited MEV but order-flow auctions exist (Jito). High-value orders may be sniped at match time. Consider commit-reveal or auction-based matching for high-value listings.

### CC-6 — Privacy: deanonymization via on-chain pattern

Repeated escrows between the same wallets reveal relationships. Disclose this in privacy policy; do not market the system as anonymous.

### CC-7 — Sybil-driven economic attack (ADV-F-009)

Without identity primitive: assistant operates N sock-puppet users, completes self-orders, farms reputation, then takes on high-value real orders and absconds with collateral if collateral < expected gain.

### CC-8 — Time / clock skew

Anchor uses `Clock` sysvar. Validators can drift seconds. Don't use sub-minute precision for adversarial timeouts.

### CC-9 — Insufficient randomness for jury selection

`solana_program::clock::Clock` is not random. For rides the jury program checks a drand beacon itself (`contracts/drand`, `docs/architecture/jury.md` §3); Switchboard, named here before, ended its service (`docs/decisions/DECISIONS.md`, 2026-12-23). The delivery escrow has no jury yet.

### CC-10 — Account-rent reclamation

Anchor accounts that get closed prematurely return rent to the wrong party. Verify `close = ...` constraints in every program.

### CC-11 — Pause covers inflows only

Since CONTRACT-005 escrow, marketplace, collateral and dispute have `set_paused`; rides has it too. It blocks new money and new obligations and never a way out (`docs/architecture/escrow-state-machine.md` §11.1). It does not stop an exploit of a running escrow or ride: that needs an upgrade through MS-UPGRADE, delayed by its time lock.

**Mitigations**:
- Pilot per-order and total-value caps, off-chain inflow kill switch, incident procedure in `docs/ops/multisig-runbook.md` §8.
- A dispute pause of more than 14 days decides open disputes for the customer; unpause before that.

### CC-12 — Program IDs that name no program

A hard-coded ID of a program that does not exist is a power waiting for its first holder. `scripts/devnet/cluster-policy.ts` lists each one with a reason, and `set-program-ids.ts --check` fails on any other unknown ID, in CI on every pull request that touches the programs.

---

## 5. Prioritized Mitigations

Order is rough priority for the Security Lead's queue.

1. **Define optimistic-release state machine** (ADV-F-003) — every Escrow STRIDE row depends on this.
2. **Define slashing spec** (ADV-F-005) — Collateral E unmitigated otherwise; HALT item.
3. **Decide upgrade-authority model** (ADV-F-002) — gate to any deployment.
4. **Select dispute oracle / jury implementation** (ADV-F-004) — entire 3.3 + 3.8 depend on this.
5. **Select Sybil-resistance primitive** (ADV-F-009) — gates reputation-weighted yield + jury.
6. **Set up secrets scanning + dependency audit in CI** (CONTRACT-001 / ADV-F-015) — covers 3.6, 3.7.
7. **CODEOWNERS on `docs/decisions/**` and `docs/claude.md`** (ADV-F-012) — process integrity.
8. **Wallet/device runbook for multisig signers** — covers 3.9.
9. **Threat-model live update process** — re-review on each new component design.
10. **Audit-firm shortlist + slot reservation** — per `verification-criteria.md`; firms have 6–9mo lead times.
11. **Bug-bounty platform selection** (Immunefi vs. self-hosted) — pre-mainnet only.
12. **VRF integration plan for jury selection** (CC-9) — Switchboard or equivalent.
13. **Multi-RPC client strategy** (CC-2).
14. **Privacy policy draft incl. on-chain pattern disclosure** (CC-6) — coordinate with Legal Lead.
15. **`escrow_frozen` state design** (CC-3 / ADV-F-001).
16. **Inflow pause** (CC-11 / SEC-F-001) — done in CONTRACT-005.
17. **Mediator custody and liveness** (§3.10 / SEC-F-003, SEC-F-005) — owner picks option A or B in `docs/ops/key-management.md` §4.
18. **Two-step admin transfer + admin events** (SEC-F-002) — done in CONTRACT-005.
19. **Collateral partial withdrawal while locked** (SEC-F-004) — done in CONTRACT-005.
20. **Daily authority verifier + config/upgrade monitoring** (`scripts/ops/verify-authorities.ts`, `docs/ops/key-management.md` §7).
21. **An independent approver of the reviewer lists** (§3.11, A17) — draw, two signatures and slow changes exist as drafts (RIDE-004, RIDE-005). The program cannot check who may be a reviewer; the approver has to. Rides and jury stay on localnet until the owner decides. The drand signature check needs an outside review before real money.
22. **Who holds the rides upgrade key** (§3.11) — before any real fare.
23. **A mediator who is a party**: `open_case` accepts the case and `rule` refuses them, so MS-ADMIN must appoint another before the 14-day window ends; alert on such cases.

---

## 6. Open Questions for the Team

1. Upgrade-authority composition and threshold? (ADV-F-002)
2. Hardware wallet vendor choice for multisig signers?
3. Audit firms shortlist and budget?
4. Bug-bounty platform and payout pool size?
5. KYC vendor (impact on A6 storage and breach scope)?
6. Identity primitive (CC-7 / ADV-F-009)?
7. VRF provider (CC-9)?
8. RPC provider strategy (CC-2)?
9. IPFS pinning service (B4)?
10. Insurance backstop legal vehicle (ADV-F-007)?

---

## 7. Maintenance

This document is reviewed and updated:
- Every time a new component is designed.
- Every time a halt item is resolved.
- Before each audit kickoff (audit firm receives the latest revision).
- At minimum, monthly during Phase 0 / 1.

Each revision is logged in `docs/decisions/DECISIONS.md` with the diff scope.
