# Ride app: what was kept, added, removed and left out

**Owner**: PM. **Date**: 2026-12-24. The rules in numbers are in `core/rules/ride-rules.json`. The full arguments are in `docs/rides/debate/`.

The app has two ways to try it, and both are practice. Nothing is published, and no real money is involved.

- **Practice** (the default): drivers, riders, neighbors and money are simulated on the person's own device.
- **The test program on this computer**: the real `rides` and `jury` programs hold the test dollars, draw the neighbors, count the votes and pay out. They run in a small service on the same computer (`town/`), which also plays the other people. See `docs/rides/TOWN.md`.

## Added

| Feature | Why |
|---|---|
| One fixed price from a published formula | A price that can move is the first thing people distrust. The formula ($3.00 to start, $1.60 a mile, $0.30 a minute, $7.00 minimum) is shown in the app. |
| Three taps from "Where to?" to booked | Saved places come first, so most trips need no typing. |
| Match sign: one word on both phones | A word such as HERON can be read across a parking lot. It helps people avoid getting into the wrong car. |
| Four-digit number the driver must type | Only the rider's phone shows it, so a driver cannot start (and later be paid for) a ride without the rider there. Five wrong tries lock the start. |
| "All good" pays the driver; silence pays after 72 hours | The driver is not left waiting on someone who forgot. It was 24 hours. Now a rider who needs time after a bad ride has three days without having to tap anything. The price: a rider who does nothing still pays the whole fare, and a driver with 8 rides a day can have up to $227 more waiting. Some drivers may press riders for the tap, because it is worth more now. |
| Free problem reports, with a dollar amount | A fee would stop the people who most need it. Choosing an amount gives both sides something concrete to agree on. |
| 24 hours to agree, then five neighbors decide | Most problems need no vote. The panel is there when the two sides are stuck. Ten neighbors are drawn by lot 25 hours after the report. They have 12 hours to say yes, and the five who get a seat have 48 hours to decide. |
| The middle answer wins | One very high or very low answer cannot decide the result alone. |
| A neighbor may hold six open cases at once, and twelve from the last 30 days that are not settled | It was two and four. Somebody can invent disputes to keep honest neighbors busy, so that a real problem finds nobody free. With six, that takes about three times as many invented disputes. It does not stop them, and it helps only if neighbors really take more cases. The app asks for a new one only while fewer than two wait for an answer, so nobody meets a pile. A second draw can bring one more. Whoever has all they may take is told so, and that this case can wait until another one is done. |
| Five riders and five drivers are drawn; two seats are kept for each side | Neither side can fill the panel with its own kind. The draw also says which side gets the fifth seat. If too few of one side say yes, the other side gets the seats left over. |
| The same panel rules as in the on-chain program | What people practise is what would happen. `core/rules/draw-vectors.json` checks both. In practice the phone itself draws the lot. |
| A warning before booking when neighbors could not decide | At least 20 riders and 20 drivers must be on the lists. With fewer, the price page says that a fixed rule would settle a problem, and what the rule is. |
| A stated outcome when a panel fails | Money can never be stuck. If two groups of neighbors cannot decide, or too few people are on the lists, a fixed rule settles it 7 days after the report. A started trip pays the driver minus the highest refund the driver offered; a trip that never started is refunded. |
| Either side can give in at any time before the decision | People change their minds. The rider can drop the problem, or the driver can give the whole fare back, even while neighbors are deciding. |
| Separate safety path | Neighbors are not trained for it and must never see it. The app offers 911, a text to somebody they trust, and before the ride the ordinary Cancel. It says plainly that nobody at BlockAssist will answer. |
| A note on this phone | Somebody who felt in danger may want the time, the car, the plate and the place for the police. Nobody else is told and nothing about the ride or the payment changes, because with two people in the car any change would name the one who caused it. The app says so before and after, with the name and the day of the payment. The note is on one page only and goes with one button. A driver's note says nothing about the rider. |
| The car's details and 911 after the ride has ended | The driver alone can end a ride, so "ended" does not mean that the rider is out of the car. |
| The driver's phone forgets the rider | The pickup or drop-off is often the rider's home. When a ride is over, name, places and way are erased from the driver's phone, also if the driver has signed out or lost contact: then once the last clock of the ride has run out. The driver sees area, distance, rough time and amount, and "your rider" while a problem is open. The rider keeps the driver's name, car and plate. |
| Reviewer desk and community page | People can see how decisions are made, what was decided, and the limits of the method. |
| Driver side: offers, pickup, trip, earnings | "No thanks" has no penalty. The exact address appears only after accepting and is gone when the ride is over. |
| Invite a friend: the plain link to the app | People hear about an app like this from somebody they know. The link says nothing about who sent it, and the app counts nothing. The ready text says that it is practice only. The square code lets a friend open the app without typing. The phone makes the code itself, with a small package (`qr`, about 5 KB). |
| Signing in with a phone number or email and a code, no password | It leads a person back to their rides and money. In practice nothing is sent, and the page shows the code. It proves nothing about the person yet. |
| "My money": one balance, what is set aside, what happened | A person should see at a glance what they can spend and why it changed. Adding practice money is one tap, also on the price page when there is too little. |
| A test key made on the phone | The person never sees crypto words. A real wallet service can take its place later without changing the pages. |
| The app on the real programs, on one computer | It shows that app and programs fit together. The app builds and signs every message itself, reads the accounts itself, and repeats every draw. If something does not fit, it says so and sends nothing. |
| English and Spanish, dark mode, 200% text, keyboard use | The goal is that someone aged 75 can use it without help. |
| `rides` program for Solana (draft, not deployed) | Holds one fare and can split it between rider and driver. The old escrow could only pay all of it to one side. |
| `jury` program for Solana (draft, not deployed) | Draws the neighbors with a public random number, keeps the votes sealed until voting ends, and gives the middle answer to `rides`. The lists of people change slowly and need two signatures. |

## Kept

| Feature | Change |
|---|---|
| Fare held by a program, not by a company account | Now one ride and one fare, with a split payout. |
| Escrow, dispute, marketplace, collateral and registry programs | Not used by the ride app. Two dispute faults were fixed. |
| Backend: accounts, row security, event indexer | Nine privacy and security faults fixed. Not connected to the ride app yet. |
| Saved contacts | The app opens a text message the person can edit. It never claims that anyone was alerted. |

## Removed from the product

The old code is still in `mobile/` until its own pull request retires it.

| Feature | Why |
|---|---|
| Delivery marketplace and listings | A different product. Riders should not have to browse offers. |
| Company mediator for rides | The goal is that users settle disputes themselves. |
| Surge pricing and hot zones | They break the promise that the price will not change. |
| Events, tourist mode, tipping calculator, tier badges | They add screens without helping anyone get a ride. |
| SOS button that notified nobody | A false promise of help is worse than none. |
| The hold on a fare after a safety report, in the app and as a plan for the program | The owner decided against it on 2026-12-24. The driver saw that the fare was on hold, and only two people were in the car. So the hold pointed to the person who reported, for the sake of one fare. Nobody read the report, and the programs never knew of the hold. Every rider has 72 hours instead, without having to tap anything. The price: a rider who does nothing pays the full fare, and asking for money back can still be guessed. |
| Wallet and crypto words | Only the page "How your money is held" uses them, because there they are the honest answer. |

## Missing on purpose

| Not in this version | Why |
|---|---|
| A second panel or appeal | It doubles the time and cost before we know how the first panel performs. |
| User votes on the rules | Voting needs real, distinct people. Without identity checks, one person can be many. |
| Real pay for neighbors who decide | Undecided. In practice they get a $1 credit for answering, whatever they answer. |
| Cancellation and no-show fees | They would need trustworthy location facts, and phone locations can be faked. |
| Rewards for invitations | They attract fake accounts, and those could also get onto the lists that reviewers are drawn from. A reward would also need to know who invited whom. |
| Scheduled rides, booking for a relative, tips, chat | Useful, but not needed to get one ride right. Booking for a relative is the first candidate to add next. |

## Missing, and needed before real rides

1. **A fair way to pick the reviewers on-chain.** A panel program (`jury`) exists as a draft, not deployed, and runs on a local validator only. It draws the reviewers at random with a public beacon, from lists that an operator writes and a second person approves. The lists change by at most a tenth a week. The two together can still fill them with their own people within weeks. Fake disputes that keep honest neighbors busy make that faster (`docs/architecture/staged-disputes.md`). It needs an approver who is really independent and checks who gets on the lists, and an outside review of the draw. Until then neither program may hold real money. Nothing checks yet whether a neighbor knows one of the two people.
2. **Real people on a shared network.** The app runs on the real programs only on one computer, where one service holds everybody else's keys and plays them. It needs real accounts with a wallet service, a public network, notifications (today the app must be open to send and open a neighbor's answer), and a check of who each person is.
3. **Permission and protection.** A Nevada permit, insurance, driver and vehicle checks, and legal advice on holding other people's money.
4. **A staffed safety line** with trained people who answer. Before that, people who work with victims have to be asked about all of this. Nobody has been asked yet.
5. **An outside security audit**, and control of the program's upgrade key given up or shared.
6. **Tests with older people, on real phones, with real screen readers**, and a native speaker's review of the Spanish.

## Known limit of the panel

In our simulation (`core/test/capture.test.ts`), a group that works together and makes up 10% of the people on the lists decides about 1 of 40 panels. At 20% it decides about 1 of 6, at a third about 4 of 10, at half about 3 of 4. The panel is harder to bend than one mediator, but it is not tamper-proof. The project team also writes the lists of people who can be drawn, and one other person approves them; the two together could fill them. These figures assume that nobody stages disputes to keep honest neighbors busy. With about 40 such disputes at a time, 20% of short lists can be enough to decide most real ones (`docs/architecture/jury.md`).
