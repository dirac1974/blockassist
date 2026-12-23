# Round 2: Risk

**C1 Fare: Product wins, against Protocol and Delivery.** Nevada requires the calculation method to be disclosed (NRS 706A.170) and bars charging anything other than the rates shown in the app (NAC 706A.300). Per-driver offers strain that. The cost: a set price looks like control of drivers, so declining must carry no penalty. The operator sets the formula in v1, and the app says so. Drivers voting on fares, as Product's community page implies, is an antitrust question for counsel (unverified).

**C2 Start: combine all three.**
1. Driver taps **I'm here**. His phone shows the word: HERON.
2. Rider checks word, photo and plate. Her phone shows HERON and four digits. No tap.
3. She reads out the digits; he types them. Five tries.
4. On a match, *her* phone signs `start_trip`.

Product's one digit is a 1-in-10 guess. The digits never go on-chain. Signing without a prompt is unproven. If her phone is dead, the trip stays "not started".

**C3 Reporting: free in v1.** Governance's $3 would hit confused riders first. Send repeat claims to human review. Safety reports never count.

**C4 Panel failure: Protocol wins on-chain.** The chain knows who signed and when. It does not know where the car went. Governance's `recordDefault` turns spoofable GPS, relayed by our server, into a payment. Show it as a suggestion only. Protocol's rule has a hole too: a driver can start, eject the rider, and be paid if the panel fails. So redraw once, then "staff decided". The chain default comes last.

**C6 Jury: I change position.** My labelled simulation undersold the owner's main requirement. The *rules* must be real: draw, exclusions, median and deadlines in `core/`, property-tested. Only the *people* are simulated, and labelled so.
- **Write now:** `ride-core` and the `rides` program, in a lane that never blocks the app.
- **Do not write now:** the `jury` program. While our server picks the pool and sees votes, putting the result on-chain adds the look of decentralization, not the substance.
- Keep the resolver seam. Never fill it with an operator key and call that a jury.

**C7 No-show fee: drop it.** "Arrived" is only a claim.

**C8 Auto-pay: 72 hours, any fare.** Product is right that the $50 cut-off strands drivers. But 24 hours is too short for someone in hospital. "All good" still pays at once. A report by the rider or a helper freezes payment. The report window must never outlast the payout. Safety reports have no deadline.

**C9 "I was hurt or felt unsafe".** Product lists it sixth; it must be first. The demo shows:

> **Are you in danger now?**
> **[Call 911]** opens your phone's dialer
> **[Text my people]** opens a message you can edit
> This is a practice app. **Nobody at BlockAssist will see this or answer you.**
> **[I'm safe. Go back]**

No text box and no upload: we must not collect an assault report nobody reads. Governance's "account paused, fare returned" may appear only as "In a real service, a trained person would…". In a real pilot, that refund comes from the operator, not the driver, or "unsafe" becomes the free-refund button.

**C10 Fresh app: agreed, one objection.** Do not port `safety-background`, as Delivery proposes. Its timing is not guaranteed. Port the lessons: never substitute a location, never overwrite contacts after a failed load.

**C11 Early sight of votes: acceptable in v1 if disclosed.** Governance says "sealed". The published hash proves a vote was not changed. It does not prove nobody looked. The app says: "Neither side, and no other neighbour, can see votes until voting ends. Our computer can." Staff screens must not show open votes.

**C12 Cut three:**
1. Delivery's live adapter over `Listing` and `escrow`. This is the weakest claim: "no contract change". A driver can mark done one second after accepting, and clocks run for days.
2. Community rule voting; show the rules read-only.
3. The second panel. Offer one redraw, then staff.

**I concede**
- Delivery found what I missed: the indexer reads no current events.
- The $50 auto-pay limit is a real harm to drivers.
- Governance is right that partial refunds and user-first rulings beat mediator-first.

**Not negotiable:** the C9 screen and no real passengers before the pilot gate.
