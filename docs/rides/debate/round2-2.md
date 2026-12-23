# Round 2: Protocol

**C1 Fare. Product wins; I concede the offer list.** A rider should not shop. My `book_ride` assumed a chosen driver, but it needs no extra tap: "Book this ride" approves $14.20, a driver says yes off-chain, then the rider's app submits the booking naming that driver. Who sets the formula? **The operator, today.** The operator setting prices contradicts the repo's own rule (`backend.md` §8) and may count as worker control (counsel's call). Drivers see the fare first and may refuse freely.

**C2 Start. Product's version proves nothing:** both phones show HERON 4, so the driver can already see the number. Merge all three:
1. Driver taps **I'm here**. Both phones show **HERON** and the plate: the right-car check.
2. Only the rider's phone shows a four-digit PIN. The rider reads it aloud.
3. Driver types it.
4. The rider's phone checks it (five tries) and signs `start_trip`. Rider taps: **zero**.

The PIN never goes on-chain. If a relative booked, their phone checks and signs. If that phone is offline, the chain records no start.

**C3 Reporting. Free. I drop my 10% bond.** The free-refund bug is fixed by a better default. Cut Governance's $3 rule too: count rejected claims now, charge only if abuse appears.

**C4 Failed panel. My rule, with an amendment from Governance.** The chain knows who signed what, when, and how much is held. It cannot know where anyone was. `recordDefault` uses GPS, against Risk's "never pay on GPS alone". Use GPS to *suggest*, never to settle. Governance is right that my rule fails Rose: Sam starts, drops her short, the panel fails, Sam gets everything. Amendment: any refund the driver **signed** as an offer becomes the minimum. Silence should send a case to the panel, not count as consent to a GPS estimate.

**C5 Panel. One panel; no appeal in v1.** Five seats, quorum three, median, one redraw. Three answers as Product has them (none, half, all) plus "can't tell". From the report: 24 h to agree, then 12 h seating + 48 h vote + 6 h opening, twice at worst: 156 h, inside my 168 h deadline. Governance's 12 days do not fit. The app must say "This decision is final."

**C6 On-chain. Simulation first, but Risk is wrong to drop the jury.** Order: `ride-core` and simulator, then `rides`, then a **minimal `jury`**: open a panel, commit a vote, open votes, finalize. The operator still picks the panel, and we say so; it cannot cast a vote or redirect the fare. If `rides` is not green in CI by M4, `jury` is what slips. Neither will be deployed here, since we may not create keys. Say "tested on a local validator".

**Delivery's adapter (b) should not be built.** Mapping rides onto listings and escrow has no trip start, driver cancel, half refund or 24 h release, and blocks auto-pay at $50. It cannot give the "same results from both adapters". Target `rides` instead. Delivery's indexer finding is right: fix it first.

**C7 Fees. Drop both in v1.** "I arrived" is only a claim. Count no-shows, move no money. The cost is unpaid driver waiting.

**C8 Auto-pay. 24 h if the driver ended the trip; 72 h if it only timed out.** A hospitalised rider can still lose the refund, so the app must not call this fully safe. **Safety reports never expire**. Governance's "fare returned without blame" needs a key over funded rides. I refuse it: the operator refunds from its own money.

**C11 Votes. Acceptable in v1 if disclosed.** Plain on-chain votes would be public at once. The juror signs the sealed vote; server and phone both keep the opening key. The server can peek or stall, but not forge, and the phone can open the vote itself. App text: "The rider, driver and other reviewers can't see your answer until voting closes. The company running this app can."

**C12 Cut:**
1. Second panel and every deposit.
2. Community voting and stages A-D; show a rules page.
3. Adapter (b) over escrow.

From mine: on-chain ratings, tips, `DriverStats`, cancel and no-show fees.

**I will not concede:** split payouts, rider-signed start, no location on-chain, a timeout out of every state.
