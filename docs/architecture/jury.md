# Jury program

**Owner**: Lead Smart Contract Engineer
**Date**: 2026-12-23
**Code**: `contracts/programs/jury/src/lib.rs`, `contracts/programs/jury/src/seats.rs`, and the vote median in `contracts/ride-core/src/panel.rs`. This page matches them; change them together.
**Rules**: `core/rules/ride-rules.json`, shared with the app's TypeScript core.
**Tests**: `contracts/tests/jury.spec.ts`, `admin.spec.ts` (config and admin role), the panel test in `sdk/test/integration.spec.ts` (every panel event), unit tests in `lib.rs`.
**Status**: draft in an unmerged pull request, approved by the owner within limits (`docs/decisions/DECISIONS.md`, 2026-12-23). Tested on a local validator in CI. Not audited, not deployed. **Not deployable to any cluster but localnet**, see §7.

## 1. The weakness, first

**The operator picks the five reviewers. A dishonest operator seats five accounts of their own and so decides the refund.** Nothing on-chain can see it.

- **No random draw**, and no published pool. The draw comes next, in `seats.rs`.
- **No check of who may be a reviewer.** The program only checks that the five keys differ and have no part in the ride, its panel or its operation. It does not check that both drivers and riders are seated.
- **No alternates.** An absent reviewer leaves an empty seat.
- **No pay and no deposit** for reviewers.

A dishonest operator can only divide a fare between that ride's rider and driver. Together with one of them, that is the whole fare. No real money may be put in.

## 2. What it does

Five neighbors decide how a disputed ride's fare is divided. `rides` holds the money; this program sends it one number.

| Instruction | Who | When | Effect |
|---|---|---|---|
| `open_panel` | Operator, and whoever pays the rent | The ride is in `Panel` | Seats five reviewers |
| `commit_vote` | Each seated reviewer, once | 48 hours from seating | Stores a sealed vote |
| `open_vote` | Anyone who knows the salt | Once all five have voted, or after the 48 hours; for 6 hours after them | Shows the vote |
| `redraw_panel` | Operator | Once, if fewer than three opened votes name a refund, while there is time (§3) | Five other people, same steps |
| `finalize_panel` | Anyone | When every sealed vote is open, or the time is up | Sends the middle vote to `rides::resolve_dispute` |
| `close_panel` | Anyone | When the dispute is over | Rent back to whoever paid it |

- **Votes** are a refund of 0, 25, 50, 75 or 100%, or "cannot tell". The verdict is the median of the refunds named. With an even count it is the middle of the two. `rides` rounds up to the cent for the rider.
- **A sealed vote** is `SHA-256("blockassist:vote:1" ‖ panel ‖ round ‖ reviewer ‖ vote ‖ salt)`. The salt is 32 random bytes; without it six guesses would find the vote. Because the hash names the panel, round and reviewer, a copied one can never be opened. `contracts/programs/jury/src/vote-vectors.json` holds examples that the program's and the SDK's tests both check.
- **One panel per dispute.** Its address is `[b"panel", ride, disputed_at]`. A ride address that is booked and disputed again gets a panel of its own. Every panel event carries `ride` and `disputed_at`, so off-chain records can use the same key.

## 3. How it meets `rides`

| Case | What happens |
|---|---|
| Verdict before 7 days have passed since the dispute | It settles the ride |
| Verdict from 7 days on, to the second | `rides` refuses it (`TooLate`), whether or not anybody has called the fallback. Only `expire_dispute` settles the ride |
| A panel that could not finish in time | Cannot be seated: both windows and one more hour must fit before the 7 days end, so 113 hours after the dispute is the last moment |
| A first panel seated late | Gets no redraw if it uses its full time. Seated later than 65 hours after the dispute, its 48 hours of voting end too late; with a vote sealed but not opened, 59 hours is the limit |
| Two failed panels, or none seated | The 7-day fallback of `rides` (`rides.md` §5) |
| One side gives up (`concede`) while a panel is at work | The ride settles at once. The votes decide nothing |
| An offer while a panel is at work | `rides` refuses to make or accept one; offers end when the panel is asked |
| The ride is closed and its address booked again | The old panel has no say in the new ride. Its rent can still be returned |

Reviewers of a panel that a concession has stopped can still vote and open. That costs them a fee and changes nothing.

## 4. Trust limits

| Who | Can | Cannot |
|---|---|---|
| **Operator** | **Pick the five reviewers, and so decide the refund**; seat nobody, or seat them late | Change or count a vote, replace a panel that has a verdict, send money anywhere but to the ride's two sides |
| Admin | Propose an operator, also themself or an accomplice, and cancel a proposal; hand over the own role in two steps | Vote; be seated; make anybody the operator, or silence a reviewer, without that person's signature |
| Upgrade key of jury, or of rides | Replace the code, and so decide or move every fare | |
| Reviewer | Vote once, sealed; decline to vote or to open | Vote for another seat; change a vote |
| Whoever holds the salts | Read votes early; decline to open them after seeing others | Change them |
| Anyone | Open a vote whose salt they know, finalize, close | |

In the app's plan the salts are on the reviewer's phone and on the operator's server, so the operator can also see votes early. Reviewer keys and opened votes are public.

**A change of operator takes two signatures.** The admin proposes, the new operator accepts, and the old one keeps the role until then. The operator cannot vote, so a one-step change would let the admin silence a seated reviewer by naming them.

- A reviewer who accepts the role while seated gives up a vote not yet cast. The seat then stays empty. A vote cast before that still counts. The same holds for a reviewer who accepts the admin role.
- **The admin still decides who picks the reviewers.** An admin who proposes an accomplice, or themself, controls every panel seated afterwards, and the redraw of one that fails. Panels already seated keep their reviewers.
- If the operator's key is stolen, the admin can replace it only once a new operator has signed.
- The first operator is named when the config is created, without a signature. No panel exists then.

There is no pause: a dispute that is already open must go on.

## 5. Where it differs from the shared rules

`ride-rules.json` describes the whole product; the program does less.

| Rule | On-chain |
|---|---|
| Seats: at least two drivers and two riders, no known relation to either side | Not checked |
| A panel is seated within 12 hours | Not enforced; a late panel is allowed while there is time to finish |
| One redraw after a panel without a verdict | Only if the first panel was seated in time: at most about 65 hours after the dispute, or 59 if a vote stays unopened (§3) |
| After a failed redraw the fallback applies at once | The ride waits until 7 days have passed since the dispute |
| A safety report stops everything | Unknown to both programs (`rides.md` §3) |

## 6. Attacks considered

Test names are from `contracts/tests/jury.spec.ts`.

| # | Attack | Why it fails | Test |
|---|---|---|---|
| 1 | The operator seats five accounts of their own | **It does not fail** (§1) | None |
| 2 | Somebody else seats a panel | Only the operator's signature is accepted | `only the operator seats a panel ...` |
| 3 | A side, a payer, the operator or the admin sits on the panel, or one key sits twice | Refused when seating; operator and admin again when voting | `refuses anybody with a part in the ride ...`, `the admin alone cannot silence a reviewer ...` |
| 4 | The operator replaces a panel whose verdict they dislike | A redraw needs a finished round without a verdict, once, with other people | `an operator cannot replace a panel ...` |
| 5 | Copying another reviewer's sealed vote | The hash names the reviewer; the copy never opens | `a vote opens only as it was sealed ...` |
| 6 | Using a sealed vote on another ride | The hash names the panel | `a vote sealed for one ride is worthless on another` |
| 7 | Voting late, or after seeing opened votes | Nothing opens while a vote can still be cast | `only a seated reviewer votes, once, within 48 hours`, `nothing opens while somebody can still vote` |
| 8 | Holding back a vote to stop the verdict | After 6 hours it no longer counts | `a sealed vote that is never opened ...` |
| 9 | One panel's verdict on another ride, or on a later ride at the same address | The panel names the ride and the time of the dispute | `one ride’s panel cannot decide another ride`, `a ride booked again ...` |
| 10 | Racing the fallback | The verdict counts strictly before 7 days, the fallback from 7 days on | `a verdict counts until the last second ...` |
| 11 | Closing a panel at work, or taking its rent | Refused while the ride waits for it; rent goes only to its payer | `refused until the dispute is over ...` |
| 12 | The admin silences a reviewer by making them the operator | The reviewer has to sign (§4) | `the admin alone cannot silence a reviewer ...`, `the admin proposes, the new operator accepts ...` |
| 13 | Money sent to the panel's address to block it | The panel is created all the same; whoever pays its rent gets that money too | `money sent to the panel address beforehand ...` |
| 14 | A verdict without the jury | `rides` accepts only this program's resolver | `rides.spec.ts`: `no key can give a verdict ...`; `verdict_tests.rs` |

Attack 8 has a second side: a reviewer who sees the other votes opened can decide not to open their own. One withheld vote can change the verdict a lot: with votes of 0, 0, 100, 100 and 100% it falls from 100 to 50%. It can also take the panel below three answers. Reviewers have nothing at stake that would stop them.

## 7. Where it may run

`rides` and `jury` are refused on every cluster but a local validator **until there is a random draw and a check of who may be a reviewer**. That is the owner's condition.

- `scripts/devnet/deploy-programs.sh` and `.github/workflows/deploy-devnet.yml` refuse both. They accept exact program names only, so a path such as `./jury` is refused too.
- `scripts/devnet/verify-deploy.ts` fails if anything is found at either ID on another cluster.
- `scripts/devnet/set-program-ids.ts --check`, whose tests run in CI, fails if either program is taken off the list in `cluster-policy.ts` while one of the two safeguards has no test suite of that name. It sees that the suite is there and not skipped, not that it proves anything: a person has to read it, and the owner decides.

These are guards in our own tooling. They do not stop somebody else from deploying a copy.

The program ID is a **placeholder** (ADV-F-014), and `rides` trusts whatever runs at it. We hold no key for it, but somebody else might. Real IDs come before any deployment outside localnet. `scripts/ops`, which serves the multisigs of real clusters, does not cover this program yet.

## 8. Replacing the seat selection

`seats::choose` is the only code that decides who sits on a panel; `open_panel` and `redraw_panel` both go through it. A draw replaces its body and its input. The rule that a redraw seats nobody from the first round is in `redraw_panel`.

## 9. Not tested

- Anything outside a local validator and bankrun: no devnet, no real USDC, no load.
- The app: it simulates the panel on the device and does not call this program.
- Collusion among reviewers, and whether real people answer in time.
- No external review.
