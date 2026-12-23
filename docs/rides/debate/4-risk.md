# Position 4: Adversarial Reviewer

**Position:** build the ride app as an honest simulation. The danger is not demo code; it is a polished demo a real "grandma" mistakes for a real ride. Engineers' summary for counsel, not legal advice.
Tags: [V] = I read the primary source on 2026-12-23. [U] = unverified. [R] = I reproduced it in a scratch copy.

## 1. What rides add (Nevada)

| Duty | Source |
|---|---|
| Any entity whose app connects passengers to drivers needs a Nevada Transportation Authority permit; I saw no exception for free or "decentralized" service | NRS 706A.050, .110 [V] |
| Application fee $6,000 (up to 100 drivers); $600 for nonprofits serving only elderly or disabled riders | NAC 706A.150 [V] |
| Criminal and sex-offender search (every 3 years), driving record (yearly), age 19+ | NRS 706A.160 [V] |
| Vehicle inspection before use and yearly | 706A.180 [V] |
| Insurance: $1M from acceptance to drop-off; $50k/$100k/$25k while logged in and waiting | NRS 690B.470 [V] |
| Driver photo and plate shown before entry; fare estimate offered; **no cash**; receipt | 706A.200, .170, .210 [V] |
| No discrimination; ask about wheelchair access and refer onward if unavailable | 706A.190 [V] |
| Impairment complaint: **suspend immediately**, then investigate | 706A.290 [V] |
| Records kept 3 years; rider PII disclosed only with consent or narrow exceptions | 706A.230, .250 [V] |
| No fare above filed base rate in an emergency; 12 h driving / 16 h on-call caps | NAC 706A.290, .340 [V] |

- **Disability (federal):** DOJ sued Uber in September 2025 under ADA Title III over service-animal and wheelchair refusals [V, press release].
- **Minors:** I found no unaccompanied-minor rule in 706A. Use 18+ accounts, no unaccompanied minors.
- **Worker status:** 706A.090 limits company control of drivers; NRS 608.0155 sets a contractor test [V]. Applying it, and federal law, is for counsel.
- **Money:** NRS 671.013 covers receiving money for transmission. The agent-of-payee exemption needs the payer's debt extinguished on receipt (671.020(3)) [V]. A refundable escrow appears not to fit. NRS 645A escrow licensing: ask counsel. FinCEN treatment [U].
- **Carpool exemption** (706A.070(2)) covers expense sharing only [V]. Do not design around it.
- Airport permits [U].

## 2. Safety: essential or theatre

**Essential:** photo, plate and car check; a 4-digit start PIN; a large "Call 911" button that opens the phone dialer; sharing through the phone's own share sheet; block and report; a human safety queue.
**Theatre:** an SOS that alerts nobody, "verified" badges without checks, unattended check-ins.

Today's red "Trigger SOS" button (`mobile/app/safety.tsx:173`) only raises a notification on the user's own phone. The screen says so before the session starts (`:114-116`), but beside the button only *after* the press (`:176-180`).

Permitted wording:
- "Calls 911 using your phone. BlockAssist does not contact 911 for you."
- "Sends a text you can edit. It does not update as you move." (until live sharing exists)
- Never: "help is on the way", "contacts alerted".

**A simulated safety button is banned.** In the demo, 911 opens the real dialer or is absent. Apple 5.1.5 says location APIs should not provide emergency services [V].

## 3. Location privacy

- Exact pickup only to the *accepted* driver, and only until the trip ends. Before acceptance: area and distance.
- Live position never on-chain. Salt any on-chain address hash: addresses are guessable.
- Pilot trip records: 3 years, in a restricted store. Current purge is 180 days (`20261213000600_retention.sql:20-27`).

## 4. Abuse cases and cheapest fix

| Abuse | Fix |
|---|---|
| Fake driver, rented account | Manual approval, selfie at go-online, PIN |
| GPS spoofing | Speed checks, PIN start; never pay on GPS alone |
| Off-app cash | "Never pay cash" on the trip screen |
| Fare baiting | Fare locked; changes need rider approval |
| Collusive ratings | Completed trips only; cap per pair |
| Juror harassment | Pseudonyms, no addresses, no contact |
| Elder scams | Block links and "support" names; "We never ask for your code"; no seed-phrase screens |

**The jury must never decide** assault, impairment, crash, discrimination or minor cases. Those go to a human, with immediate suspension. Juries take fares, no-shows, routes and cleaning.

**The current jury spec fails rides.** Appeals need ≥ $50 (`docs/dispute/jury-spec.md` §1) and a case bond is $10 (`contracts/programs/dispute/src/lib.rs:59`). A $12 ride would never reach users, and contesting it costs almost the fare. No ruling in 14 days refunds the customer, so absent jurors reward false claims.

## 5. Security defects

| # | Sev | Defect and exploit | Fix |
|---|---|---|---|
| S1 | High [R] | `20261213000400_rls.sql:67-76` has no state check. The lister reads order notes **before accepting and after cancellation**. Exploit: post a bait listing, collect home addresses | Require accepted, active state; coarse area otherwise |
| S2 | High [R] | `rls.sql:30-31`: anyone sets `is_assistant` on themselves. A "BlockAssist Support" profile became an available assistant | Server-only approval; reserved names |
| S3 | High [R] | `20261213000300_indexer.sql:137`: a case indexed before its order keeps `order_uuid` null forever. Neither party sees it or is notified (`functions.sql:148`), and running account deletion erases evidence mid-case (`retention.sql:42-50`). A 200+ transaction backlog (`indexer-core.ts:123`) could cause it | Backfill on order insert; join on `escrow_pda` |
| S4 | High for safety [R] | `safety-background.ts:108-109` marks SOS "notified" even when the notification failed; it never retries. The "late" state sends nothing, though the screen says "Next prompt in" (`safety.tsx:167`) | Schedule OS notifications at session start; mark only on success |
| S5 | Med [R] | `rls.sql:45-46`: any user can poll every available assistant's name and ~5 km cell | Server-side matching |
| S6 | Med [R] | `rls.sql:82-86`: messaging stays open after completion. Harassment | Close 24 h after trip; block |
| S7 | Med [R] | `20261213000500_storage.sql:7-11`: uploads are uncapped, work after completion and need no metadata row, so deletion misses them | Check state; sweep orphans |
| S8 | Med [R] | `rls.sql:59-90`: a mediator reads every order's details, disputed or not | Limit to assigned cases |
| S9 | Med | `process_deletion_request` is called only by a test: deletion requests are never processed | Scheduled job |
| S10 | Med | `useUserLocation.ts:135-137`: denied permission returns a Strip location. In rides, that is a wrong pickup | Return null; ask for an address |
| S11 | Med | `safety-contacts.tsx:29`: a failed load shows an empty list; adding one contact overwrites the saved ones | Block saving after load failure |
| S12 | Low [R] | `safety-background.ts:117-123`: an SOS press racing a timer tick is dropped. A manual press also says "You missed your check-in" | SOS always wins; separate text |
| S13 | Low | `marketplace-data.ts:137-143` shows order notes without checking the on-chain hash | Verify, as listings do |

Sound: token verification, single-use wallet challenges. Not reviewed: console, dependencies, contracts in depth.

## 6. What software alone cannot finish

| Ask | Honest wording |
|---|---|
| "Decentralized Uber" | "Ride app prototype with test payments; an operator still runs matching and safety" |
| "Self-governed by users" | "Community panel decides fare disputes in this demo, with simulated jurors" |
| "Everyday usable" | "Ready for supervised usability testing" |
| "Error free" | "All listed tests pass; known issues attached" |
| "Grandma can use it" | "Designed for older adults; not yet tested with them", until five are observed |
| "Safe / verified drivers" | Not claimable |

## 7. Gates

1. **Demo (now):** permanent "Demo: no real cars or money" banner, repeated on the confirm button; fictional drivers and plates; no real addresses stored. S4, S10-S12 fixed if those screens ship.
2. **Closed test:** invited adults, test tokens, **no passenger transported** (walk or desk scripts). S1-S9 fixed with regression tests; privacy notice; working deletion.
3. **Pilot (real rides, even free):** counsel sign-off, permit, insurance, driver checks, inspections, staffed safety line, contract audit. Ask counsel about the $600 nonprofit category.
4. **Public:** pilot incident review, accessibility audit with disabled users, second audit, store approval.

## 8. Blockers and trades

**Blockers:** demo banner; no fake SOS; safety cases bypass the jury; S1-S3 before any real user data; no real passenger before gate 3; section 6 wording.
**I would trade away:** on-chain jury for now (a labelled simulation is fine), live trip sharing, background check-in (delete it), surge pricing (delete it), chat (preset messages only), S13, the 14-day window debate.
