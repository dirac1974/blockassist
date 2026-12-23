# Bug bounty plan

**Owner**: Security Lead (drafted by Claude acting as Security Lead, SEC-002). **Date**: 2026-12-13.
**Status**: Plan only. Launching a bounty is the owner's decision (budget, platform contract, terms). No platform has been contacted.
**Gate**: `docs/legal/COMPLIANCE_GATE.md` §8a asks for a security contact before the pilot and §8 asks for a live bounty before mainnet.

---

## 1. Timing

| Stage | What runs |
|---|---|
| Now → pilot | `SECURITY.md`-style contact (email + PGP key) and a `security.txt` on the website; private reports handled under this plan's safe harbor, paid at the owner's discretion. |
| Pilot (capped funds) | Private bounty on a platform, invite-only researchers, payouts sized to the pilot caps (§4). |
| Mainnet | Public bounty; payouts rescaled to total value at risk. |

A bounty starts **after** the first external audit's critical/high findings are fixed, so the bounty pays for what the audit missed rather than for what it already found.

## 2. Platform options (verify terms and fees)

| Option | Notes |
|---|---|
| Immunefi | Largest Web3 bounty platform; common for Solana programs; mediation of disputes with researchers. |
| HackenProof | Web3 bounty platform; private and public programs. |
| Cantina / Code4rena / Sherlock | Contest-style reviews (time-boxed competitive audits); can complement, not replace, a standing bounty. |
| Self-hosted | Policy page + email; cheapest, but no triage help and lower researcher reach. |

Recommendation: self-hosted contact now; a private program on one platform for the pilot; decide public vs private for mainnet after the second audit.

## 3. Scope

**In scope**: the programs deployed at that time (`docs/security/audit-scope.md` §1; rides is not deployed), on devnet and, once live, mainnet; the authority configuration (a way to act as upgrade authority, admin, mediator or resolver without the keys).

**Out of scope**: known issues in `audit-scope.md` §6 and §7; the mobile app and SDK (until phase 4 ships them to users); third-party programs (SPL Token, Squads, USDC); Circle freeze actions; attacks needing a compromised multisig threshold or a compromised mediator key (operational, covered by `docs/ops/`); social engineering of staff; physical attacks; DoS of RPC providers; findings only reproducible on a fork with modified programs; spam of listings that pays the listing fee.

**Rules**: test only on devnet or a local validator; never against mainnet funds of other users; no public disclosure before a fix ships plus 30 days or the owner's written consent; one report per root cause; first valid report wins.

## 4. Severity and payout table (USDC)

Amounts are proposals for the owner, sized for a capped pilot. Critical uses a percentage of funds at risk with a floor and a cap; the cap rises with the pilot's total-value cap.

| Severity | Example in this system | Pilot payout (USDC) | Mainnet payout (USDC) |
|---|---|---|---|
| Critical | Drain or redirect any escrow vault, bond vault or collateral; settle a dispute without the resolver PDA; act as upgrade authority / admin / mediator without the key; permanently lock all escrows | 10% of funds at risk, min 5,000, max 25,000 | 10% of funds at risk, min 25,000, max 250,000 (owner to confirm) |
| High | Steal or lock a single order's funds; bypass the listing link; break mint pinning; bypass a timeout so the wrong party is paid | 2,000 – 5,000 | 10,000 – 25,000 |
| Medium | Grief that blocks a class of users for longer than the protocol windows (e.g. collateral locks beyond SEC-F-004); permanent loss of rent; wrong event data that breaks the indexer's view of funds | 500 – 2,000 | 2,000 – 10,000 |
| Low | Unexpected but contained behaviour, no fund impact | 100 – 500 | 500 – 2,000 |

Payment: USDC to a wallet the researcher names, after OFAC screening of the researcher and the wallet (`docs/legal/counsel-brief.md` §5.6). The researcher must pass KYC for payouts above a threshold set with counsel. Tax forms (W-9 / W-8BEN) as counsel advises.

## 5. Safe harbor

The bounty policy states that good-faith research within these rules is authorised and that the project will not pursue legal action for it. Options to adopt, to be reviewed by counsel before publishing:

- The platform's standard safe-harbor terms (if a platform is used).
- The disclose.io core terms (a widely used template).
- For live exploits on mainnet: the Security Alliance (SEAL) Whitehat Safe Harbor agreement, which lets a whitehat rescue funds to a designated recovery address for a capped reward. Adoption needs the owner and counsel; the recovery address would be the treasury multisig vault (`docs/ops/key-management.md`).

## 6. Triage process

1. Acknowledge within 2 business days; severity call within 5.
2. Reproduce on a local validator; write a failing Anchor test.
3. Fix on a private branch; re-audit by the auditor for critical/high.
4. Ship through the upgrade multisig (`docs/ops/multisig-runbook.md` §6), with the emergency path if funds are at risk (§8).
5. Pay, then publish a post-mortem when the fix has been live 30 days.

## 7. Budget the owner must set

- Payout pool for the pilot (suggested: at least the Critical cap, held in the treasury multisig).
- Platform fee (platforms typically charge a percentage on top of payouts; verify).
- Who triages (Security Lead plus the auditor on retainer for critical/high).
