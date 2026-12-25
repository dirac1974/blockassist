# Step 2: the app on the rides and jury programs, on one test computer

> Decided by the project lead for this test setup, 2026-12-23: the small chain program is built from source on the computer that runs it, and no binary is handed out. A draw whose result could be looked up in advance is shown only with that sentence beside it. Milestones 1 and 2 come first. Open for the owner: whether a safety report must also stop the fare in the program.

Plan and trials of 2026-12-23. **State on 2026-12-24:** milestones 1 to 4 are built and run in the browser on the real programs (`town/README.md` says how to start them): a ride paid in full, problems, offers, giving in, the 7-day rule, neighbors drawn by the program, and the person as one of them. Of the remaining journeys (5), those that cannot run with the town are listed with the reason in `app/e2e/lib/notYet.mjs`. The programs in use come from CI run 51542151290, which passed from start to end; `town/` names it and checks both files. The trials below used the files of run 51524195392.

## 1. What runs on this Windows PC

| Candidate | What its own pages and packages offer | Tried here |
|---|---|---|
| **LiteSVM** 0.18 (Rust; npm 1.6.5) | npm has binaries for Linux and macOS, **none for Windows**. The Rust crate can be built. The clock can be set to any time | **Works.** Built natively in 1 min 50 s from a 59-line wrapper, with the Rust GNU toolchain already here and an unpacked llvm-mingw (C compiler) |
| **surfpool** 1.11.0 | Official Windows .exe, unsigned; the download matches GitHub's checksum. Real RPC. Time moves **forward only**, starting from today | **Works**, up in 0.6 s. Everything except the draw |
| Agave 4.3.2, the last release I found with Windows files | Contains `solana-test-validator.exe`. From 4.5.0 "Prebuilt Windows releases are no longer provided" | **Does not start**: "A required privilege is not held by the client" (error 1314). Cannot move its clock while running either |
| solana-bankrun 0.4.0 | Last release October 2024, no Windows binary | Not tried |

**One story ran on the real programs** (`js/story.mjs`): start the town with 24 riders and 21 drivers on the lists; pay in full; agree on $3; the driver gives in; the 7-day fallback. On LiteSVM also the panel: draw, ten claims, five sealed votes, verdict, payout. 78 transactions in about a second. A wrong amount, the fallback before its time, a forged beacon, the beacon before the right one, and a booking signed with another key were all refused. The panel drawn on-chain equalled the one the SDK works out by itself, in 12 of 12 more runs.

**In Chrome** (`js/serve.mjs`): a page built the booking, signed it with a key that stayed in the page, had the town pay, then read the ride and the held fare itself. It refused a town that named devnet's genesis hash.

**Choice: LiteSVM behind a small program of our own ("townchain").** Only it can put the clock in the past, and the draw needs that.

### The draw, honestly
The jury program accepts exactly one beacon: the first one 25 hours after the dispute. Tomorrow's does not exist (drand answered 425), and a key of our own is not allowed. So **the town lives in the past**: its clock starts 180 days ago, so the beacons for those days are already published. The town fetches the real one by number from drand; the program checks drand's signature against drand's key. Program and key are unchanged.

- **The head start runs out.** A skip to the payment uses 3 days, a ride that goes to neighbors up to 10. So 180 days are about 60 rides that nobody said a word about, or 18 with the longest dispute. After that no neighbors can be drawn and the 7-day rule decides. The town does not warn before. The page of such a ride says that the number for the draw did not come, and to start the test program again if it happens again. It was 60 days while the driver was paid after one day.
- In such a town the result **could be looked up in advance**. It shows that the draw works, not that nobody could know it. The page must say so.
- **Finding:** `draw_panel` never looks at the chain's clock. I drew 25 hours too early with the genuine beacon. With a correct clock that is impossible, but the town must keep the time itself. Told to the contracts engineer.
- Without internet there is no beacon and the 7-day rule decides. For CI, beacons are recorded once and stored with their numbers; the program verifies them like any other.
- Screens show town time plus a fixed offset, so that dates start at today, as in practice mode.

## 2. How the pieces fit

```
Browser: screens -> ports -> town adapter -> the person's own test wallet (signs here)
                                  | same address, this computer only
Town service (Node): serves the app, pays fees and rent, plays driver, riders and neighbors
                     with throwaway keys, keeps the clock, carries messages between phones
                                  |
townchain: LiteSVM + rides.so + jury.so
```

- **Messages between phones** (words, notes, digits, places) go through the town and never on-chain.
- **The town pays only** for calls of `rides` and `jury`, and only as payer.
- **A clock worker** sends what "anyone" may send: expire, finalize, ask for the panel, draw, seat, open, pay out, close.
- The town is founded **when the person signs in**, with their key in the first lists. Later lists may change by a tenth a week at most.

**What the app does itself:** builds every message and never signs bytes it was handed; checks driver, fare and terms; derives the addresses; decodes the ride and the held money from raw account data; checks the owner program; repeats the draw; works out the median. **What it cannot check:** whether the town shows the real chain. One service answers every question, and it holds all the other keys. On the person's own computer that is acceptable; it is no model for a public network.

**Practice without a chain stays exactly as it is**, and stays the default. The adapter is chosen in `state/services.ts`. If the page comes from this computer and a town answers there, the practice controls show one more row, "Use the test program on this computer". Each mode has its own storage; rides and dollars never move between them. If the town is gone, the app says so and offers practice mode. It never switches by itself.

## 3. What maps and what does not

| App | Program | Verdict |
|---|---|---|
| Fare, offers, accept, give in, ask neighbors, 7-day rule | Same rules; cents x 10,000 | Clean |
| Practice dollars | Test USDC made by the town; "set aside" = the rides' vaults | Clean. The list of changes is the app's own record |
| Match word | Derived from the ride id on both phones | Clean, nothing on-chain |
| "Looking for a driver", 5 minutes | `book_ride` **names the driver**, who has 3 minutes | Town asks a driver first, then the phone signs. Another driver means a new booking and a new signature |
| Four digits | Start needs the **rider's** signature | The rider's phone compares, then signs. It must be online at the car. The five-try limit is the app's only |
| Notes, lost items, a person's words | Unknown | Through the town. What reviewers read is not fixed on-chain |
| **Safety hold** | **Does not exist**; the driver can be paid after 72 hours | Town and app send nothing for that ride, and the page says that only the app holds it. See section 7 |
| One tap to vote | Claim, wait 12 h, get a seat or not, sealed vote, open | The choice waits on the phone, which sends the rest. **The port lacks "you said yes, seats are not given out yet"** |
| Being asked to decide | A real draw picks 5 of 24 riders | The town opens practice problems until the person is drawn, and says so. It never bends the draw |

**Fees and rent** (measured in LiteSVM): booking 0.0021 SOL, a panel 0.0024, each reviewer's record 0.0020 (0.0010 before it had room for twelve claims), two people's money accounts 0.0015 together. Ride and panel rent come back on closing. The town pays; the person never sees SOL.

**Reload in the middle.** Before sending, the app saves what it is about to do, with the ride id. After a reload it reads the ride: if the step is there, it is done; otherwise it sends again. Tried: the same bytes twice, "AlreadyProcessed"; the same booking signed anew, "already in use"; starting twice, "InvalidState". Moving the clock makes unsent signatures void ("BlockhashNotFound"), so the app signs again after checking that nothing changed.

**Errors in plain words.** `OfferChanged`, `TooLate`, `TooEarly`, `InvalidState` become the existing `offer_changed` and `not_allowed_now`. New: "The test program on this computer does not answer. Nothing was sent." and "We do not know yet if this arrived. We are checking."

**Weight.** The SDK needs a `Buffer` stand-in and adds about 718 KB (196 KB zipped) to an app file of 2,080 KB (604 KB zipped). Load it only in connected mode; replace it later by our own encoding of the dozen calls the app needs.

## 4. What the app may say
`capabilities()` in connected mode: `practice: true`, `onChain: true`, `safetyTeam: false`. By the port's own words `onChain` means that fares are held by the rides program, and here they are. No screen reads it today.

- **May say:** "Your test dollars for this ride are held by a program on this computer, not by the app." "Nobody checked who the neighbors here are. We play them."
- **May not say:** public, secure, independent, or that nobody can take the money. The town holds the keys and makes the dollars.

**Only a local network.** The page and the service must be on a loopback address, and the genesis hash must be the one worked out from our own fixed text plus the town's number. An allowed value, not a list of forbidden ones, so mainnet, devnet, testnet and any unknown network are refused. The existing check of public hashes stays as a second lock. This stops mistakes, not a service that lies about its hash; therefore only test keys and only our two programs.

**Before any network with more than one real person.** The phone must check the time it is told against its own clock, and open a vote only when both say that the time for sealing is over. Today it goes by the town's clock alone, because that runs in the past. One lie is enough to get a vote early: a false clock, or a panel account that hides that its draw came late. If the program then refuses the vote, the app says that something is wrong and sends nothing more, but the town has seen the vote. False seals are not enough: the phone never opens early because all seem to have sealed.

## 5. How CI proves it
- **Same journeys, two ways:** `npm run e2e` as today, and `npm run e2e -- --town`. Each journey starts its own town (0.2 s), because one clock moves for everybody in it. Journeys that need something with no counterpart are listed by name with the reason; the list is printed and may only get shorter.
- After every connected journey a script reads the chain **without the app** and compares money and state with the screen.
- `rides.so` and `jury.so` come from the same commit: kept by a hash of `contracts/`, built if missing. Never "the latest artifact", and never from a run whose tests failed.
- LiteSVM is not a validator: no forks, no delayed confirmation. The SDK tests on `solana-test-validator` stay, plus one connected journey against it with faketime.
- A Windows job builds `townchain.exe` and runs one journey.

## 6. Who builds what (two people, after agreeing on one file)
**First, together:** `town/protocol.ts`, the dozen calls between app and town, with recorded examples. Lead: the missing seat state and two new error codes in the ports.

| A: the town | B: the app |
|---|---|
| 1. `townchain`, JSON in and out, exact clock | 1. Reads: ride, money, panel from recorded accounts |
| 2. Founding: test USDC, lists, people | 2. Writes: build, sign, save the intent, send, recover |
| 3. Clock worker and beacons with a store | 3. `RideNetwork`, `DriverDesk`, `Money` on the town |
| 4. The people's behavior, taken from the simulator | 4. `ReviewDesk`: claim, seat, sealed vote, open |
| 5. CI jobs, chain check without the app | 5. Switch, genesis check, wording with the account engineer |

Milestones: (1) one ride paid in full in the browser; (2) problems, offers, giving in, the 7-day rule; (3) a drawn panel; (4) the person as a neighbor; (5) all journeys. Each can be shown by itself.

## 7. Least sure, and the case against this plan
**Least sure:** that all journeys fit (they expect the simulator's texts and timing; I ran none of them against a chain). That the simulator's people can be reused without a rewrite. How long drand keeps old beacons: I found no promise, though round 1,000 from 2024 still answers. Phones: nothing was tried outside Windows and Chrome.

**Against it:**
- *We test on an engine nobody uses in production.* True. That is why the validator tests stay. surfpool would be closer, but cannot draw for a day.
- *The town is a second simulator.* Its people are. Only money, rules, draw and votes become real. If that is not worth the work, stop after milestone 2, or show the draw with the story script.
- *One party with all the keys is the opposite of decentralized.* Yes. This proves the programs and the app fit together, nothing about trust. The wording must not suggest more.
- *The safety hold may mislead.* The strongest objection. I would put the hold into the program before any network beyond this computer.
- *Our own .exe is unsigned* and Windows may warn. Building it from source avoids that but needs a compiler.

**Only the owner can decide:** (1) whether a safety report must also stop the fare in the program; (2) whether showing a draw whose result could be looked up is acceptable for a demonstration; (3) whether people may run our unsigned program on Windows. None blocks milestones 1 and 2.
