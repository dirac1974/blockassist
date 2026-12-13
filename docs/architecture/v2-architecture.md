# BlockAssist v2.1 Architecture

**Owner**: Lead Smart Contract Engineer (with cross-functional inputs).
**Status**: Living document. Originally a one-pager; expanded 2026-05-25 to incorporate dispute-system phased plan and post-ADV-001 corrections. Updated 2026-12-13 (DOCS-005): web mirror removed, storage marked open, dispute status per owner rulings. Delivery order: `docs/ROADMAP.md`.

## 1. High-level shape

- **L1**: Solana mainnet-beta (target). Devnet for everything until audited.
- **Programs**: Anchor 0.30.1 for all on-chain logic. Pinocchio considered only if profiling justifies it post-MVP.
- **Custody asset**: USDC on Solana. Single-stable for MVP; dual-stable (PYUSD or DAI on Solana) evaluated for collateral once primary stack is stable.
- **Off-chain storage**: **open owner decision** (IPFS vs Supabase storage vs other) for order metadata and dispute evidence. Earlier docs assumed IPFS here while the mobile app stubs Supabase; resolved in the roadmap phase 5 design doc. ZK Compression considered for high-volume reputation history.
- **Mobile**: React Native + Expo + Privy passkeys. No web client (the Next.js `web/` mirror was deleted in AUDIT-002).
- **Identity**: Privy session → wallet. Sybil-resistance primitive choice **open** (ADV-F-009).

## 2. Programs

| Program | Status | Notes |
|---|---|---|
| `escrow` | First-pass implemented (CONTRACT-002); fixes in CONTRACT-004 | 8-state machine, USDC SPL CPI, optimistic release + affirmative-accept threshold. Disputed funds settle only via the dispute program's resolver PDA; accept is checked against the marketplace `Listing` (DECISIONS 2026-12-13). Not yet built or tested in CI. |
| `marketplace` | First-pass implemented (CONTRACT-003) | Listing fee anti-spam; create/accept/cancel/expire. |
| `collateral` | Deposit/withdraw only (CONTRACT-003) | Slashing halted (ADV-F-005). |
| `dispute` | Escrow-linked mediator (CONTRACT-004), jury next | Cases keyed by escrow account; only escrow parties open, only while `Disputed`; an admin-set protocol mediator rules for now. Jury (DISPUTE-002/003) replaces the mediator inside this program. Slashing CPI waits on ADV-F-005. See `contracts/programs/dispute/PLANNED.md`. |
| `registry` | Stub only | Reputation/identity primitive choice pending. |

## 3. Custody flow (escrow happy path)

1. Customer calls `init_escrow(order_id, order_hash, terms_hash, amount)`. Per-order PDA + vault ATA allocated.
2. Customer calls `fund_escrow`. USDC moves from customer ATA → vault ATA.
3. Assistant calls `accept_listing`. State → InProgress.
4. Assistant calls `mark_delivered`. State → AwaitingAcceptance. Challenge window starts.
5. Customer calls `accept_delivery`. USDC moves from vault → assistant ATA. State → Completed.
   - OR if amount < $50 and window elapses, any `cranker` calls `finalize_optimistic` for the same effect.
   - OR either party calls `dispute_delivery` during the window → state → Disputed.

Full state machine: `docs/architecture/escrow-state-machine.md`.

## 4. Dispute system — phased plan

Per `docs/adversarial/v2.1-review-deep-dive.md` §B. No production-grade on-chain jury primitive exists on Solana; we build *minimally* and stage growth.

Owner ruling 2026-12-13: the jury is the target; the protocol mediator is the interim, sitting in the dispute program's mediator seat. Roadmap phase 6.

### Phase 1 (MVP, single pilot city)
- **Level-0 mediator**. Admin-set protocol key in the dispute program; never the customer or assistant. Named role inside the team. Public acceptance/rejection rate. SLA.
- Legally and operationally cheap. Appropriate for low order volume.
- Trade-off: not "decentralized" in the marketing sense; honest framing required.

### Phase 2 (second pilot city, higher volume)
- Add level-1 jury for escalations:
  - Switchboard VRF for juror selection from a staked-collateral pool.
  - Commit-reveal voting (closes A.3 bribery via hidden identity).
  - Jury slashing for vote against revealed-evidence consensus.
- Optimistic dispute resolution: assume initial decision; allow escalation that costs more than the gain to manipulate.

### Phase 3 (post-MVP)
- Appellate layer (larger jury or DAO vote) for high-value or repeat-appealed disputes.

Cross-chain Kleros is **not** on the roadmap (bridge risk).

## 5. Collateral & slashing

- USDC collateral, per-assistant PDA.
- Deposit/withdraw implemented (CONTRACT-003).
- Slashing **halted** until spec finalized + Legal-reviewed (ADV-F-005). Interface stub returns `SlashHalted`.
- Spec: `docs/architecture/slashing-spec.md`.
- Slashed funds priority: harmed customer first, insurance pool second. **Never** to ops / burn / juror bounty.

## 6. Insurance pool

**Halted** (ADV-F-007). Legal vehicle + funding model + payout policy must be specified. Funded from 1.8% of fees (token track) or 2.5% (no-token track per `docs/alternatives/no-token-spec.md`).

## 7. Tokenomics

- Pilot runs **no-token** (DECISIONS 2026-12-13). Token track **halted** by ADV-F-006.
- Fee level and recipient: open owner decision. Conflicting figures are listed in `docs/alternatives/no-token-spec.md` §3.0. Escrow currently charges 0%.

## 8. Identity & Sybil resistance

Open. Candidates:
- World ID (proof-of-personhood).
- Privy KYC tier (centralized but legally simpler).
- Reputation+economic-cost (no PoP; collateral scaling per ADV-D-001).

Decision before reputation-weighted yield or jury selection goes live.

## 9. Upgrade authority

Open (ADV-F-002). Default proposal: 3-of-5 multisig with 48h timelock for the first 6 months post-mainnet. Members named before any deploy.

## 10. Operational

- **RPC strategy**: ≥2 providers; client cross-checks for high-value tx reads (CC-2).
- **VRF**: Switchboard (CC-9).
- **Evidence storage / pinning**: open owner decision (see §1).
- **Monitoring**: dashboard with insurance reserve ratio, dispute rate, claim rate, sybil-incident counter.

## 11. What is intentionally NOT in this architecture

- Cross-chain bridges. Solana-native only.
- Multi-asset escrow. USDC only for MVP.
- DAO governance. Foundation governance for MVP; DAO is post-MVP.
- $ASSIST token. Halted (ADV-F-006) until securities opinion. No-token track is shippable in parallel.

## 12. Cross-references

- `docs/adversarial/v2.1-review.md`
- `docs/adversarial/v2.1-review-deep-dive.md`
- `docs/security/threat-model.md`
- `docs/architecture/escrow-state-machine.md`
- `docs/architecture/slashing-spec.md`
- `docs/architecture/mobile-platform-risks.md`
- `docs/alternatives/no-token-spec.md`
- `docs/tokenomics/model.md`
- `docs/legal/COMPLIANCE_GATE.md`
