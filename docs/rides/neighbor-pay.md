# Paying the neighbors who decide: a proposal

**Status**: PROPOSAL, 2026-12-25. The owner has said yes to a small payment in principle. How much, who pays and when is not approved, nothing is built, and an attorney has to see it first. No money may be paid on the basis of this page.

## In short

- **$1 for each case**, the same whatever the neighbor answers.
- **Paid by the project**, from a small fund with a fixed limit a month. Suggested for a first trial: $100.
- **Paid when the case is over**, to everybody whose vote counted or would have counted.
- Riders and drivers pay nothing extra, and a refund never gets smaller because neighbors were paid.

## How much

The app says a case takes about 4 minutes. That is an estimate; nobody has measured it with real people.

| Pay for a case | One group of 5 | Two groups | Per ride, if 1 in 400 is disputed | Per ride, if 1 in 50 is |
|---|---|---|---|---|
| **$1** | **$5** | **$10** | **1.25 cents** | **10 cents** |
| $2 | $10 | $20 | 2.5 cents | 20 cents |
| $3 | $15 | $30 | 3.75 cents | 30 cents |

"Per ride" counts one group for each dispute. How many rides will be disputed is unknown; both rates are assumptions.

A neighbor can take at most 12 cases in 30 days, so nobody gets more than $12 in 30 days at $1. It is a thank-you, not an income, and the app must not present it as one.

Practice mode shows a $1 ride credit today. Real pay should be **money, not ride credit**: half of the neighbors are drivers, who may never book a ride.

**What would change the amount**: whether people answer. If fewer than 7 in 10 of those with a seat vote in a trial, try $2. Nobody knows yet whether $1 changes anything.

## Who pays

| Who | For | Against |
|---|---|---|
| **The project, from a fund with a limit** (proposed) | Nobody thinks twice about reporting a real problem. The cost is known in advance. The ride program does not change | Somebody has to fill the fund. It does not pay for itself |
| A few cents of every fare | Pays for itself once there are many rides | The app takes nothing from fares today and says so. Everybody pays for the disputes of a few. May raise legal questions |
| Whoever loses | Feels fair | Most verdicts are in between, so often nobody has "lost". A rider with a real problem may be afraid to report it |
| Whoever reports, as a deposit | The only one that makes staged disputes cost money for good (`docs/architecture/staged-disputes.md`) | Hits honest riders first. Somebody with a $7 ride and a real problem would have to risk money |

A few cents of every fare is the natural second step once a trial shows what disputes really cost. It would be a new decision.

## When, and for what

1. **When the case is over**, not when somebody says yes. Whoever takes a seat and does not vote gets nothing.
2. **The same for every answer.** Never more for voting with the majority: people would then guess what others say instead of what they think is fair.
3. **Also if rider and driver settle while the neighbors are voting**, for whoever had already sent a vote. They have done the work.
4. **Also if too few vote.** Those who did vote are paid; it is not their fault.
5. **If the fund is empty**, the app says so before anybody says yes. Nobody is promised money that is not there.

## What can go wrong

- **Staged disputes to collect the pay.** Two accomplices report rides that never went wrong, and friends of theirs on the lists collect. The draw is random, so most of the money would go to honest neighbors, and nobody can collect more than $12 in 30 days. The monthly limit caps the damage. It also means that such an attack can empty the fund for everybody else.
- **People join the lists for the money.** At $1 this is unlikely. Everybody on the lists still needs a verified identity, 30 days and 5 rides.
- **Pay from the project looks like influence.** That is why it must not depend on the answer, and why the rule should be public.
- **The public record.** A payment on a public chain shows for ever that an address decided a case. Votes are already public once opened, so this adds little, but people have to be told.

## For the attorney

1. Does paying make the neighbors workers or contractors of the project, and does the amount matter?
2. Which tax papers are needed at up to $12 in 30 days for each person?
3. Does it matter that the project pays the people who decide? Does it change what their decision is worth in law?
4. Does paying in dollar coins bring rules of its own?
5. Would a few cents from every fare change the answer to whether the project is a money business?

These go with the questions in `docs/legal/counsel-brief.md`. The other one waiting is who may review the safety pages.

## If the owner agrees

Nothing until the attorney has answered. Then, first in the draft with test money only: a separate fund with a monthly limit, a payment that the `jury` program allows once for each vote, the honest line in the app when the fund is empty, and an independent review. `rides` stays as it is.

**The questions for the owner**: is $1 a case right, may the project pay it, and is $100 a month the right limit for a trial?
