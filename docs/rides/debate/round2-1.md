# Round 2: Product & UX

**C1 Fare. Merge; I drop the shared formula.** Protocol is right that drivers should price their own work, and drivers voting on one common fare may raise price-fixing questions (counsel; unverified). But choosing between offers is shopping, and Delivery's `watchOffers`/`chooseOffer` must not become a screen. So each driver sets a rate once, in setup. The app picks the best available driver by a published rule (price, then wait) and shows **one price**. If that driver declines, the next must cost the same or less; otherwise we ask again. The price never rises without a tap. My "community votes on fares" goes.

**C2 Trip start. Word for the car, number for the rider.** I concede that one digit is too weak: a driver guesses it one time in ten.
1. Driver taps **I'm here**. Both phones show **HERON**, so the rider can check the car.
2. Only the rider's phone shows **4827**. The rider reads it aloud.
3. Driver types it.
4. The rider's phone checks it and signs `start_trip`. The rider taps nothing.

The number is made and checked on the rider's phone and never goes on-chain. Five wrong tries lock it. Protocol must confirm that signing without a prompt is possible. Limitation: a dead rider phone means no start. Risk's "we never ask for your code" must become "Only tell your number to the driver in front of you."

**C3 Reporting. Free; Governance's version wins.** I concede $3 after three claims rejected at 0% in 90 days: it targets repetition, not a first complaint. Protocol's 10% bond loses. On $14 it is $1.40, too small to deter abuse, yet it adds a payment step to a complaint.

**C5 Panel. One panel of five, quorum three, median, final.** I concede the second look. Governance also changed my mind on the ballot: if the app suggests $4 back on a $16 ride, neighbours must be able to choose $4. Use five answers, shown in dollars, plus "I can't tell".

My strongest attack is on Governance's tier 1: *claimant silence accepts the last offer*. That takes money from a confused or hospitalised rider for not answering. Claimant silence must go to the panel.

**C7 Cancel and no-show fees. Drop in v1.** `mark_arrived` is only a claim, by Protocol's own table, and someone with a walker can need more than five minutes. The honest cost is unpaid driver trips. So after ten minutes the driver may leave without penalty, and we revisit fees before real money.

**C8 Auto-pay. Keep 24 hours at any fare, with limits.** I concede that silence is not approval. Therefore:
- The receipt says "Paid automatically", never "You approved".
- Remind the rider after one hour and again the next morning.
- If the trip record triggers a tier 0 suggestion, hold the fare and show it. The simulator can do this; the chain cannot see those facts, so Protocol must say how.
- Safety reports never expire.

The remaining risk is one capped fare.

**C9 "I was hurt or felt unsafe". The exact demo screen:**

> **Are you safe right now?**
> **[Call 911]** Opens your phone's dialler. BlockAssist does not contact 911 for you.
> **This is a practice app. No safety team is reading this.**
> In a real service, a trained person would contact you and the driver would be paused.
> Your practice fare has been returned.
> **[Back to my rides]**

No text box: nobody would read it. No "text my family": fictional ride details could frighten them. The dialler is real on phones; desktop shows plain text. Tests check the link and never open it.

**C10.** Fresh `app/`: agreed. But Delivery's 48px target gate should be 56.

**C12 My three cuts**
1. The second panel, its $5 deposit and the blind re-hearings.
2. Cancel and no-show fees.
3. Rule-voting machinery. "Our community" becomes a read-only page of results and rules, marked simulated.

From my own paper I also cut tips, scheduling and family helper. The wheelchair question stays: Risk cites it as a duty (706A.190).

**Not moving:** one price before booking, three-tap booking, free first reports, neighbours deciding first, partial refunds, safety kept from panels.
