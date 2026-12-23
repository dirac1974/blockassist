# Counsel brief — BlockAssist Las Vegas pilot

**Prepared by**: Security & Compliance Lead (drafted by Claude acting as Security Lead, SEC-002), 2026-12-13.
**For**: crypto / fintech counsel, to be engaged when the owner lifts LEGAL-001 (`docs/sprint-0/LEGAL-001.md`, deferred since 2026-05-25).
**Status**: Briefing packet. **Nothing in this document is a legal conclusion.** Every statute, threshold and agency position named here is the engineering team's understanding and is marked *to verify with counsel*. Where we are unsure we say so.
**Gate**: written counsel sign-off is a PILOT gate item (`docs/legal/COMPLIANCE_GATE.md` §8a, ROADMAP phase 8).

---

## 1. The business in plain words

BlockAssist is an app that connects people who want a small errand or delivery done in Las Vegas ("customers") with independent people who do it ("assistants"). The customer pays in **USDC** (a US-dollar stablecoin issued by Circle) into an **escrow** that is a program on the Solana blockchain. When the job is done the money goes to the assistant; if the customer cancels before anyone accepts, or the assistant never delivers, it goes back to the customer; if they disagree, a **mediator** decides.

- **What the escrow holds**: the delivery fee and the tip. The open owner decision is whether it also holds the cost of goods (food, groceries) or whether the customer pays the merchant directly (`docs/ROADMAP.md`, "Pay / restaurant model"). Under the current default the customer pays the restaurant directly and a dispute cannot refund food.
- **How BlockAssist earns**: a fee on orders, level and recipient not yet decided; the pilot may run at **0%** (escrow charges nothing today). There is a $0.05 anti-spam listing fee that assistants get back unless their listing expires unused.
- **No token**: there is no BlockAssist token, no staking, no yield, no investment product (owner ruling 2026-12-13; earlier token plans are halted, ADV-F-006). Earlier pitch material that mentioned a token is being withdrawn.
- **Pilot shape**: invite-only, Las Vegas, per-order and total-value caps, mainnet with real USDC, after audits and this sign-off (ROADMAP phases 7–9).
- **Who signs in**: users sign in through Privy (embedded wallet with passkeys); BlockAssist does not hold users' private keys (to verify: Privy's key-custody model and whether any recovery path gives BlockAssist or Privy control).

---

## 2. Fund flows

```
                      (1) customer funds order
 Customer USDC wallet ───────────────────────────► Escrow vault (token account owned by an escrow program address,
                                                   one per order; no person holds its key)
                                                        │
        (2a) delivery accepted, or 72 h with no         │ (2b) cancel before acceptance, assistant misses the
             complaint on orders under $50              │      7-day deadline, mediator rules for customer,
                    ┌───────────────────────────────────┤      or 14 days pass with no ruling
                    ▼                                   ▼
        Assistant USDC wallet                    Customer USDC wallet

 Dispute bond (min $10 USDC), posted by whichever party opens a dispute case:
   party wallet ──► bond vault (program-owned) ──► winner of the ruling, or back to the opener if no ruling

 Assistant collateral (optional, USDC):
   assistant wallet ──► collateral vault (program-owned) ──► back to the assistant on withdrawal
   (withdrawals blocked while a dispute is open; never taken today: "slashing" is switched off, ADV-F-005)

 Listing fee ($0.05 placeholder):
   assistant ──► fee vault ──► back to assistant on accept/cancel, or ──► BlockAssist fee treasury on expiry

 Platform fee: none today. If added: a share of (2a) would go to a BlockAssist treasury (open decision).
```

Money never passes through a BlockAssist bank account or a BlockAssist-controlled wallet in flows (1)–(2b). Fiat on/off-ramps (buying or selling USDC) happen outside BlockAssist, at exchanges or wallet providers the user chooses (to verify: whether the app will integrate an on-ramp partner).

---

## 3. Who controls the funds, and when (accuracy matters for "non-custodial" claims)

The escrow is often described as "non-custodial". That is only partly accurate, and counsel should judge the description against these facts:

| Power | Held by (planned) | What it can do to user funds |
|---|---|---|
| **Program upgrade authority** (one per program, 5 programs) | BlockAssist multisig, 3-of-5 signers with a 24–48 h time lock (`docs/ops/key-management.md`) | **Everything.** Upgrading the code can redirect any escrow, bond or collateral balance. Today this power is held by people the company chooses. |
| **Mediator** | Interim: a named person, or a 2-of-3 BlockAssist multisig; later replaced by a juror panel | Decides every disputed order: the **full** escrow amount and the bond go to the customer or the assistant. Cannot send money to anyone else. |
| **Dispute admin** | BlockAssist multisig | Appoints and replaces the mediator at any time, so it indirectly decides disputes. |
| **Marketplace admin / fee treasury** | BlockAssist multisigs | Receives forfeited $0.05 listing fees; cannot touch order funds. |
| **Circle** (USDC issuer) | Circle | Can freeze any USDC account, including escrow vaults. |
| Nobody | — | Outside disputes and upgrades, no person can move an order's funds; the program pays only the customer or the assistant as the rules say. |

So: in normal operation BlockAssist does not hold or move user funds, but it **can** (through upgrades), and it **does decide** where disputed funds go (through the mediator). Marketing must not call disputes "decentralised" while the mediator rules (DECISIONS 2026-12-13). An on-chain pause does not exist yet (SEC-F-001).

---

## 4. What we ask counsel

Each question lists our understanding as a starting point only. *All to verify with counsel.*

### 4.1 Money transmission — federal

1. Is BlockAssist (or any affiliate) a **money services business / money transmitter** under the Bank Secrecy Act (31 CFR 1010.100(ff)(5)), given the escrow facts in §3? Our understanding (to verify): FinCEN's May 2019 guidance on convertible-virtual-currency business models (FIN-2019-G001) discusses escrow services, multisig arrangements and "total independent control"; the upgrade authority and mediator powers may weigh toward control.
2. Does any **exemption** fit, e.g. the payment-processor exemption or "integral to the provision of a service" (delivery of the errand) — or does the stablecoin leg take it out?
3. If an MSB: FinCEN registration, AML program, SAR/CTR obligations, recordkeeping, Travel Rule thresholds.
4. Does the answer change if (a) the escrow holds goods money too (pay model b), (b) a platform fee is charged, (c) the mediator is replaced by a jury, (d) upgrade authority is renounced?

### 4.2 Money transmission — Nevada

5. Does the pilot need a **Nevada money transmitter license** (our understanding: NRS Chapter 671, administered by the Nevada Financial Institutions Division; to verify the chapter, current text and whether virtual currency / stablecoins are covered), or does an exemption apply (agent of payee, payment processor, escrow)?
6. Is there any Nevada **escrow agency** licensing (our understanding: NRS Chapter 645A covers escrow agencies, mainly real-estate; to verify whether it can reach this model)?
7. Any Nevada digital-asset or stablecoin-specific rules effective for 2026–2027 (to verify; e.g. any Nevada stablecoin or virtual-currency statute, and the federal stablecoin framework enacted in 2025, if it affects intermediaries using USDC)?

### 4.3 Worker classification

8. Are assistants **independent contractors** under Nevada law? Our understanding (to verify): Nevada has a statutory presumption of independent-contractor status if listed criteria are met (NRS 608.0155); unemployment insurance (NRS Chapter 612) and workers' compensation (NRS Chapters 616A–617) have their own tests; federal FLSA "economic reality" test and IRS common-law test also apply. Earlier briefs cited "NRS 613" — that chapter covers employment practices generally; **verify which chapters actually apply**.
9. Which product features read as **platform control**? List for review: dynamic "surge" pricing in hot zones and during events (mobile app), matching / who sees which listing, the $50 affirmative-accept threshold, delivery deadlines (7-day work timeout), dispute outcomes affecting pay, collateral requirements, ratings/reputation, safety check-in features, any acceptance-rate or "active" status rules. Assistants set their own listing price today (listing price must equal the escrow amount).
10. Required **assistant agreement** terms; arbitration and class-action waiver enforceability in Nevada.

### 4.4 Tax

11. **Sales / use tax** on delivery fees, tips and (if model b) goods in Nevada and Clark County (to verify: Nevada generally taxes tangible goods, not most services; whether delivery charges are taxable depends on how goods are sold). Any marketplace-facilitator obligation if goods pass through escrow?
12. **Information reporting**: Form 1099-NEC / 1099-K / 1099-MISC for assistants, and whether payments in USDC change it; any digital-asset broker reporting (Form 1099-DA) exposure. Thresholds changed in 2025 legislation (to verify current thresholds). Who is the payment settlement entity, if anyone?
13. Nevada business taxes and licences: state business licence, Commerce Tax and Modified Business Tax applicability, Clark County / City of Las Vegas business licences (to verify).
14. Tips: any rule that tips must pass in full to the worker, and disclosure requirements.

### 4.5 KYC, AML, sanctions

15. Even if not an MSB: should we **screen against OFAC** lists at sign-up and before payout (our understanding: OFAC sanctions are strict liability for US persons; to verify)? Wallet-address screening vendors?
16. What **KYC** level for assistants (identity, age 18+, right to work) and customers (none / light / threshold-based)?
17. Bug-bounty payouts in USDC: screening and tax forms for researchers.

### 4.6 Consumer protection and refunds

18. Nevada Deceptive Trade Practices Act (NRS Chapter 598, to verify) and FTC Act §5: what must the app disclose about the mediator, the 72-hour optimistic release under $50, the 14-day default refund, fees, and the fact that disputes cannot refund food under pay model (a)?
19. Are the escrow refund rules adequate as a **refund policy**? Any chargeback-like rights a customer has when paying in USDC (our understanding: Regulation E / EFTA likely does not reach self-custodied stablecoin transfers; to verify)?
20. Arbitration clause / ToS for customers; dispute-resolution disclosures (`COMPLIANCE_GATE.md` §5).

### 4.7 Data privacy

21. Nevada privacy law (our understanding: NRS Chapter 603A covers data security, breach notice and the online privacy notice / sale opt-out; to verify), plus Nevada's consumer-health-data law if any safety/location features count (to verify), and CCPA/CPRA for California visitors.
22. Location data, safety check-ins and emergency contacts collected by the app; retention; law-enforcement requests.
23. Public blockchain: order hashes and wallet addresses are public and linkable (threat model CC-6). What notice is needed? Right-to-erasure for off-chain records.

### 4.8 Future jury payments

24. If jurors (members of the public) are paid in USDC to decide disputes: are they workers, contractors or something else; does paying them make the dispute service a regulated activity; any **gambling / prize** risk if juror selection is random and rewards depend on voting with the majority; tax reporting for jurors. (Not built; jury parameters are an open owner decision.)

### 4.9 Structure

25. Entity, jurisdiction and insurance for the pilot (general liability, crime / cyber cover for the multisig signers, cover for assistants while working).
26. Whether multisig signers personally bear any regulatory exposure, and what agreements they should sign.
27. Marketing review: no investment or yield language; "non-custodial" and "decentralised" wording per §3.

---

## 5. What the team will provide

| # | Item | Where |
|---|---|---|
| 5.1 | This brief and the fund-flow diagram | here |
| 5.2 | On-chain rules in plain language: state machine, timeouts, who can do what | `docs/architecture/escrow-state-machine.md`, `docs/security/audit-scope.md` §2–4 |
| 5.3 | Key management and multisig design (who holds which power) | `docs/ops/key-management.md` |
| 5.4 | Audit report(s) when available | phase 7 |
| 5.5 | Product feature list relevant to worker control (surge, matching, deadlines, ratings), with screenshots | to be compiled from `mobile/` before the first call |
| 5.6 | Proposed KYC / OFAC screening flow and vendor shortlist | to be drafted after §4.5 answers |
| 5.7 | Draft ToS, assistant agreement, privacy policy | to be drafted with counsel |
| 5.8 | Pilot parameters: caps per order and in total, number of users, duration, geography | owner decision at phase 9 start |
| 5.9 | Existing compliance map | `docs/legal/COMPLIANCE_GATE.md` |
| 5.10 | Decision log | `docs/decisions/DECISIONS.md` |

## 6. What we ask counsel to deliver

- A written memo on §4.1–4.2 (money transmission) and §4.3 (classification), with recommended structure changes if needed.
- A list of licences/registrations required before the pilot, with timelines and cost.
- Review of ToS, assistant agreement, privacy policy, marketing copy.
- A signed statement that the pilot structure may proceed (the PILOT gate artifact), or the conditions under which it may.
