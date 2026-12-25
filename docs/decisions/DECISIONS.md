# BlockAssist Decision Log (Append-Only)

All significant decisions must be logged here with full rationale.

## 2026-05-25 — Initial v2.1 Setup
- Created full project structure after adversarial review
- Added Legal & Compliance role + Compliance Gate
- Switched collateral to USDC
- Removed "locked decisions" policy
- Prioritized Solana-native dispute system

**Rationale**: External review identified existential legal risk and several technical over-specifications. Changes make the project significantly more viable and honest.

## 2026-05-25 — ADV-001: First Adversarial v2.1 Architecture Review

Document: `docs/adversarial/v2.1-review.md`

Halt items established (must be cleared before the listed workstream moves out of Phase 0):

- **Collateral program implementation** — halt until slashing spec is written and Legal-reviewed (ADV-F-005).
- **Token launch / staker yield activation** — halt until securities opinion is delivered (ADV-F-006 / LEGAL-002).
- **Insurance pool implementation** — halt until legal vehicle + funding model are specified (ADV-F-007).

Proceed-with-conditions items: see `docs/adversarial/v2.1-review.md` §1 and §2.

**Rationale**: With contract scaffolding still empty (5 program directories, no business logic), the cheapest moment to surface design holes is now. The three halts protect against the highest-cost failure modes: unjust slashing claims, securities enforcement, and an insolvent insurance pool.

**Reviser path**: Any finding can be challenged by opening a PR that modifies `docs/adversarial/v2.1-review.md` with steel-manned counter-argument, and updating this DECISIONS.md entry.

## 2026-05-25 — LEGAL-001 deferred

**Decision**: LEGAL-001 (engage crypto-specialist law firm) deferred for the 2026-05-25 autonomous work session.

**Context**: PM directive at 09:45 IST authorized a 6-hour autonomous session and explicitly removed legal-outreach work from scope. Mainnet and token-launch milestones depend on LEGAL-001; both will slip by the deferral interval.

**Options considered**:
1. Continue LEGAL-001 in parallel — rejected; PM directive is explicit.
2. Block all sprint work until legal lifts — rejected; mobile/contracts/adv work do not require legal sign-off to progress in Phase 0.
3. Continue non-legal work, freeze legal — chosen.

**Choice**: Continue non-legal work on ADV-001 expansion, mobile, contracts (escrow + marketplace + collateral deposit/withdraw), testing. Halt items from ADV-001 (F-005 slashing, F-006 token launch, F-007 insurance) remain in force.

**Consequences**:
- LEGAL-002 (securities opinion) also pauses, because it depends on LEGAL-001 (engaged counsel).
- Compliance Gate milestones (`docs/legal/COMPLIANCE_GATE.md` §1, §2, §3, §4) cannot advance during deferral.
- Mainnet target slips by the deferral interval.
- Sprint 0 exit criteria revised: legal items skipped, non-legal items proceed.

**Cross-references**: `docs/sprint-0/LEGAL-001.md`, `grok_feedback.md` entry `DEFER-LEGAL-001`. (An earlier reference to `CLAUDE_START_PROMPT.md` was removed 2026-12-13; that file was never committed.)

**Reviser path**: Documented in `docs/sprint-0/LEGAL-001.md` §"Re-entry criteria".

**Approved by**: PM (Grok) 2026-05-25 09:45 IST. Adversarial Reviewer ack: 2026-05-25 (this commit).

## 2026-12-13 — Escrow settled only by the dispute program; protocol mediator now, jury later

**Decision**: Escrow funds in `Disputed` can be moved only by the dispute program, which rules through an admin-set protocol mediator key until the jury replaces it.

**Context**: The 2026-12-13 review (`docs/review/2026-12-13-review.md` K1) found the customer chooses the arbiter per escrow (escrow `lib.rs` :56/:60/:66, dispute `lib.rs` :64/:180), so a customer can name themselves and refund after delivery. AUDIT-002 had flagged this as an open question.

**Options considered**:
1. Keep a per-escrow arbiter, restrict who may be named — still trusts the customer's choice; hard to verify.
2. Protocol mediator key stored in escrow — fixes theft but couples escrow to whoever resolves disputes; the jury would need an escrow change.
3. Escrow trusts only a signer PDA `[b"resolver"]` derived from the dispute program ID; the dispute program decides who rules (mediator now, jury later) — chosen.

**Choice**: Option 3. The mediator is never the customer or the assistant. The jury (DISPUTE-002 VRF draw, DISPUTE-003 quadratic voting) is the next contracts milestone after the mediator path works and replaces the mediator inside the dispute program without changing escrow.

**Consequences**:
- Removes the self-arbitration theft path.
- The mediator is a trusted party during the interim; key custody moves to a multisig in roadmap phase 7.
- Marketing must not call disputes "decentralized" while the mediator rules.

**Cross-references**: `docs/ROADMAP.md` phase 2 and phase 6; CONTRACT-004 (`feature/CONTRACT-004-security-fixes`); `contracts/programs/dispute/PLANNED.md`.

**Reviser path**: Re-open if the jury cannot be built inside the dispute program's resolver seat, or if counsel advises against a protocol-held mediator.

**Approved by**: Owner, 2026-12-13.

## 2026-12-13 — Dispute program linked to escrow

**Decision**: The dispute program is kept and linked to escrow: cases are keyed by the escrow account, only the escrow's customer or assistant may open one, and only while the escrow is `Disputed`.

**Context**: The dispute program had no link to escrow state, never moved order funds, and used seeds `[b"dispute", order_id]` (dispute `lib.rs`:185) that allow squatting and collisions (review K5, K6). Retiring it was an option.

**Options considered**:
1. Retire the dispute program, resolve inside escrow — simpler now, but the jury would later need escrow changes.
2. Keep it unlinked — leaves squatting and no fund movement.
3. Link it to escrow — chosen.

**Choice**: Option 3, so ruling 1's resolver PDA has a real case record behind it.

**Consequences**:
- Removes PDA squatting and cross-customer collisions.
- One extra program in the audit scope (phase 7).
- Dispute and bond timeouts still needed (review K9, phase 6).

**Cross-references**: review K5, K6, K9; CONTRACT-004.

**Reviser path**: Re-open if the jury design needs cases keyed differently (for example batched cases).

**Approved by**: Owner, 2026-12-13.

## 2026-12-13 — Escrow linked to marketplace listing on-chain

**Decision**: An assistant accepts an escrow only against the real `Listing`: lister must equal the assistant, `listing_id` must match, and `escrow.amount` must equal the listing price. Strangers can no longer accept or close listings.

**Context**: `listing_id` was unchecked, the amount was not tied to the price, and marketplace `accept_listing` (marketplace `lib.rs`:337) was callable by anyone and closed the listing, a DoS on every listing (review K4). AUDIT-002 chose customer-approval binding (`expected_assistant`) and asked whether a cross-program `Listing` check was wanted.

**Options considered**:
1. Keep customer-approval binding only — leaves amount/price mismatch and the listing DoS.
2. Read the `Listing` account from escrow and check lister, id and price — chosen.

**Choice**: Option 2.

**Consequences**:
- Closes the listing DoS and price mismatch.
- Escrow now depends on the marketplace account layout; layout changes need coordinated releases.

**Cross-references**: review K4; AUDIT-002 entry in `grok_feedback.md`; CONTRACT-004.

**Reviser path**: Re-open if listings need to support partial or negotiated amounts.

**Approved by**: Owner, 2026-12-13.

## 2026-12-13 — Pilot runs no-token

**Decision**: The pilot runs fee-only with no token, no staking and no yield language. The fee level and recipient remain an open owner decision; no fee is added in code yet (escrow charges 0%).

**Context**: Pitch docs still advertised staking yield and price support despite the ADV-F-006 halt and the `COMPLIANCE_GATE.md` ban on profit language (review D4). Fee figures contradict each other across docs (review D7). LEGAL-002 (securities opinion) is paused with LEGAL-001.

**Options considered**:
1. Keep token track as the plan, no-token as fallback — keeps securities exposure in every pitch doc.
2. No-token pilot, token track halted — chosen.

**Choice**: Option 2. Token, staking and yield documents carry a banner stating they are halted and are not an offer or projection.

**Consequences**:
- Removes yield and profit claims from current materials.
- Fee level, split and recipient must still be decided before phase 9; see `docs/ROADMAP.md` open decisions.
- Token track can only return through LEGAL-002 and a new DECISIONS entry.

**Cross-references**: `docs/alternatives/no-token-spec.md`; ADV-F-006; `docs/legal/COMPLIANCE_GATE.md`.

**Reviser path**: Re-open after a securities opinion is delivered (LEGAL-002).

**Approved by**: Owner, 2026-12-13.

## 2026-12-13 — Expo SDK 51 advisories allowlisted in CI audit

**Decision**: Expo SDK 51 advisories that have no in-place fix go on a documented allowlist in the CI audit gate; upgrading the Expo SDK is a separate planned step.

**Context**: `security-scan` fails `npm audit` at high on Expo 51; after `npm audit fix`, about 4 critical and 29 high remain that need major upgrades (review B3). The SDK upgrade also has to resolve the Privy peer dependency pull of SDK 57 modules (review P5).

**Options considered**:
1. Lower the audit threshold — hides new advisories too.
2. Upgrade Expo now — large change mixed into a CI fix.
3. Named allowlist with reasons, everything else still fails — chosen.

**Choice**: Option 3.

**Consequences**:
- CI can go green while new advisories still fail the build.
- Known advisories stay in the app until the Expo upgrade (roadmap phase 4).

**Cross-references**: review B3, P5; CI-002 (`feature/CI-002-green`).

**Reviser path**: Remove the allowlist when the Expo SDK upgrade lands; re-open if an allowlisted advisory becomes exploitable in our usage.

**Approved by**: Owner, 2026-12-13.

## 2026-12-13 — PROPOSED: jury spec defaults (awaiting owner sign-off)

**Status**: PROPOSED. Not approved. No jury code until the owner signs the checklist in `docs/dispute/jury-spec.md` §13.

**Proposal**: Mediator rules first; the losing party may appeal escrows ≥ $50 to a jury of 5 drawn with Switchboard On-Demand randomness from a KYC-verified, stake-less pool (attester-posted merkle root per epoch). Commit–reveal, simple majority (≥ 3 of 5 overturns, otherwise the mediator's ruling stands); quadratic voting not used because with equal credits on one yes/no question it equals majority. Flat $6 juror fee, appeal bond max($30, 10%), penalties are withheld pay and cooldowns (no slashing, ADV-F-005). Fits escrow's 14-day window; escrow unchanged (settles through the resolver PDA).

**Context**: Roadmap phase 6 step 2 blocking decisions (jury size, eligibility, randomness, vote curve); ADV-F-009 / CC-7 (Sybil), CC-9 (randomness), deep-dive §A.3 and §B.

**Options considered**: see spec §1 (appeal vs jury-first vs jury-only), §2 (KYC vs phone vs reputation vs bond), §4 (Switchboard vs ORAO vs slot hash), §6 (QV vs majority), §8 (14 vs 21-day window).

**Cross-references**: `docs/dispute/jury-spec.md`; `contracts/programs/dispute/PLANNED.md`; `docs/ROADMAP.md` phase 6.

**Reviser path**: Owner signs, amends or rejects items D1–D12 in the spec; this entry is then replaced by an approved entry.

**Approved by**: Not yet (awaiting owner).

## 2026-12-23 — Rides first, with fare disputes decided by users

**Decision**: The product becomes a ride app at one fixed price. A new `app/` and `core/` replace `mobile/`. Fare disputes on rides go to five users, with no company mediator. The app is labelled practice mode until real rides are allowed.

**Context**: The owner asked on 2026-12-23 for a decentralized ride service whose users govern disputes, simple enough for a non-technical older person, and gave authority to re-evaluate and carry out the plan. The repository held a delivery marketplace with a mediator.

**Options considered**: extend `mobile/` or start `app/`; panel vote yes/no or by amount; mediator first or panel only; bid, surge or fixed price. See `docs/rides/debate/`.

**Choice**: The detailed rules were settled by the analysts' debate and the project lead under that authority. The owner has not reviewed each number. They are in `core/rules/ride-rules.json`.

**Consequences**:
- For rides this departs from the rulings of 2026-12-13 that place a mediator first. Those rulings still hold for the delivery escrow.
- `mobile/` is retired in its own pull request, not here.
- Real rides wait for roadmap steps R3 to R7.

**Reviser path**: Change `core/rules/ride-rules.json` and its test vectors, with an entry here.

**Approved by**: Owner for the direction (2026-12-23). Detailed rules: project lead, open to the owner's change.

## 2026-12-23 — On-chain panel for rides: draft approved, random draw to follow

**Status**: APPROVED as an unmerged, undeployed draft pull request. Not approved for merging, deployment or real money.

**Approved by the owner (2026-12-23)**, for rides only:
- D1: no mediator first. A ride dispute goes straight to five neighbors.
- D2: no $50 minimum.
- D8: a refund may be a share of the fare.

**Accepted for the draft only** (owner, 2026-12-23, asked separately because the first question had left them out):
- D5 and D6: no random draw and no published pool yet. The operator names the five reviewers, so an operator who seats five accounts of their own decides the refund. **The random draw is built next.**
- D3: nothing on-chain checks who may be a reviewer.
- D4: no alternates. Three opened votes are enough and the middle one wins; one redraw, then the seven-day fallback.
- D9: reviewers are not paid.

**Condition**: the program stays blocked from every cluster but a local validator until both the draw and a check on who may be a reviewer are in place.

**Until then**: the practice app simulates the panel on the device only. A ride dispute on-chain ends only by a signed offer, by one side giving up, or by the seven-day fallback. A driver who ends a started trip at once and offers nothing would be owed the full fare. `rides` must not hold real money.

**Approved by**: Owner, 2026-12-23, within the limits above.

## 2026-12-23 — Random draw for ride panels: four changes to the jury checklist

**Status**: APPROVED for a draft pull request. Not approved for merging, deployment or real money.

**Context**: The owner asked for the random draw to be built next. Switchboard, named in D5 of `docs/dispute/jury-spec.md` §13, ended its service on 2026-09-25, so D5 cannot be followed as written.

**Approved by the owner**, for rides only:
1. D5: random numbers come from drand, a free public beacon, checked inside the jury program. If that does not work on Solana, ORAO, the checklist's fallback, is used instead.
2. D4: ten people are invited for the five seats, instead of four alternates. The single redraw stays.
3. D6: the full lists of reviewers are public and on-chain, instead of a merkle root. The operator has no right to strike a reviewer from a case.
4. Smallest pool: 20 riders and 20 drivers, instead of 15 people in total.

**Told to the owner with the question**: our own code that checks drand needs an outside review before real money. The draw does not limit who gets on the lists: somebody who controls half of them wins about 74% of disputes.

**Still open, for the owner**: how fast the lists may change, who independent of the operator approves them, which eligibility rule holds (D3 and `core/rules/ride-rules.json` disagree), whether the seven-day fallback should still favour the driver when no panel was possible, reviewer pay (D9), and any spending.

**Condition, unchanged**: `rides` and `jury` stay blocked from every cluster but a local validator until the draw and a check on who may be a reviewer are in place.

**Approved by**: Owner, 2026-12-23.

## 2026-12-23 — Who gets on the reviewer lists: three protections

**Status**: APPROVED for a draft pull request. Not approved for merging, deployment or real money.

**Context**: The random draw stops anybody from choosing who sits on one ride. It does not limit who is on the lists. Somebody who controls half of them wins about 74% of disputes.

**Approved by the owner**, for rides only:
1. Slow changes: the lists change by at most 10% a week, checked on-chain. From an honest list, taking over half would need about seven weeks, in public. The owner was told that this also slows honest growth.
   **Correction, 2026-12-24**: the owner was told seven weeks, and that is wrong. If operator and approver are both dishonest, they can add their own people and remove honest ones at the same time. In the simulation (`contracts/ride-core/tests/take_over.rs`) they hold half of each list after about four weeks (day 28) and then decide about three of four disputes. **That is a lower bound.** If helpers also stage disputes that keep honest reviewers busy, a fifth of each list is enough: with 16 staged disputes they decide about 68% of real ones on lists of 20 + 20, for rides booked from day 10 on; on 100 + 100 it takes about 60 staged disputes for half (`docs/architecture/jury.md` §1). The owner has to be told and may want a slower limit or a remedy against staged disputes (`docs/architecture/staged-disputes.md`).
2. A second approver: every list needs the signature of somebody independent of the operator, ideally chosen by riders and drivers. The owner names this person later.
3. One eligibility rule: verified identity, an account at least 30 days old and 5 completed rides (D3). It replaces the 14 days and 3 rides in `core/rules/ride-rules.json`. The program cannot check it; both signers vouch for it.

**Also told to the owner**: the limit of four cases in 30 days no longer counts finished disputes, because staged disputes could otherwise use up every reviewer. Staged disputes still block panels while they are open.

**Still open, for the owner**: who the second approver is, whether the seven-day fallback should still favour the driver when no panel was possible, a limit on open disputes per person, reviewer pay (D9), and any spending.

**Condition**: `rides` and `jury` stay blocked from every cluster but a local validator. These protections do not lift that by themselves; the owner decides.

**Approved by**: Owner, 2026-12-23.

## 2026-12-23 — Accounts, connection to the programs, invitations: in this order

**Decision** (owner, 2026-12-23): three steps, in order. (1) Sign-up and wallets with test money, using a stand-in for the wallet service. (2) Connect the app to the ride and jury programs on a test computer. (3) A plain "invite a friend" link.

**Limits told to the owner**: no real money, no account with a wallet service and no payment. A real service needs an account in the owner's name. No cash rewards for invitations: they attract fake accounts, which could also be used to get onto the reviewer lists.

**Choices by the project lead**: people sign in with a phone number or an email address and a code. The wallet is made without being mentioned; people see dollars. Screens use the ports `SignIn` and `Money`; a real service replaces `WalletService` in `app/src/adapters/wallet/`.

**Approved by**: Owner for the three steps and their order. The choices are open to the owner's change.

## 2026-12-24 — Six open cases for a neighbor instead of two; a safety hold is to be designed

**Status**: (1) APPROVED for a draft pull request. (2) APPROVED as a design only. Neither is approved for merging, deployment or real money.

**Context**: Before asking, the owner was told that the seven weeks named earlier for a take-over of the lists were wrong: about four weeks if both signers are dishonest, and with staged disputes most disputes about rides booked from day 10 on, on lists of 20 + 20 (`docs/architecture/staged-disputes.md`).

**Approved by the owner**:
1. The draft `jury` program lets a neighbor hold six open cases at once instead of two. The owner was told that this makes the attack about three times harder and does not stop it.
2. A hold on the fare in the `rides` program after a safety report is designed and shown to the owner. Nothing of it is built before the owner has seen the design and agreed.

**Choice by the project lead, open to the owner's change**: the second limit, four unsettled cases in 30 days, becomes twelve. With four nobody could hold six; twelve keeps the present ratio of two to one.

**Recommended to the owner, not decided**: first lists of about 100 riders and 100 drivers. The program's minimum stays 20 and 20.

**Still open, for the owner**: who the second approver is, whether the seven-day rule should still favour the driver when no panel was possible, reviewer pay (D9), the order and time of merging, and any spending.

**Approved by**: Owner, 2026-12-24, for the two numbered points.

## 2026-12-24 — A driver's phone forgets the rider, and a hold gives no reason

**Status**: Two privacy faults fixed in a draft pull request (RIDE-012). Not approved for merging or deployment.

**Context**: A review found that after a ride the driver kept the rider's first name and both exact places, often the rider's home. It also found that a driver whose fare was on hold read "It was reported as a safety problem". Two people were in the car, so that names the one who reported.

**Choices made for this draft, open to the owner's change**:
1. When a ride is over, the driver's phone erases the rider's name, both places, the way and what the rider needed, in what it saves too. The area of the pickup, the distance, the fare and the times stay. The driver reads "your rider".
2. The rider keeps the driver's name, car and plate. That protects the rider.
3. What a rider wrote about a problem is erased from the driver's phone when the problem is settled. Words about something left in the car stay, because the driver needs them to give it back.
4. Whoever did not report reads that the fare is on hold, that the app cannot say more, and that in practice nobody looks at it. This holds for riders and drivers. The hold itself is unchanged.
5. Without contact, or signed out, the phone waits until the last moment the ride could still be open under the rules, and then erases it. That is up to 16 hours with the test program. Earlier could take the pickup from a driver who is still on the way.
6. The safety page of a ride on hold leaves out what a report does to a fare, for whoever did not report. It would be the reason in other words.

**Not solved by this**: the driver can remember, take pictures of the screen, and look into the history of their map app. On the public record the rider's address, the fare and the exact times of every step stay for ever, and the same rider can be recognized there again. A hold without a reason still lets a driver guess. In a browser, directions open as a Google Maps address with the exact point, which stays in the browser's history. The full list is in `docs/rides/SPEC.md`.

**Still open, for the owner**: whether a hold may be visible to the driver at all (`docs/architecture/safety-hold.md` recommends that it is not), whether a rider should use a new address for every ride, and how long words about a lost item may stay.

## 2026-12-24 — No hold after a safety report; drivers are paid after 72 hours

**Status**: APPROVED for draft pull requests. Not approved for merging, deployment or real money.

**Approved by the owner**, after a summary of `docs/architecture/safety-hold.md` with its price for riders and drivers:
1. The draft app no longer puts a fare on hold after a safety report. It says honestly that the payment goes on.
2. In the draft `rides` program a driver is paid automatically 72 hours after the ride instead of 24, unless the rider says sooner that all is good.

**What the owner was told**: a rider who does nothing still pays the full fare; neighbors who decide about money do not learn the safety reason; a driver with 8 rides a day can have up to $227 more waiting; some drivers may press riders for the tap.

**Asked, not answered, so not built**: a button "I need more time with this fare" (recommended: not yet), taking "All good" back (recommended: not for now), and who asks people who work with victims, and whether that may cost something. That last point has to be settled before any real ride.

**Still open, for the owner**: the second approver, whether the seven-day rule should still favour the driver, reviewer pay (D9), first lists of about 100 + 100, merging, and any spending.

**Approved by**: Owner, 2026-12-24, for the two numbered points.

## 2026-12-24 — The owner's answers at the pause: merging, second approver, neighbor pay, first lists

**Status**: DECIDED as written below. No deployment, real money, key, provider account or spending is approved by this.

1. **When to merge**: the owner leaves the strategy to the project lead ("whatever you recommend as the best strategy"). The lead's choice: first fix the three small two-tab faults named in `docs/status/HANDOFF.md`, have the fix checked by somebody else, and see green CI on every pull request. Then merge #48 to #56, #58, #57, #59 to #62 into `main` one after the other, each with a merge commit and never squashed, because each branch builds on the one before. Stop at the first red check. A merge deploys nothing: the only deploy workflow is started by hand. Not started yet, because the owner paused the work.
2. **Second approver of the lists**: stays a separate role, held by the owner for now, until somebody is assigned. The `jury` program wants a key that is neither the admin's nor the operator's. Lead's note: while one person holds both roles, the second signature protects against a stolen key, not against that person. It does not count as an independent approver, and the rule stands that no real money goes in while one operator fills the lists.
3. **People who work with victims**: the owner will ask an attorney first. Nobody is contacted until then. Still needed before any real ride.
4. **The seven-day rule**: open. The owner asked for an outline and will decide after reading it.
5. **Neighbor pay and first lists**: yes to both. Pay is expected to be small. The first lists should have about 100 riders and 100 drivers; the program's minimum stays 20 and 20. How much, who pays it and when is not decided, and nothing is built: it needs a proposal first, and belongs on the attorney's list.
6. **"I need more time" and taking "All good" back**: left out for now, as recommended.

**Approved by**: Owner, 2026-12-24.

## 2026-12-25 — The seven-day rule stays; the work goes on; merging into `main`

**Status**: DECIDED as written below. No deployment, real money, key, provider account or spending is approved by this.

**The owner's words**, after an outline of the seven-day rule with four options and the lead's plan: "We can go with your recommendation on everything for now".

1. **The seven-day rule stays as it is.** If a ride has started and neighbors could not decide within seven days, the driver is paid the fare minus the highest refund the driver has offered. The other options were a full refund, half each, and waiting for a third group.
   - **Why**: the ride did take place, and with a full or half refund anybody could ride free or cheaply by reporting while neighbors are scarce. New accounts cost nothing.
   - **The case against it, which the owner was told**: a driver who did wrong can offer nothing and hope that no group decides.
   - **Goes with it**: first lists of about 100 riders and 100 drivers before real rides, and counting how often the rule is used. Look at it again with those numbers. "For now" is part of the decision.
2. **The work goes on**: the small two-tab faults are fixed and checked by somebody who did not write the fix. Then the fifteen pull requests are merged into `main` in the order of `docs/status/HANDOFF.md`, stopping at the first red check.
3. **Neighbor pay**: the proposal is in `docs/rides/neighbor-pay.md`. Its figures are new to the owner and not approved. Nothing is built or paid before the owner and an attorney have answered.

**Approved by**: Owner, 2026-12-25, for points 1 and 2.
