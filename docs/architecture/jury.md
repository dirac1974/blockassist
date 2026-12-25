# Jury program

**Owner**: Lead Smart Contract Engineer
**Date**: 2026-12-23
**Code**: `contracts/programs/jury/src/` (`pools.rs` the lists, `panel.rs` the draw and the seats, `claims.rs` the limits per reviewer, `lib.rs` votes and roles), `contracts/ride-core/src/draw.rs` and `panel.rs` (pure rules), `contracts/drand/` (signature check). This page matches them; change them together.
**Rules**: `core/rules/ride-rules.json`; worked cases of the draw in `core/rules/draw-vectors.json`, shared by Rust and TypeScript.
**Tests**: `contracts/tests/draw.spec.ts`, `jury.spec.ts`, `admin.spec.ts`; `sdk/test/draw-validator.spec.ts` and `integration.spec.ts` (every jury event); unit tests next to the code.
**Status**: draft in an unmerged pull request, approved by the owner within limits (`docs/decisions/DECISIONS.md`, 2026-12-23). Tested on a local validator in CI. Not audited, not deployed. **Not deployable to any cluster but localnet**, see §8.

## 1. The weakness, first

**An operator who fills the lists still decides.** The draw stops anybody from picking who sits on one given ride. It cannot tell whether the people in the lists are real, different or honest.

| Share of both lists that one person controls | Disputes they decide |
|---|---|
| A third | about 42% |
| Half | about 74% |
| Two thirds | about 92% |

These figures come from a simulation of the design. Do not call such a panel independent. Together with one side of a ride, a verdict can be worth the whole fare. No real money may be put in.

Also missing:

- **No check of who may be a reviewer.** That is the second safeguard, and rides and jury stay on localnet until it exists.
- **No limit on how fast the lists change, and no second signature on them.** The operator alone can post entirely new lists. They serve only rides booked 72 hours later.
- **No outside review of the signature check** (`contracts/drand`), which is our own code based on an open-source verifier.
- **No pay and no deposit** for reviewers.

## 2. What it does

Five people decide how a disputed ride's fare is divided. `rides` holds the money; this program sends it one number.

| Instruction | Who | When | Effect |
|---|---|---|---|
| `start_pool`, `add_to_pool` | Operator, and whoever pays the rent | Any time; one draft at a time | Writes a list of riders and one of drivers, sorted, each key once |
| `post_pool` | Operator | At least 20 in each list | From now on nobody can change them |
| `draw_panel` | Anyone | From 25 hours after the dispute (§3) | Invites five riders and five drivers |
| `claim_seat` | An invited person | Within 12 hours of the draw | Says yes |
| `seat_panel` | Anyone | After the 12 hours, with three claims or more | Gives out the five seats in the order drawn |
| `commit_vote` | Each seated reviewer, once | Until 60 hours after the draw | Stores a sealed vote |
| `open_vote` | Anyone who knows the salt | Once all seated have voted, or after the 60 hours; until 6 hours after them | Shows the vote |
| `draw_panel` with round 1 | Anyone | Once, if fewer than three opened votes name a refund, while there is time (§4) | Invites ten other people, same steps |
| `finalize_panel` | Anyone | When every sealed vote is open, or the time is up | Sends the middle vote to `rides::resolve_dispute` |
| `close_panel` | Anyone | When the dispute is over | Rent back to whoever paid it |
| `release_claim` | Anyone | As soon as a claim led to no seat, or its dispute has ended | It stops counting towards the reviewer's limits. Until somebody sends this, it counts |
| `close_claims` | Anyone | When every claim in the record is 30 days old | Rent back |
| `close_pool` | Operator for a draft; otherwise anyone | 30 days after the next lists took over, oldest first | Rent back |

- **No instruction takes the name of a reviewer.** Keys are arguments only for the two roles and for whole lists; a test reads the interface and checks that.
- **Votes** are a refund of 0, 25, 50, 75 or 100%, or "cannot tell". The verdict is the median of the refunds named. With an even count it is the middle of the two. `rides` rounds up to the cent for the rider.
- **A sealed vote** is `SHA-256("blockassist:vote:1" ‖ panel ‖ round ‖ reviewer ‖ vote ‖ salt)`. The salt is 32 random bytes; without it six guesses would find the vote. Because the hash names the panel, round and reviewer, a copied one can never be opened. `contracts/programs/jury/src/vote-vectors.json` holds examples that the program's and the SDK's tests both check.
- **One panel per dispute and round.** Its address is `[b"panel", ride, disputed_at, round]`. A ride address that is booked and disputed again gets panels of its own. Every panel event carries `ride`, `disputed_at` and `round`, so off-chain records can use the same key.
- **Two seats at once and four in 30 days** per key. A claim counts towards both until it is released, or until the panel's last deadline for the first and 30 days for the second. It can be released once the person got no seat or the dispute has ended: by a verdict, a concession or the fallback, whether or not the panel's account still exists. While the ride waits for its panel, the claim of somebody with a seat stays, even if all votes are open.
- **Somebody who had a seat when the dispute ended is treated like everybody else**: the claim goes, also if they voted. If a seat or a vote went on counting, staged disputes could use up everybody's month (§7, attack 21). The price is that the program no longer limits how many disputes one person decides in a month (§6).
- Somebody with several keys in the lists gets round both limits.

## 3. The draw

Everything that decides who is invited is fixed before anybody can know the result.

1. **The lists.** A ride uses the newest lists that had been public for 72 hours when it was booked. `draw_panel` takes that pool, and the next one as proof that it came too late.
2. **The beacon.** drand is a public service that publishes a signed random number every 3 seconds (`evmnet` network). The first draw uses the first beacon 25 hours or more after the dispute opened. Its number follows from that time, so it is known a day before the beacon exists. The redraw uses the first beacon an hour or more after the first panel's last deadline; `Panel.redraw_beacon` fixes it when the first panel is drawn.
3. **The check.** The program verifies drand's signature against a key written into the code. There is no other key, no setting and no test mode. A signature has exactly one accepted encoding: drand's own library would also accept others, and each would have been a second draw.
4. **The numbers.** `seed = SHA-256("blockassist:draw:1" ‖ SHA-256(signature) ‖ ride ‖ disputed_at ‖ round)`. For each list, `SHA-256("blockassist:pick:1" ‖ seed ‖ list ‖ k)` with k = 0, 1, 2, ... gives positions. Numbers that would favour the start of a list are skipped.
5. **Who is passed over.** The ride's rider, driver and payer, and for a redraw all ten people of the first round. Somebody in both lists is invited once. The admin and the operator are drawn like anybody else, but cannot claim or vote. If they are in the lists, their place is lost.
6. **The seats.** Two riders and two drivers first, then the rest in the order drawn. Which side the fifth seat goes to first is drawn too, weighted by the size of the lists. How fast somebody claimed does not count.

Anyone can repeat this from public data: `repeatDraw` in `sdk/src/draw.ts`. Nothing else goes into the draw: not who calls, when, or who is admin or operator.

In CI a first draw took up to 303,000 compute units and 624 bytes, a redraw up to 311,000 and 656. The units vary from ride to ride, because more numbers are needed when somebody has to be passed over. A transaction may use 1,400,000 and 1,232.

**What a caller can still choose**: whether to submit the beacon at all, and when. Not submitting does not help for long, because anyone can. Waiting changes the deadlines, not the people, with one exception: the number of the redraw's beacon follows from when the first draw landed. Nobody can know that beacon yet.

**Solana's clock can be behind.** Beacons are published by real time, but offers and votes close by Solana's clock, which ran about 30 minutes behind in May 2022. If a beacon came out while offers were still open, a side could look at the panel and then decide whether to settle. If the redraw's beacon came out while votes could still be opened, somebody could compare the two panels and hold a vote back. So both beacons are an hour later than the moment that closes offers or votes.

| | Hours |
|---|---|
| Offers | 24 |
| Margin | 1 |
| First panel: claims, votes, opening | 12 + 48 + 6 = 66 |
| Margin | 1 |
| Second panel | 66 |
| Reserve to deliver the verdict | 1 |
| Together | 159 of the 168 hours in 7 days |

The other 9 hours are for a first draw that lands late. If the clock is more than an hour behind, for example after a long halt, the problem is back.

**From 25 hours on the result is public before it is on-chain.** Either side can compute the panel once the beacon is out. Offers are closed by then: all a side can still do is ask for the panel, which anyone else can do too, or give up.

If fewer than five of a list can be drawn, fewer are invited. With 20 or more in each list that takes a redraw and many barred people.

**Stack.** A Solana function has 4 KB of stack, and a call with more than five arguments writes the others over the end of it. In a function that fills its stack, such a call destroys variables, and the build gives no warning. That is why `draw_panel` is split into several functions. `contracts/check-frames.py` looks for the fault in every built program and runs in CI. It is a heuristic that reads the disassembly and can miss a case; the on-chain tests are the other guard.

## 4. How it meets `rides`

| Case | What happens |
|---|---|
| Verdict before 7 days have passed since the dispute | It settles the ride |
| Verdict from 7 days on, to the second | `rides` refuses it (`TooLate`), whether or not anybody has called the fallback. Only `expire_dispute` settles the ride |
| A draw that could not finish in time | Refused: 12, 48 and 6 hours and one more must fit before the 7 days end, so 101 hours after the dispute is the last moment |
| A first draw that lands late | Later than 34 hours after the dispute, there is no time left for a redraw |
| Fewer than three claims | Nobody is seated. The round has failed, and the redraw waits for its beacon, 67 hours after the first draw |
| Two failed panels, no lists that were public in time, or no draw | The 7-day fallback of `rides` (`rides.md` §5), which favours the driver |
| One side gives up (`concede`) while a panel is at work | The ride settles at once. The votes decide nothing, and there is no further draw |
| An offer while a panel is at work | `rides` refuses to make or accept one; offers end when the panel is asked |
| The ride is closed and its address booked again | The old panels have no say in the new ride. Their rent can still be returned |

Reviewers of a panel that a concession has stopped can still claim, vote and open. It decides nothing. Such a claim counts towards their limits like any other until somebody releases it, which is possible at once.

Pools are kept for 30 days after the next one took over. The clocks of a ride and its dispute add up to about 11 days. A ride that nobody touched for longer than that could find its lists gone; the fallback then applies.

## 5. Trust limits

| Who | Can | Cannot |
|---|---|---|
| **Operator** | **Fill the lists, and so decide most disputes if enough of the keys are theirs** (§1); leave honest people out; post no lists, so that the fallback applies | Pick a person for a given ride or strike one; change lists that are posted; stop a draw; change or count a vote; replace a panel that has a verdict; send money anywhere but to the ride's two sides |
| Admin | Propose an operator, also themself or an accomplice, and cancel a proposal; hand over the own role in two steps | Vote or claim a seat; have a say in a draw; make anybody the operator, or silence a reviewer, without that person's signature |
| Upgrade key of jury, or of rides | Replace the code, and so decide or move every fare | |
| More than half of drand's members, together | Know a beacon early, and so who will be drawn | Give a beacon another value: each has one valid signature |
| Reviewer | Claim or not; vote once, sealed; decline to vote or to open | Vote for another seat; change a vote |
| Whoever holds the salts | Read votes early; decline to open them after seeing others | Change them |
| Anyone | Submit the draw, seat the claimed, open a vote whose salt they know, finalize, close | |

In the app's plan the salts are on the reviewer's phone and on the operator's server, so the operator can also see votes early. The lists, the invited, the seated and the opened votes are public. Reviewers are known for about 66 hours, long enough for somebody to approach them.

**A change of operator takes two signatures.** The admin proposes, the new operator accepts, and the old one keeps the role until then. The operator cannot vote, so a one-step change would let the admin silence a seated reviewer by naming them.

- A reviewer who accepts either role gives up a claim or a vote not yet made. A vote cast before that still counts, and so does a seat: `seat_panel` does not look at roles, so that nobody can change who gets the seats by changing a role. The seat then stays silent.
- An admin who proposes an accomplice, or themself, controls every list posted afterwards.
- If the operator's key is stolen, the admin can replace it only once a new operator has signed.
- The first operator is named when the config is created, without a signature. No lists exist then.

There is no pause: a dispute that is already open must go on.

## 6. Where it differs from the shared rules

`ride-rules.json` describes the whole product; the program does less.

| Rule | On-chain |
|---|---|
| Who may be a reviewer; no known relation to either side | Not checked |
| At least two drivers and two riders on a panel | Preferred. If too few of one side claim, the other side fills the seats |
| A panel is seated within 12 hours | 12 hours after the draw, which is a day or more after the dispute |
| At most four seats in 30 days | Only claims that nobody has released count, and a claim can be released once its dispute has ended (§2). Somebody can decide more than four disputes in a month |
| After a failed redraw the fallback applies at once | The ride waits until 7 days have passed since the dispute |
| A safety report stops everything | Unknown to both programs (`rides.md` §3) |

## 7. Attacks considered

Tests are in `contracts/tests/draw.spec.ts` (D), `jury.spec.ts` (J) and `claims.spec.ts` (C).

| # | Attack | Why it fails | Test |
|---|---|---|---|
| 1 | The operator fills the lists with accounts of their own | **It does not fail** (§1) | None |
| 2 | Picking a person for a ride | No instruction takes one | D `no instruction takes a reviewer ...` |
| 3 | A made-up, altered or older beacon, or a second encoding of the right one | Signature, number and encoding are checked | D `takes one beacon only ...`; `contracts/drand/src/tests.rs` |
| 4 | Drawing again until the result suits | One address per dispute and round, one beacon for each | D `draws once for each round ...`, `ten other people, from the one beacon ...` |
| 5 | Posting new lists once a dispute is likely, or using old ones | Only lists public 72 hours before booking; the next one must be shown | D `uses the lists that were public 72 hours before booking ...` |
| 6 | Changing or closing lists in use | Fixed once posted; closed oldest first, 30 days after they were replaced | D `nothing changes after posting ...`, `old lists stay for 30 days ...` |
| 7 | A caller keeps ten people out of a first draw by passing along another panel | It is looked at for a redraw only, where it must be the first panel of the same dispute | D `a first draw takes no advice ...`, `needs the first panel of the same dispute ...` |
| 8 | A side or a payer on the panel; one key twice | Passed over in the draw | D `passes over the rider ...`, `invites somebody who is in both lists once` |
| 9 | The admin changes a role once the beacon is out, to change the panel | Roles have no say in a draw or in who gets the seats. The admin and the operator cannot claim or vote | D `a change of admin or operator after the beacon ...`, `somebody who takes over a role after claiming ...` |
| 10 | Claiming first with a bot | Seats go by the order drawn, after the 12 hours | D `nobody is seated before the 12 hours end ...` |
| 11 | Replacing a panel whose verdict somebody dislikes | A redraw needs a finished round without a verdict | J `a panel that has a verdict cannot be drawn again` |
| 12 | Copying another reviewer's sealed vote, or using one on another ride | The hash names the panel and the reviewer | J `a vote opens only as it was sealed ...`, `a vote sealed for one ride ...` |
| 13 | Voting late, or after seeing opened votes | Nothing opens while a vote can still be cast | J `only a seated reviewer votes ...`, `nothing opens while somebody can still vote` |
| 14 | Holding back a vote to stop the verdict | After 6 hours it no longer counts | J `a sealed vote that is never opened ...` |
| 15 | One panel's verdict on another ride, or on a later ride at the same address | The panel names the ride and the time of the dispute | J `one ride’s panel cannot decide another ride`, `a ride booked again ...` |
| 16 | Racing the fallback | The verdict counts strictly before 7 days, the fallback from 7 days on | J `a verdict counts until the last second ...` |
| 17 | Closing a panel at work, or taking its rent | Refused while the ride waits for it; rent goes only to its payer | J `refused until the dispute is over ...` |
| 18 | The admin silences a reviewer by making them the operator | The reviewer has to sign (§5) | J `the admin alone cannot silence a reviewer ...` |
| 19 | Money sent to a panel's address to block it | The panel is created all the same | D `money sent to the panel address beforehand ...` |
| 20 | A verdict without the jury | `rides` accepts only this program's resolver | `rides.spec.ts`: `no key can give a verdict ...`; `verdict_tests.rs` |
| 21 | A rider and driver who work together stage disputes, so that the reviewers have no claims left for a real one | **While the staged disputes are open, it works** (below). Once they end, every claim can be released | C `16 of them block a real panel while they are open ...`, `disputes that end with a verdict ...` |

Attack 14 has a second side: a reviewer who sees the other votes opened can decide not to open their own. One withheld vote can change the verdict a lot: with votes of 0, 0, 100, 100 and 100% it falls from 100 to 50%. It can also take the panel below three answers. Reviewers have nothing at stake that would stop them.

**Staged disputes (attack 21).** Each reviewer can hold two claims at once. Two people who book rides with each other can open many disputes and ask for panels. If the invited say yes, a real dispute may find fewer than three people free. Two failed panels lead to the fallback, which favours the driver. This is how many real panels are blocked with 20 riders and 20 drivers in the lists, if everybody always claims:

| Staged disputes open | In their first 12 hours | Once their seats are given out and the others released |
|---|---|---|
| 8 | 22% | under 1% |
| 12 | 80% | 12% |
| 16 | 98% | 62% |
| 24 | 100% | 92% |

With 100 in each list, 16 staged disputes block nothing; it takes about 60 to block 70%. (A simulation of the draw and the limits, 4,000 runs each.)

- **What it costs**: at least $7 for each staged ride, locked while the ride is open. The two get it back, and the rent too. Only network fees are lost.
- **What is needed**: the staged disputes must be drawn at about the same time as the real one, and again for its redraw 67 hours later.
- **What it no longer does**: go on after the staged disputes have ended. Without `release_claim` for ended disputes, 16 that were conceded at once would block until the last deadline of their panels, 66 hours after the draw, and 32 in a month could block for the rest of it.
- **What it relies on**: somebody has to send `release_claim`. `releaseClaims` in the SDK finds what can go; a reviewer's app should call it before claiming.
- **What would help**: longer lists; or a limit on how many disputes one person may have open, which would change the rules of `rides` and is a question for the owner (§9). New keys get round such a limit unless there is a check of who may ride.

Asking ten people and taking those who say yes favours an organised group, because its members always say yes. The alternative, five people without spares, would leave far more disputes without a verdict.

## 8. Where it may run

`rides` and `jury` are refused on every cluster but a local validator **until there is a random draw and a check of who may be a reviewer**. That is the owner's condition. The draw exists as a draft; the check does not, so nothing is unlocked.

- `scripts/devnet/deploy-programs.sh` and `.github/workflows/deploy-devnet.yml` refuse both. They accept exact program names only, so a path such as `./jury` is refused too.
- `scripts/devnet/verify-deploy.ts` fails if anything is found at either ID on another cluster.
- `scripts/devnet/set-program-ids.ts --check`, whose tests run in CI, fails if either program is taken off the list in `cluster-policy.ts` while one of the two safeguards has no test suite of that name. It sees that the suite is there and not skipped, not that it proves anything: a person has to read it, and the owner decides.

These are guards in our own tooling. They do not stop somebody else from deploying a copy.

The program ID is a **placeholder** (ADV-F-014), and `rides` trusts whatever runs at it. We hold no key for it, but somebody else might. Real IDs come before any deployment outside localnet. `scripts/ops`, which serves the multisigs of real clusters, does not cover this program yet.

## 9. Open for the owner

None of these is built. Each has a place where it would go.

| Question | Where |
|---|---|
| How fast may the lists change? The design suggests 10% a week | `post_pool`, against the pool before |
| Who, independent of the operator, approves the lists? | A second signature in `post_pool` |
| Which rule says who may be a reviewer? D3 of the jury checklist and `ride-rules.json` disagree | Not decided |
| Should the fallback still favour the driver when no panel was possible? | `rides::expire_dispute` |
| Are reviewers paid (D9)? | Not decided |
| Should one person have only so many disputes open, against staged disputes (§7)? | `rides::open_dispute`, and a count per person |
| Should somebody decide at most four disputes a month, as `ride-rules.json` says? Counting finished disputes makes staged ones stronger: on 20 + 20 lists, 32 of them in 30 days would use up everybody | `release_claim` |

## 10. Not tested

- Anything outside a local validator and bankrun: no devnet, no real USDC, no load.
- The signature check against more than the recorded beacons and the comparison values of `contracts/drand`. No proof and no outside review. The pairing itself is the Solana runtime's code.
- Whether drand's relays stay reachable. If drand stopped, there would be no panels, and the fallback would decide.
- The app: it simulates the panel on the device and does not call this program.
- Collusion among reviewers, and whether real people claim and answer in time.
- No external review.
