# Staged disputes: what could be done

**Owner**: Lead Smart Contract Engineer
**Date**: 2026-12-24
**Status**: the owner approved **six claims at once** for a draft pull request on 2026-12-24 (`docs/decisions/DECISIONS.md`). It is built in the programs on `main`, not deployed, and tested on a local validator in CI. Nothing else here is decided or built.

**It raises the price of the attack about three times. It does not stop it.**

**The problem** (`jury.md` §1, §7): two people who work together book rides with each other and dispute them. Honest reviewers use up their claims there: two each when this was written, six now. A real dispute then gets a panel of accomplices or none, and without one the fallback favours the driver. Each staged ride locks $7 or more for some days. The money comes back; only network fees are lost.

## A limit on open disputes

**What the program knows** is keys: the rider, the driver, who asks for the panel, and when. It could keep a small account for each key with the number of its disputes that wait for a panel.

**How it would have to work**, so that it takes nobody's right to a panel:

- **It counts whoever asks for the panel, not both sides.** If it counted both, a dishonest driver could fill the own limit with staged disputes. Every real rider would then be refused a panel, and the fallback would pay the driver.
- **Either side can ask, on the own count.** If one side is at the limit, the other can still ask.
- **Above the limit a dispute waits, and its 7 days stand still.** They start when it gets its turn. Refusing it instead would push an honest person into the fallback. Today anybody can call the panel once the 24 hours to agree are over; such a call would count for whoever opened the dispute, and wait too.
- **The price is time**: with a limit of 1, somebody with three real disputes may wait up to two weeks for the last one, and that fare stays locked. The other side can end the wait by asking itself.

**Who gets round it: anybody, with new keys.** Booking needs no place on a list and no age. A key costs nothing; a new pair needs only network fees, and the same $7 for each ride as before. Each pair can have twice the limit open, because either side can ask. This is what helpers then reach, with accomplices in 20% of the lists: real disputes they decide / without a verdict. Without staged disputes it is 17 to 18 / 0%. The table was made with two claims at once.

| Limit | Lists | 2 pairs | 10 pairs | 20 pairs |
|---|---|---|---|---|
| 1 | 20 + 20 | 22 / 0% | 72 / 19% | 59 / 40% |
| 2 | 20 + 20 | 35 / 1% | 59 / 40% | 58 / 42% |
| 3 | 20 + 20 | 54 / 5% | 58 / 42% | 57 / 43% |
| 1 | 100 + 100 | 18 / 0% | 23 / 0% | 34 / 2% |
| 2 | 100 + 100 | 19 / 0% | 34 / 2% | 63 / 13% |
| 3 | 100 + 100 | 20 / 0% | 49 / 6% | 67 / 28% |

Two pairs are held back. Ten pairs, twenty free keys, get through even a limit of 1 on short lists.

## Other remedies

| Remedy | What it does | What is against it |
|---|---|---|
| **More claims per person at once** | Helpers need more staged disputes in proportion. Six instead of two: three times as many | Honest people must really take six; it is unpaid work. Accomplices may sit on more real panels at once too |
| **Longer first lists** | The same: 100 + 100 needs five times as many as 20 + 20 | The people have to be found, and vouched for. A tenth a week is slow: 20 to 100 takes 19 weeks |
| **Booking, or asking for a panel, only with an account of some age** | Delays an attack once. The registry already records when a profile was made | Anybody can make fifty profiles today and use them in a month. An honest newcomer has no panel until then. If operator and approver had to vouch for riders, new keys would no longer be free, but two people would decide who may ride |
| **A panel costs a fee, lost for good, that goes to the reviewers** | The only one that costs an attacker money: at $2, the 40 staged disputes that decide half on 20 + 20 cost $80 (16 and $32 with two claims at once), and as much again for the redraw. Honest reviewers would earn it | It has to come out of the fare, which is all the program holds. A rider who wins a $7 dispute would get $5. A gang with many real disputes, or one of $250, still gains. Reviewers are not paid so far (D9) |

More claims at once, with accomplices in 20% of the lists (decided / no verdict):

| Lists | Claims at once | 16 staged | 40 staged | 60 | 120 | 200 |
|---|---|---|---|---|---|---|
| 20 + 20 | 2 (before) | 68 / 12% | 59 / 40% | 58 / 42% | 57 / 43% | 57 / 43% |
| 20 + 20 | 4 | 26 / 0% | 71 / 23% | 61 / 39% | 58 / 42% | 58 / 42% |
| 20 + 20 | **6 (built)** | **18 / 0%** | 55 / 6% | 70 / 27% | 58 / 42% | 58 / 42% |
| 100 + 100 | 2 (before) | 21 / 0% | 34 / 2% | 49 / 6% | 67 / 28% | 57 / 43% |
| 100 + 100 | 4 | 18 / 0% | 19 / 0% | 22 / 0% | 45 / 4% | 66 / 27% |
| 100 + 100 | **6 (built)** | **18 / 0%** | **18 / 0%** | **18 / 0%** | **23 / 0%** | 51 / 7% |

Once nearly everybody honest is busy, the share decided falls again, because more disputes end without a verdict.

## What was chosen, and why

**Six claims at once instead of two.** It takes nothing from riders and drivers, needs no new state on a ride, and does not depend on counting keys, which are free. Together with first lists of 100 + 100 an attack needs about 200 staged disputes for half of the real ones, some $1,400 locked at a time, instead of about 12 and $84 with two claims on the shortest lists.

**The case against it:**

- **It raises the price, it does not stop the attack.** The money still comes back. On 20 + 20, 40 staged disputes ($280) are enough for more than half.
- **It works only as far as people really take six.** If they stop at three, it is worth three: 16 staged disputes then give 43 / 3% on 20 + 20, and 24 give 68 / 12%. The simulation assumes they say yes as often as before and still vote in 90%.
- **Reviewers pay for it.** During an attack each does up to three times the unpaid work, on disputes nobody means.
- **Accomplices get more too.** Four in each list of 20 can hold 48 seats at once instead of 16. Somebody who claims and never votes takes a seat on up to six panels at a time instead of two. A panel fails only if fewer than three vote (`jury.md` §7 has figures).
- **It does nothing against accomplices as such**: with 30% of the lists they decide 40% without any staged dispute.

**What it changed**: `MAX_OPEN_SEATS` and `MAX_SEATS_PER_30_DAYS` in `contracts/ride-core/src/draw.rs`, the same two numbers in `core/rules/ride-rules.json` (a test compares them), and the record of claims, which has room for twelve instead of four.

**Why twelve in 30 days** (chosen by the project lead). The claim of somebody with a seat counts for the 30 days until the dispute has ended, also after the panel's last deadline, and a dispute can be drawn twice. In this simulation nobody releases the claims without a seat either. With accomplices in 20% of lists of 20 + 20 and 40 staged disputes, more real ones end without a verdict if the second limit is lower:

| Limit in 30 days, with six at once | 16 staged | 24 | 40 | 60 |
|---|---|---|---|---|
| 6 | 19 / 1% | 27 / 5% | 54 / 22% | 64 / 35% |
| 8 | 18 / 0% | 25 / 1% | 56 / 19% | 64 / 36% |
| 10 | 18 / 0% | 23 / 0% | 58 / 12% | 65 / 34% |
| **12 (built)** | **18 / 0%** | **22 / 0%** | **55 / 6%** | **70 / 27%** |
| 18 | the same as 12 | | | |

What twelve costs: a larger record (649 bytes instead of 265, about 0.0054 SOL of rent instead of 0.0027, returned later), and two transactions instead of one to release a full record. Somebody whose claims nobody releases can say yes twelve times in 30 days instead of four.

**Payment after 72 hours instead of 24 changes no figure here** (`rides.md` §3). The tables count staged disputes that are open at the same time, not days, and a panel's clocks start with the dispute. Helpers do get two days more before they must dispute a ride that one of them ended, so a stock of finished rides, kept ready until a real dispute appears, lasts three days instead of one. They could already have more than that: a trip that nobody ends can be disputed until 84 hours after its start. What they save is network fees for booking again. The $7 stays locked as long as the ride waits.

A limit on open disputes is not recommended as long as keys are free. A fee is the stronger remedy in the long run, but belongs to the question whether reviewers are paid (D9).

**How the figures were made**: a simulation with the assumptions of `jury.md` §1, 20,000 disputes a cell; accomplices hold votes back, and every staged dispute is drawn before the real one. The limit in 30 days is in the last table only. It makes no difference to the others, because it is twice the first one. `contracts/ride-core/tests/take_over.rs` repeats some of the cells in CI with the program's own draw. A limit on disputes is not built, so its table is the number of staged disputes it allows: pairs x 2 x limit.
