# BlockAssist v2.1 - Full Specification (Notion-Optimized)

> **Pilot runs no-token (DECISIONS 2026-12-13); token, staking and yield content is halted by ADV-F-006 and is not an offer or projection.** See `docs/ROADMAP.md`.

> **Copy this entire document into Notion for best formatting**

## Overview
BlockAssist is a decentralized gig platform with ~6% fees, USDC escrow, and fair dispute resolution.

### Key Highlights
- Cross-platform (Android + iOS)
- 20% Growth Treasury (vested)
- Revenue-backed yield
- Decentralized dispute system with public viewer

## Architecture
### Smart Contracts
- Registry, Escrow, Collateral, Marketplace, Dispute, Reputation, Governance

### Mobile
- React Native + Expo
- Las Vegas-specific features (Event Matching, Hot Zones, Tourist Mode, Night Mode)

## Tokenomics
**Fee Split (6%)**
- Ops: 1.2%
- Insurance: 1.8%
- Growth Treasury: 1.2%
- veASSIST Stakers: 1.2%
- Usage Airdrop: 0.6%

**Yield**: Variable (Platform Revenue × 40% / veASSIST Supply)

**Stability**: Buyback & burn + Treasury reserve

## Dispute System
- 48h optimistic window
- Dual bonding + evidence
- 85th percentile jury + quadratic voting
- Public outcome voting (1-5 stars)
- Appeals for high-value disputes

## Governance
- veASSIST voting with quadratic weighting
- 30-day timelock on major changes
- Max 8% annual inflation (governance vote required)

## Growth Projections
- Year 1-2: 5k MAU, stable token
- Year 3-5: 50k+ MAU, strong appreciation

**Designed for long-term stability and user ownership.**
