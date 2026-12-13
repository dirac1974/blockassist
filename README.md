# BlockAssist v2.1

**Cross-Platform Mobile App** (Android + iOS)

Decentralized assistant platform built with **React Native + Expo** for Android and iOS from a single codebase, with USDC escrow on Solana. Pre-pilot: no mainnet deployment, no real funds.

**Key Features (v2.1, planned)**
- Fully cross-platform (Android 8.0+ and iOS 14+)
- USDC escrow with optimistic release
- USDC-denominated collateral
- Dispute program: protocol mediator first, jury later
- Privy onboarding with passkeys
- No-token pilot; platform fee level is an open owner decision

**Tech Stack**
- Mobile: React Native + Expo (single codebase for Android & iOS)
- Blockchain: Solana (Anchor)
- Wallet: Privy (embedded + external)

**Status**: Phase 0 (CI green) and Phase 2 (contract fixes) in flight — see `docs/status/PROJECT_STATUS.md` and `docs/ROADMAP.md`.

See `docs/claude.md` (agent rules), `docs/README.md` (docs index) and `mobile/` for implementation details.
