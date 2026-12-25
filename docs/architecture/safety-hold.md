# What happens to the fare after a safety report

**Decided on 2026-12-24** (`docs/decisions/DECISIONS.md`): the recommendation, that is no hold, an honest message, and 72 hours for every ride. It is built and merged into `main`, not deployed: the 72 hours in RIDE-013, the rest in RIDE-014 (`docs/rides/SPEC.md`). Questions 2, 3 and 4 below are open, and nothing is built for them.

**Owner of this document**: PM. Second version, 2026-12-24, after two reviews. It was written before the decision, so "today" below means the time before RIDE-013 and RIDE-014. The first version made the fare wait 14 days after a safety report. A reviewer showed that this can point the driver to the person who reported, for the sake of about $14. This version turns it around.

## Part 1: in plain words

**The biggest risk is being recognised.** Only two people were in the car. Whatever the driver sees after a safety report, the driver will know who caused it. So a safety report must not cause anything the driver can see.

**The recommendation**

1. **A safety report changes nothing outside the reporter's own phone.** Nothing goes to the public record, and the other person's screen stays as it was. The app says so honestly: "This report does not stop the payment. Denise is paid on Sunday at 6 pm unless you ask for the fare to wait or for money back. Denise will see that, and will probably know it was you." (The words about waiting appear only if you want the button in question 2.)
2. **Every driver is paid automatically after 72 hours instead of 24.** A rider who needs time only has to do nothing. That looks the same as a rider who forgot to tap "All good".
3. **The rider's name and exact places leave the driver's pages after every ride.** This is being fixed now, whatever you decide. It does not make a driver forget a street.

**What it means for Rose, a rider with a $14.20 fare.** Her ride ends on Thursday at 6 pm and she does not feel safe. She calls 911 or her family, and taps nothing about money. Denise sees an ordinary ride. Rose has until Sunday at 6 pm to ask for money back. If she asks, Denise sees that, and if they do not agree, neighbors decide. They do not learn the safety reason and may say no. If no group of neighbors can decide, Denise gets everything she did not offer to give back. If she does nothing, **Denise gets the full $14.20.** That is the price: safety first, and perhaps $14.20 lost.

**What it means for a driver.** Nobody loses a cent, but money can come two days later. With 8 rides a day at $14.20, up to $341 can be waiting instead of $114, so **$227 more**, if no rider taps "All good". A tap on "All good" still pays at once. A new driver may see no money for the first three days. Because a tap is now worth more to drivers, some will press riders for it at the car door.

**What it does not do.** It does not protect anybody, find out what happened or keep a dangerous driver off the road. Nobody reads the reports today. **Before real rides, people who work with victims must be asked about all of this.** We have not asked anybody yet. And whoever holds the key that can replace the program can change all of these rules.

**The choices**

| | What the driver sees | Time for the rider | Price for the driver |
|---|---|---|---|
| Today, with an honest sentence | Nothing | 1 day | None |
| **72 hours for everybody** (recommended) | Only that the rider has not tapped "All good" yet, as with anybody who forgets | 3 days | Up to $227 more waiting |
| The same, plus a button "I need more time with this fare" | That the rider tapped it | 14 days | A tapped fare comes up to 11 days later still |
| My first version: a pause after a safety report | A pause that points to the rider | 14 days | A paused fare comes 13 days later than today, or 20 with a problem |

**Four questions for you**

1. **72 hours for every ride?** I recommend yes.
2. **Also the button "I need more time with this fare"?** I recommend not yet. Somebody who can tap it can also ask for money back, and somebody in the hospital may be able to do neither. It would be for riders only, the same for every reason, and would first warn: "Denise will see this now, and will know it was you. Wait until you are away from the car."
3. **Should "All good" be possible to take back?** I recommend no for now. Today it pays at once and is final, also when somebody was made to tap it. A delay in the program would show the driver "taken back" within two hours, perhaps while the driver is still near. The app could instead keep the tap on the rider's phone for two hours before it sends it, and nobody would see it being undone. That helps after a mistake, not against somebody who holds the phone. Its price: if the app is closed in the meantime, the driver waits the full 72 hours.
4. **Who will ask people who work with victims, and may that cost something?** I recommend settling this before any real ride. Ask them too whether a victim should get the fare back from a fund, because no rule here does that.

---

## Part 2: technical

### Needed for the recommendation

- **Clock.** `payoutAfterEndedByPerson` goes from 86,400 to 259,200 seconds in `ride-rules.json`, `vectors.json` and `ride-core`. The longest path becomes 3 + 7 = 10 days after the ride, as already for trips the clock ended. `jury` does not change.
- **App.** `safety_report` no longer changes the ride. `safety_hold` leaves `core`, the app and the town, and the unused state leaves `ride-core`. The report stays on the reporter's phone; the town is no longer told (`what: 'unsafe'`). About 50 files mention it, tests included; most of the work is removing code.
- **Wording.** "The fare stays on hold" goes everywhere. So does "Reported as a safety problem" on the driver's page (`app/src/i18n/driver.ts`).
- **"Ended" does not mean "out of the car".** The driver alone can sign `end_trip`. The rider's safety page must therefore keep the car's details and the 911 help after the end, and must not show the report on the next screen.

### Question 3: taking "All good" back

- **On the phone** (nothing in the program changes): the app holds the signed or unsigned tap for two hours and sends it then, if it is open. Until then the page may say only "Denise is paid by Sunday at 6 pm, usually sooner".
- **In the program** (not recommended): a mark that anybody can read. If it is ever built, the two hours must run from the tap and not from the end of the ride, which the driver alone can sign; and taking the tap back must bring a running wait back.

### Question 2: the button, only if you want it

`wait_for_fare(booked_at)`, signed by the rider:
- **Only in `Ended`, before the payout deadline.** So it cannot revive a missed one. Once per ride. The payout deadline becomes `ended_at + 14 days`.
- **Riders only.** A driver could use it as a free threat: "tap All good or wait three weeks".
- **A wait and a dispute never run together.** If the rider opens a dispute, the wait is over and the normal clocks start. The driver cannot open one during a wait.
- **"All good" ends the wait** and pays at once, so a mistaken tap on the button can be undone.
- **Sent when tapped.** No helper service, no durable nonce, no hidden sending.
- **Longest path:** 14 + 7 = 21 days after the ride.

Each new byte comes from `reserved`. `[u8; 63]` does not compile in this Anchor version; the rest has to be split into arrays of up to 32 bytes.

**What remains.** The driver can open a dispute first and so shut out the button; the rider then has the normal dispute. A driver who sees the wait can press the rider to tap "All good". A rider can delay every fare, but still pays, and the rider's money stays locked as long. The later date of a draw gives people who stage disputes more time to prepare.

**Tests:** first and last second of each clock; `confirm`, `finalize`, the button and `open_dispute` in every order; every path settles exactly once and by day 10, or day 21 with the button; after a safety report the public record and the other person's screens are unchanged.

### What the reviews tested and settled

- A patched copy of the program ran 4,000 random rides for each part (72 hours, the button, a delayed "All good") and 4,000 for all together, in an emulator. Every fare was settled once, by day 10, or day 21 with the button. The patch is not in the repository. The delay on the phone was not run.
- **"Report" promises a reader, and nobody reads it.** The button should say "Keep a note on this phone": time, car and plate, for the police if the rider wants. It must be easy to hide and to delete, because the phone may be watched.
- **`ask_panel` need not be refused during a wait**: a wait and a dispute never overlap.
- **Letting a ride lapse instead of cancelling is not always better.** It can take nearly four hours while the driver comes to the door. The app offers the ordinary "Cancel", says that the driver sees it at once, and leaves the choice to the rider.
