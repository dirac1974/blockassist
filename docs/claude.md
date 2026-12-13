# BlockAssist v2.1 — Project Instructions for All AI Agents

**MUST READ BEFORE ANY WORK**
**Version**: 2.1 (updated 2026-12-13). This is the only agent-rules file; there is no root `CLAUDE.md`.

## Core Philosophy
High-stakes financial protocol. Prioritize soundness over speed. Report state honestly: unverified code is not "done".

## Where to start
- `docs/ROADMAP.md` — canonical phases and exit criteria.
- `docs/status/PROJECT_STATUS.md` — current state.
- `docs/decisions/DECISIONS.md` — rulings; the 2026-12-13 entries are current.

## Mobile App (Cross-Platform)
- **Framework**: React Native + Expo (single codebase)
- **Platforms**: Android 8.0+ and iOS 14+
- **Builds**: Use EAS Build for production Android & iOS releases
- **Testing**: Must test on both Android emulator and iOS simulator

## Non-Negotiable Guardrails
- Decisions are revisable with logged rationale
- Compliance Gate before mainnet
- USDC-denominated collateral
- Anchor primary (Pinocchio later)
- Always update `grok_feedback.md` after commits

## Soundness and CI rules (added 2026-12-13)
- CI must be green before merge. A red or skipped required job blocks the merge; do not merge on local results alone.
- Every contract change lands with an Anchor test that runs in CI and would fail without the change. Tests that pass on any error do not count.
- No token code. The pilot runs no-token (DECISIONS 2026-12-13); token, staking and yield work stays halted by ADV-F-006. No profit, yield or price language in any doc (`docs/legal/COMPLIANCE_GATE.md`).
- Escrow funds in dispute move only through the dispute program (DECISIONS 2026-12-13).
- Do not mark a roadmap phase done until its exit criteria in `docs/ROADMAP.md` are met on `main`.
