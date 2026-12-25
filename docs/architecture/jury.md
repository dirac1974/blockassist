# Jury program

**Owner**: Lead Smart Contract Engineer
**Date**: 2026-12-23
**Code**: `contracts/programs/jury/src/` (`pools.rs` the lists, `panel.rs` the draw and the seats, `claims.rs` the limits per reviewer, `lib.rs` votes and roles), `contracts/ride-core/src/draw.rs` and `panel.rs` (pure rules), `contracts/drand/` (signature check). This page matches them; change them together.
**Rules**: `core/rules/ride-rules.json`; worked cases of the draw in `core/rules/draw-vectors.json`, shared by Rust and TypeScript.
**Tests**: `contracts/tests/lists.spec.ts`, `draw.spec.ts`, `claims.spec.ts`, `jury.spec.ts`, `admin.spec.ts`; `sdk/test/draw-validator.spec.ts` and `integration.spec.ts` (every jury event); unit tests next to the code.
**Status**: draft, on `main` since 2026-12-25, approved by the owner within limits (`docs/decisions/DECISIONS.md`, 2026-12-23). Tested on a local validator in CI. Not audited, not deployed. **Not deployable to any cluster but localnet**, see §8.

## 1. The weakness, first

**Whoever fills the lists still decides.** The draw stops anybody from picking who sits on one given ride. It cannot tell whether the people in the lists are real, different or honest.

| Share of both lists that one group controls | Disputes it decides |
|---|---|
| A third | about 42% |
| Half | about 74% |
| Two thirds | about 92% |

Do not call such a panel independent. Together with one side of a ride, a verdict can be worth the whole fare. No real money may be put in.

Lists need two signatures, the operator's and the approver's, and change slowly: at most a tenth of each list may join and a tenth may leave, at most once in 7 days. This is what that achieves:

| Dishonest | What they can do |
|---|---|
| Operator | Nothing gets in without the approver. That holds only as far as the approver checks each new person: **the program shows the approver keys, not people.** The operator can also post nothing, or leave honest people out |
| Admin | Name an accomplice as operator, who accepts. Then as above |
| Operator and admin | As above. They cannot replace the approver |
| Approver | Refuse every list. The last ones stay in use, for good if need be. The approver cannot write a list or put anybody in |
| **Operator and approver** | **Take over, at the pace below.** An honest admin can end it if somebody honest accepts the operator's role. The lists then stay as they are, because the approver also has to sign the repair |
| **Admin and approver**, or all three | **Take over, at the pace below**, with an accomplice as operator. Nobody can end it |
| Operator and approver, **at the very first posting** | **Take over at once.** There is nothing to compare the first lists with |
| Whoever holds the upgrade key | Replace the program, and with it every rule here |

The program sees keys. If one person holds two of them, the row for both applies.

**How long a take-over takes.** From honest lists, if every posting brings in as many accomplices and drops as many honest people as the program allows. **This table is a lower bound**: these accomplices only vote. With staged disputes they are faster (next table).

| Posting | Day | Their share of each list | Disputes they decide, 20 + 20 | 100 + 100 |
|---|---|---|---|---|
| 1 | 0 | 10% | 2% | 3% |
| 2 | 7 | 20% | 15% | 16% |
| 3 | 14 | 30% | 36% | 35% |
| 4 | 21 | 40% | **56%** | **56%** |
| 5 | 28 | 50% | 75% | 73% |
| 6 | 35 | 60% | 87% | 86% |
| 7 | 42 | 70% | 95% | 94% |
| 8 | 49 | 80% | 99% | 98% |

- Each posting serves rides booked 3 days later. So even without any trick they decide most disputes about rides booked from day 24 on, hold half of the lists in use from day 31, and more than half from day 38. The owner was first told seven weeks (`docs/decisions/DECISIONS.md`): that is right only if accomplices leave the lists as often as honest people do.
- The size of the lists makes no difference to this table, except through rounding: with 29 in each list two may join (7%), and half takes a week longer.
- The clock starts with the first posting, which can come at any time if the last one is a week old. Accomplices who got into the lists before count as a head start.

**With staged disputes most verdicts can still be theirs from day 10.** A few helpers book rides with each other and dispute them, so that the panels are drawn just before the real one, and again before its redraw. Honest reviewers use up their six claims there (§7, attack 21). The accomplices claim nothing in the staged disputes and stay free for the real one. If they are losing the first round, they also leave votes unopened when that forces a redraw. In each cell: real disputes they decide / real disputes that end without a verdict.

| Their share of each list | In use from day | 20 + 20, staged: 0 | 16 | 24 | 40 | 60 |
|---|---|---|---|---|---|---|
| None | | 0 / 0% | 0 / 0% | 0 / 1% | 0 / 34% | 0 / 98% |
| 10% | 3 | 3 / 0% | 3 / 0% | 4 / 1% | 16 / 19% | 21 / 74% |
| 20% | 10 | 17 / 0% | 18 / 0% | 22 / 0% | **55 / 6%** | **70 / 27%** |
| 30% | 17 | 40 / 0% | 41 / 0% | 48 / 0% | **80 / 1%** | **95 / 5%** |

| Their share of each list | In use from day | 100 + 100, staged: 0 | 60 | 120 | 200 | 300 |
|---|---|---|---|---|---|---|
| 20% | 10 | 18 / 0% | 18 / 0% | 23 / 0% | **51 / 7%** | **67 / 29%** |
| 30% | 17 | 39 / 0% | 39 / 0% | 47 / 0% | **76 / 2%** | **91 / 8%** |

- **On lists of 20 + 20, a fifth of the lists and about 40 staged disputes decide half of the real disputes**, for rides booked from day 10 on. On 100 + 100 it takes about 200.
- **Until 2026-12-24 the limit was two claims at once, and a third as many staged disputes were enough**: with a fifth of the lists, 16 gave 68 / 12% on 20 + 20, and 60 gave 49 / 6% on 100 + 100. Six at once makes the attack about three times as expensive. It does not stop it, and it works only as far as honest people really take six ([`staged-disputes.md`](staged-disputes.md)).
- **"No verdict" is a win for a dishonest driver**: the fallback then pays the whole fare unless the driver offered less. For that, nobody in the lists is needed (first row).
- **It costs little**: at least $7 for each staged ride, locked for some days and returned, and network fees. 40 of them lock $280 or more. Other remedies are compared in [`staged-disputes.md`](staged-disputes.md); none of those is decided.
- **Longer first lists help here**, unlike in the table above: about five times as many people need about five times as many staged disputes.

About both tables:

- The figures come from simulations, 20,000 disputes a cell or more. `contracts/ride-core/tests/take_over.rs` repeats them in CI with the program's own limit and draw, 4,000 disputes a cell, to within 3 points. For the path to a take-over it tries every one for 20 + 20, and the first four postings for 100 + 100.
- **Two numbers are assumptions**: honest people say yes in 60% of cases and then vote in 90%; accomplices always do. If honest people say yes in only 40%, 20% of the lists decide 34% instead of 17% without any staged dispute.
- The second table is a worst case: every staged dispute is drawn before the real one. If the claims come in a random order, 40 staged disputes decide 25% instead of 55%.
- **What this buys is time in public, not safety.** Lists, both signers and every change are on-chain. Somebody has to look, and riders have to stop booking or the admin has to act.
- **None of this notices keys that are sold or lent.** Somebody who gets the keys of people already in the lists needs no posting.
- **A repair is as slow as a take-over**, and needs both signatures too.

Honest growth is slowed just as much: from 20 people to 100 takes 19 weeks. The first lists should therefore be as long as they can be.

**Who may be a reviewer is not checked by the program.** The rule is: verified identity, an account at least 30 days old, 5 completed rides (`DECISIONS.md`). The program cannot see any of that. Operator and approver vouch for it with their signatures. The hash of the published statement they signed for is stored with the lists. The program does not check that such a text exists.

Also missing:

- **No outside review of the signature check** (`contracts/drand`), which is our own code based on an open-source verifier.
- **No pay and no deposit** for reviewers.

## 2. What it does

Five people decide how a disputed ride's fare is divided. `rides` holds the money; this program sends it one number.

| Instruction | Who | When | Effect |
|---|---|---|---|
| `start_pool`, `add_to_pool` | Operator, and whoever pays the rent | Any time; one draft at a time | Writes a list of riders and one of drivers, sorted, each key once |
| `submit_pool` | Operator | At least 20 in each list, and few enough changes | The draft is final. The operator can only throw it away |
| `approve_pool` | Approver | 7 days after the last lists took effect | Signs the hash of exactly these lists, and they take effect |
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

- **No instruction takes the name of a reviewer.** Keys are arguments only for the three roles and for whole lists; a test reads the interface and checks that.
- **Votes** are a refund of 0, 25, 50, 75 or 100%, or "cannot tell". The verdict is the median of the refunds named. With an even count it is the middle of the two. `rides` rounds up to the cent for the rider.
- **A sealed vote** is `SHA-256("blockassist:vote:1" ‖ panel ‖ round ‖ reviewer ‖ vote ‖ salt)`. The salt is 32 random bytes; without it six guesses would find the vote. Because the hash names the panel, round and reviewer, a copied one can never be opened. `contracts/programs/jury/src/vote-vectors.json` holds examples that the program's and the SDK's tests both check.
- **One panel per dispute and round.** Its address is `[b"panel", ride, disputed_at, round]`. A ride address that is booked and disputed again gets panels of its own. Every panel event carries `ride`, `disputed_at` and `round`, so off-chain records can use the same key.
- **Six seats at once and twelve in 30 days** per key (`MAX_OPEN_SEATS` and `MAX_SEATS_PER_30_DAYS`). A claim counts towards both until it is released, or until the panel's last deadline for the first and 30 days for the second. It can be released once the person got no seat or the dispute has ended: by a verdict, a concession or the fallback, whether or not the panel's account still exists. While the ride waits for its panel, the claim of somebody with a seat stays, even if all votes are open.
- **Somebody who had a seat when the dispute ended is treated like everybody else**: the claim goes, also if they voted. If a seat or a vote went on counting, staged disputes could use up everybody's month (§7, attack 21). The price is that the program no longer limits how many disputes one person decides in a month (§6).
- Somebody with several keys in the lists gets round both limits.
- **Twelve, because a dispute can be drawn twice.** While it is open, the claim of somebody who had a seat on its first panel goes on counting for the 30 days, also after that panel's last deadline. Whoever is fully busy with six at the first draws can still take six at the redraws. With a limit of six or eight in 30 days the redraw would be easier to block than the first draw.
- **The record of claims** has room for twelve: 649 bytes instead of 265 for four. Rent, by calculation with the rate of Solana 1.18: 0.0054 SOL instead of 0.0027. Whoever paid gets it back once every claim in it is 30 days old. A record of the former size cannot be read any more. Nothing was ever deployed, so there is none, and no migration.

**How the lists change** (`pools.rs`)

- **What they are compared with**: always the lists posted right before. The program takes no others. There is one draft at a time, and a draft that was thrown away leaves nothing behind, so several drafts do not add up.
- **How it is checked**: each key is looked up in the list before while it is written, 20 to a transaction. The program keeps the number of keys that stayed. Joined and left follow from it and the two lengths. Tested with 1,000 riders and 1,000 drivers, where submitting took about 51,000 compute units. The cost grows by 16 units a person, so by calculation the default of 200,000 is enough for about 11,000 people; beyond that a transaction has to ask for more.
- **Rounding**: a tenth of the list before, rounded down, so never more than 10%. The smallest list, 20, allows two.
- **Somebody who moves to the other list** counts as leaving one and joining the other.
- **At least 20 must remain** in each list. In a list of 20, somebody can only leave if somebody else joins.
- **Unused changes do not add up.** After a pause of a month it is still a tenth.
- **The first lists** have nothing before them, so only the two signatures and the minimum of 20 apply.
- **What the approver signs**: `SHA-256("blockassist:pool:1" ‖ number of the posting ‖ riders ‖ drivers ‖ eligibility hash ‖ all keys)`, with the two counts as 4 bytes. The approver works it out from the keys they have read (`reviewSubmittedPool` in the SDK). If the lists differ in anything, the approval is refused.
- **Nothing lies between approval and effect in the program**: they are one instruction. It stores no approval, and an approval fits one content only. The 72 hours before a ride can use the lists run from there.
- **Outside the program an approval can wait.** A multisig keeps its members' approvals until somebody executes the transaction, and a transaction signed with a durable nonce stays valid until it is sent or the nonce is used. Whoever holds it then chooses the moment. The content is still the one that was signed for, and it only works while exactly these lists wait under this number. So approve and execute at once, and cancel what nobody wants any more.
- **Notice.** `submit_pool` emits `PoolSubmitted` with the number, the lengths, the operator and the hash. Anybody can read the keys from then on. How long that is before the lists take effect is up to the approver; the program sets no minimum.
- **If the operator is replaced** while a draft waits for the approver, that draft can no longer take effect.

## 3. The draw

Everything that decides who is invited is fixed before anybody can know the result.

1. **The lists.** A ride uses the newest lists that had been public for 72 hours when it was booked. `draw_panel` takes that pool, and the next one as proof that it came too late.
2. **The beacon.** drand is a public service that publishes a signed random number every 3 seconds (`evmnet` network). The first draw uses the first beacon 25 hours or more after the dispute opened. Its number follows from that time, so it is known a day before the beacon exists. The redraw uses the first beacon an hour or more after the first panel's last deadline; `Panel.redraw_beacon` fixes it when the first panel is drawn.
3. **The check.** The program verifies drand's signature against a key written into the code. There is no other key, no setting and no test mode. A signature has exactly one accepted encoding: drand's own library would also accept others, and each would have been a second draw.
4. **The numbers.** `seed = SHA-256("blockassist:draw:1" ‖ SHA-256(signature) ‖ ride ‖ disputed_at ‖ round)`. For each list, `SHA-256("blockassist:pick:1" ‖ seed ‖ list ‖ k)` with k = 0, 1, 2, ... gives positions. Numbers that would favour the start of a list are skipped.
5. **Who is passed over.** The ride's rider, driver and payer, and for a redraw all ten people of the first round. Somebody in both lists is invited once. The admin, the operator and the approver are drawn like anybody else, but cannot claim or vote. If they are in the lists, their place is lost.
6. **The seats.** Two riders and two drivers first, then the rest in the order drawn. Which side the fifth seat goes to first is drawn too, weighted by the size of the lists. How fast somebody claimed does not count.

Anyone can repeat this from public data: `repeatDraw` in `sdk/src/draw.ts`. Nothing else goes into the draw: not who calls, when, or who holds a role.

In CI a first draw took up to 307,000 compute units and 624 bytes, a redraw up to 311,000 and 656. The units vary from ride to ride, because more numbers are needed when somebody has to be passed over. A transaction may use 1,400,000 and 1,232.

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

**No draw before its time by the chain's clock either.** `draw_panel` refuses a first draw less than 25 hours after the dispute, and a redraw less than an hour after the first panel's last deadline, even if the beacon is known. On a chain with the right time the beacon does not exist before then, so this matters only when the chain's clock is behind. A trial on a local chain that was 60 days behind showed that it was missing. Nobody loses a panel by it: a refused draw can be sent again, all deadlines run by the same clock, and the last possible times are the same, 101 hours after the dispute for either draw. The later the first draw lands after 25 hours, the less of the 9 hours is left for the redraw; after 34 hours it is a single second.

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
| **Operator** | Write the lists; leave honest people out; submit none | Let lists take effect without the approver; pick a person for a given ride or strike one; change lists that are posted; stop a draw; change or count a vote; replace a panel that has a verdict; send money anywhere but to the ride's two sides |
| **Approver** | Refuse lists, for ever if need be; name the next approver | Write or change a list; anything the operator cannot do above; claim a seat or vote |
| **Operator and approver together** | **Fill the lists, and so decide most disputes** (§1) | Change more than a tenth of each list a week, after the first |
| Admin | Propose an operator, also themself or an accomplice, and cancel a proposal; hand over the own role in two steps | Replace the approver, or become it; vote or claim a seat; have a say in a draw; make anybody the operator, or silence a reviewer, without that person's signature |
| Upgrade key of jury, or of rides | Replace the code, and so decide or move every fare | |
| More than half of drand's members, together | Know a beacon early, and so who will be drawn | Give a beacon another value: each has one valid signature |
| Reviewer | Claim or not; vote once, sealed; decline to vote or to open | Vote for another seat; change a vote |
| Whoever holds the salts | Read votes early; decline to open them after seeing others | Change them |
| Anyone | Submit the draw, seat the claimed, open a vote whose salt they know, finalize, close | |

In the app's plan the salts are on the reviewer's phone and on the operator's server, so the operator can also see votes early. The lists, the invited, the seated and the opened votes are public. Reviewers are known for about 66 hours, long enough for somebody to approach them.

**A change of operator takes two signatures.** The admin proposes, the new operator accepts, and the old one keeps the role until then. None of the three roles can vote, so a one-step change would let the admin silence a seated reviewer by naming them.

- A reviewer who accepts a role gives up a claim or a vote not yet made. A vote cast before that still counts, and so does a seat: `seat_panel` does not look at roles, so that nobody can change who gets the seats by changing a role. The seat then stays silent.
- If the operator's key is stolen, the admin can replace it only once a new operator has signed.
- The first operator is named when the config is created, without a signature. No lists exist then.

**A change of approver takes the current approver's signature and the new one's. There is no other way.** The admin has no say: otherwise admin and operator together could appoint an accomplice, and the second signature would be worth nothing.

- **The approver is never the operator or the admin.** The program refuses it when the config is created and whenever one of the three roles changes hands. It compares keys: it cannot see that two keys belong to one person.
- **The first approver is named by whoever holds the upgrade key**, when the config is created, and has to sign as well, so that a mistyped key cannot take the role. This trusts the holder of that key to name somebody independent. Anybody can read who it is before the first lists exist.
- **If the approver's key is lost, the lists are frozen for good.** Panels go on with the last ones, which never expire. People who leave stay on them, and over the years too few may answer. Only an upgrade of the program could change that.
- **If it is stolen**, the thief can hand the role to themself. It gives them no list without the operator.

**Against losing the key**, the approver should be several people, for example two of three, behind one shared address (a multisig such as Squads). The program takes any address that can sign. This needs no exception in the rules, and it can be done by handing the role over. It is not tested here. Such an approval waits until somebody executes it (§2): execute it at once, and cancel the ones nobody wants any more.

The alternative is an exception: the admin could replace the approver after a long public wait, say 90 days, unless the approver objects. It would end a freeze without an upgrade. But admin and operator would then only have to wait for an approver who is ill or does not look. It is not built; the owner can choose it (§9).

There is no pause: a dispute that is already open must go on.

## 6. Where it differs from the shared rules

`ride-rules.json` describes the whole product; the program does less.

| Rule | On-chain |
|---|---|
| Who may be a reviewer; no known relation to either side | Not checked. Operator and approver vouch for the first (§1). `ride-rules.json` has the same limits, 30 days and 5 rides |
| At least two drivers and two riders on a panel | Preferred. If too few of one side claim, the other side fills the seats |
| A panel is seated within 12 hours | 12 hours after the draw, which is a day or more after the dispute |
| At most twelve seats in 30 days | Only claims that nobody has released count, and a claim can be released once its dispute has ended (§2). Somebody can decide more than twelve disputes in a month |
| In the table of states, a failed redraw settles the ride at once | The ride waits until 7 days have passed since the dispute. `panelRules` in the same file and the app say so too |
| A safety report stops everything | Unknown to both programs (`rides.md` §3) |

## 7. Attacks considered

Tests are in `contracts/tests/lists.spec.ts` (L), `draw.spec.ts` (D), `jury.spec.ts` (J) and `claims.spec.ts` (C).

| # | Attack | Why it fails | Test |
|---|---|---|---|
| 1 | Operator and approver fill the lists with accounts of their own, or the approver does not look | **It does not fail**, it takes weeks (§1) | None |
| 2 | Picking a person for a ride | No instruction takes one | D `no instruction takes a reviewer ...` |
| 3 | A made-up, altered or older beacon, or a second encoding of the right one | Signature, number and encoding are checked | D `takes one beacon only ...`; `contracts/drand/src/tests.rs` |
| 4 | Drawing again until the result suits | One address per dispute and round, one beacon for each | D `draws once for each round ...`, `ten other people, from the one beacon ...` |
| 5 | Posting new lists once a dispute is likely, or using old ones | Only lists public 72 hours before booking; the next one must be shown | D `uses the lists that were public 72 hours before booking ...` |
| 6 | Changing or closing lists in use | Fixed once posted; closed oldest first, 30 days after they were replaced | L `nothing changes after posting ...`, `old lists stay for 30 days ...` |
| 7 | A caller keeps ten people out of a first draw by passing along another panel | It is looked at for a redraw only, where it must be the first panel of the same dispute | D `a first draw takes no advice ...`, `needs the first panel of the same dispute ...` |
| 8 | A side or a payer on the panel; one key twice | Passed over in the draw | D `passes over the rider ...`, `invites somebody who is in both lists once` |
| 9 | The admin changes a role once the beacon is out, to change the panel | Roles have no say in a draw or in who gets the seats. Nobody with a role can claim or vote | D `a change of admin or operator after the beacon ...`, `somebody who takes over a role after claiming ...` |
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
| 21 | A rider and driver who work together stage disputes, so that the reviewers have no claims left for a real one | **While the staged disputes are open, it works** (below). Once they end, every claim can be released | C `40 of them block a real panel while they are open ...`, `disputes that end with a verdict ...` |
| 22 | The operator posts lists without the approver, or changes them after the approver has looked | Submitted lists cannot change. The approver signs their hash, and in the same instruction they take effect | L `nobody but the approver can approve ...`, `nothing changes between submitting and approving`, `an approval fits one content only ...` |
| 23 | An approval is kept and used later, or for another draft | It names one content, so it is useless for another draft. The program does not store it. **A multisig or a durable nonce does**: that approval can be used later, for the same content, as long as the draft waits (§2) | L `an approval signed for one draft is useless for the next one` |
| 24 | More than a tenth a week: several drafts, two postings in a week, a comparison with older lists, moving people between the lists | Each is counted against the latest posted lists, list by list | L `a tenth of each list ...`, `somebody who moves ...`, `is measured against the latest posted lists ...`, `takes effect when the approver signs ...`, `several drafts do not add up ...` |
| 25 | Admin and operator get rid of the approver, or one of them becomes the approver | Only the approver can hand over the role, never to them | J `only the current approver proposes ...`, `never becomes the operator or the admin ...`; `admin.spec.ts` |
| 26 | A dismissed operator and the approver post a draft that was still waiting | The draft must come from the present operator | L `an operator who was replaced ...` |
| 27 | Drawing before the time while the chain's clock is behind | Refused by the chain's clock | D `not before 25 hours have passed ...`, `not before an hour after the first panel's last deadline ...` |

Attack 14 has a second side: a reviewer who sees the other votes opened can decide not to open their own. One withheld vote can change the verdict a lot: with votes of 0, 0, 100, 100 and 100% it falls from 100 to 50%. It can also take the panel below three answers. Reviewers have nothing at stake that would stop them.

**Staged disputes (attack 21).** Each reviewer can hold six claims at once. Two people who book rides with each other can open many disputes and ask for panels. If the invited say yes, a real dispute may find fewer than three people free. Two failed panels lead to the fallback, which favours the driver. This is how many real panels are blocked with 20 riders and 20 drivers in the lists, if everybody always claims. "All at once" means that the real one is drawn within 12 hours of the staged ones. "One after another" means that each staged panel has its seats, and the others are released, before the next one claims.

| Staged disputes open | Six at once: all at once | One after another | Two at once, as before: all at once | One after another |
|---|---|---|---|---|
| 12 | 0% | 0% | 80% | 13% |
| 16 | 0% | 0% | 98% | 73% |
| 24 | 11% | 0% | 100% | 100% |
| 32 | 82% | 0% | 100% | 100% |
| 40 | 99% | 4% | 100% | 100% |
| 48 | 100% | 69% | 100% | 100% |

With 100 in each list it takes about 160 staged disputes to block 74%, instead of 60. (A simulation of the draw and the limits, 4,000 runs each. These are single panels. The tables in §1 count a dispute as blocked only if its redraw fails too, and only 60% say yes there.)

- **What it costs**: at least $7 for each staged ride, locked while the ride is open. The two get it back, and the rent too. Only network fees are lost.
- **What is needed**: the staged disputes must be drawn at about the same time as the real one, and again for its redraw 67 hours later.
- **What it no longer does**: go on after the staged disputes have ended. Without `release_claim` for ended disputes, about 48 that were conceded at once would block until the last deadline of their panels, 66 hours after the draw, and about 96 in a month could block for the rest of it.
- **What it relies on**: somebody has to send `release_claim`. `releaseClaims` in the SDK finds what can go, but **no app calls it yet**. In the town on one computer, the town's own service sends the releases. A reviewer's app would have to send them before a claim, and the claim separately. A full record takes two transactions, because twelve releases do not fit in one. Anyone may release a claim, and one that is gone already fails its whole transaction; then the record has to be read again.
- **With accomplices in the lists it is worse**: honest people are busy, accomplices are not. With a fifth of the lists and 40 staged disputes they decide 55% of real ones on 20 + 20 (§1).
- **What six at once costs**: accomplices can hold six seats each too, 48 for four in each list of 20 instead of 16. Somebody who claims and never votes takes a seat on up to six real panels at a time instead of two, and has nothing to lose. A panel fails only if fewer than three vote, so one such person rarely stops one.
- **Silent people without staged disputes**: six at once is better here too, if honest people take up to six. With 20% of lists of 20 + 20 silent, this share of real disputes ends without a verdict after both rounds, with 1, 24 or 40 of them at the same time: 6, 29 and 57% with two claims at once; 6, 6.5 and 8% with six. (The simulation of the reviewer of this change, run again once with nearly the same result. It is not in CI.)
- **What else would help**: longer first lists. [`staged-disputes.md`](staged-disputes.md) compares the remedies.

Asking ten people and taking those who say yes favours an organised group, because its members always say yes. The alternative, five people without spares, would leave far more disputes without a verdict.

## 8. Where it may run

`rides` and `jury` are refused on every cluster but a local validator **until the owner decides otherwise**. The draw and the two signatures exist as drafts. They do not lift the block by themselves (`docs/decisions/DECISIONS.md`, 2026-12-23).

- `scripts/devnet/deploy-programs.sh` and `.github/workflows/deploy-devnet.yml` refuse both. They accept exact program names only, so a path such as `./jury` is refused too.
- `scripts/devnet/verify-deploy.ts` fails if anything is found at either ID on another cluster.
- `scripts/devnet/set-program-ids.ts --check`, whose tests run in CI, fails if either program is taken off the list in `cluster-policy.ts` while an entry there is missing. Draw and lists name their test suites; the check sees that a suite is there and not skipped, not that it proves anything. The third entry is the owner's decision, and it is missing.

These are guards in our own tooling. They do not stop somebody else from deploying a copy.

The program ID is a **placeholder** (ADV-F-014), and `rides` trusts whatever runs at it. We hold no key for it, but somebody else might. Real IDs come before any deployment outside localnet. `scripts/ops`, which serves the multisigs of real clusters, does not cover this program yet.

## 9. Open for the owner

None of these is decided. Each has a place where it would go.

| Question | Where |
|---|---|
| Who is the approver? One key that can be lost, or several people behind a shared address (§5) | Named when the config is created |
| Is a tenth a week slow enough? Two dishonest signers decide most disputes of rides booked from day 24, and with staged disputes from day 10 (§1), not after seven weeks | `ONE_IN` and `BETWEEN_POSTINGS` in `ride-core/src/draw.rs` |
| Who is on the first lists? Nothing limits them but the two signatures | The first `approve_pool` |
| What is the text of the statement of who may be a reviewer, and where is it published? | Its hash goes into `submit_pool` |
| Should an approver who cannot be reached be replaceable after a long public wait (§5)? | Not built, on purpose |
| Should the fallback still favour the driver when no panel was possible? Yes for now (owner, 2026-12-25). Look again once it is known how often it happens | `rides::expire_dispute` |
| Are reviewers paid (D9)? | A small amount, yes in principle (owner, 2026-12-24). How much, who pays and when is a proposal only: `docs/rides/neighbor-pay.md` |
| Six claims at once are approved for this draft (`docs/decisions/DECISIONS.md`, 2026-12-24). Is that enough against staged disputes (§1, §7)? They still work, at three times the price ([`staged-disputes.md`](staged-disputes.md)). First lists of about 100 + 100 are decided (owner, 2026-12-24) | Who is on the first lists; the minimum stays `MIN_LIST` |
| Should somebody decide at most twelve disputes a month, finished ones included? Counting finished disputes makes staged ones stronger: on 20 + 20 lists, about 96 of them in 30 days would use up everybody | `release_claim` |

## 10. Not tested

- Anything outside a local validator and bankrun: no devnet, no real USDC, no load.
- The signature check against more than the recorded beacons and the comparison values of `contracts/drand`. No proof and no outside review. The pairing itself is the Solana runtime's code.
- Whether drand's relays stay reachable. If drand stopped, there would be no panels, and the fallback would decide.
- An approver that is a shared address (multisig) instead of a single key.
- Whether an approver really checks people. The tests show that lists need the signature, not that it means anything.
- The figures of §1 come from a simulation, with assumptions about how many honest people answer.
- The app: it follows the same draw, limits and times (`core/src/draw.ts`, `panel.ts`), but simulates the panel on the device and does not call this program.
- Collusion among reviewers, and whether real people claim and answer in time.
- No external review.
