# Handoff: how to go on with the ride app

**Paused** on 2026-12-24, **going on** since 2026-12-25 with the owner's word. **Owner of this page**: PM. Read this first, then `docs/decisions/DECISIONS.md` from 2026-12-23 on. Whoever goes on updates or deletes this page.

## Where things stand

Fifteen draft pull requests, #48 to #62, each based on the one before. **Nothing is merged, deployed or marked ready, and no real money or key is involved.** All of them were mergeable, with green CI, when this page was written; look again before relying on it. The newest code is on the last branch, `feature/RIDE-014-safety-note`.

Merge order (**#58 comes before #57**):

| # | Branch | What it adds |
|---|---|---|
| 48 | `fix/RIDE-000-integration-green` | The older drafts #40 to #47 combined and repaired |
| 49 | `feature/RIDE-002-contracts` | `rides` program |
| 50 | `feature/RIDE-001-integration` | Ride app in practice mode |
| 51 | `feature/RIDE-003-jury` | `jury` program: sealed votes |
| 52 | `feature/RIDE-004-draw` | Random draw (drand) |
| 53 | `feature/RIDE-005-lists` | Reviewer lists: slow changes, two signatures |
| 54 | `feature/RIDE-006-app-panel` | Practice panels follow the programs' rules |
| 55 | `feature/RIDE-007-accounts` | Signing in, stand-in wallet, practice money |
| 56 | `feature/RIDE-008-chain` | The app on the real programs, on one computer ("the town") |
| 58 | `feature/RIDE-009-town-panel` | Neighbors on the real programs |
| 57 | `feature/RIDE-010-invite` | Invite a friend |
| 59 | `feature/RIDE-011-six-cases` | Six open cases for a neighbor instead of two |
| 60 | `feature/RIDE-012-driver-privacy` | The driver's phone forgets the rider |
| 61 | `feature/RIDE-013-72-hours` | Drivers are paid 72 hours after the ride instead of 24 |
| 62 | `feature/RIDE-014-safety-note` | No hold after a safety report; a note on the person's own phone |

#48 covers #40 to #47, which are still open; close them once #48 is merged, if the owner agrees.

## The last fix: two open tabs (#62)

An independent check found that an offer a driver had answered could come back between two open tabs, with the rider's first name and exact places. Commit e2a3e2d fixes that; `app/src/adapters/town/join.ts` holds one table that says for every saved field which tab wins. The reviewer then found nothing that should block a merge: 576 tries with answered offers, 300 with opposite actions at once, 176 rider runs, 6,000 random pairs of states. That check used a stand-in for the town, not the real one, a browser or a phone.

**The three small faults it named are fixed** (town mode, test money only):

1. A booking that one tab has sent stays, whoever has given it up and whoever saved last. Both tabs' copies are joined first, and only then an unsent one is left out.
2. An old case that was taken out is remembered by its address, so a sleeping tab does not bring it back, and its practice credit counts once.
3. If the town tells two tabs different pasts, they come to rest, and one of them says that something is wrong with the town. The ten saves a second were measured with the short waits of the tests; the app itself waits up to 4 seconds between tries.

A second check of that fix found two new faults, both from lines that were taken out because no test had noticed. The lines are back, each with a test:

- "Begin again" could stay set in the other tab, and the next restart of the town then took the ride list away unasked. The same could happen, and had before, if only one tab had taken the town for a new one; that is closed too.
- A tab that was slow to look at an offer could put it in the place of the next one, and both were gone.

**Lesson:** a rule that no test notices is not proof that the rule is not needed. Think of the tab that is late, asleep or closed before taking one out.

**Left as it is:** if somebody taps yes in both tabs within a few milliseconds, both can sign (10 of 160 tries). The program takes one and refuses the other, no money moves, and both tabs show the ride. To rule it out, a lock would have to be held across tabs while the town is asked, and a tab that hangs would then block the other one.

Every rule of these fixes was taken out once, and a test fails for each. The random tests are `driverTabs.test.ts`, `tabs.test.ts` and `join.test.ts` in `app/test/town`; the last one has three tabs in any order.

**On a very busy computer** journeys with the town can fail by chance, because the ride goes on by itself while the test is still looking: a driver says yes, the rider says "All good", an invitation to the neighbors comes. Three of 66 did on a fully loaded one; both runs in CI passed them all. The start tests in `town/test/skip.test.ts` can run into their limit of 30 seconds in the same way.

## What to do next, in this order

1. Done: the last code of #62 (4237584) was checked by somebody who did not write it, and nothing blocks the merge. The three low points that were left are fixed in a draft pull request of their own, `feature/RIDE-015-low-points`:
   - A step that another tab has ended is only reported as done if the chain shows it. Otherwise the person reads that nothing was sent, or that we do not know yet. The fault was in every step, not only in "Accept" (`deliver()` in `engine.ts`, `ended.test.ts`).
   - `sameToTheMinute` in `app/e2e/lib/person.mjs` notices a time that is gone or has moved.
   - "does not name news that is heard while the accounts are read" no longer depends on timers. The start tests of the town load only what they need, and the journeys with the town allow for a ride that goes on by itself.
2. When every pull request is green, merge them in the order above, one after the other, with merge commits and never squashed; look at `main` after each and stop at the first red check. The owner left this strategy to the lead and said on 2026-12-25 to go on. `grok_feedback.md` conflicts on almost every merge upwards: keep both entries.
3. Bring the owner the open questions below. Do not answer them yourself.
4. Then: retire `mobile/` in its own pull request (step R4 of `docs/ROADMAP.md`), real phones and people over 70 (R6), a public test network (R5).

## What the owner has decided, and what not

Approved, for drafts only: no mediator first, no $50 minimum, split refunds; the draw with drand, 10 invited for 5 seats, at least 20 riders and 20 drivers; lists change by a tenth a week at most, with a second signature; sign-in, town and invite link without rewards; six open cases; no hold after a safety report; payment after 72 hours; push every commit.

Answered at the pause (last entry of `docs/decisions/DECISIONS.md`): the merge strategy is the lead's; the owner is the second approver for now; neighbors are to be paid a small amount, and first lists are to have about 100 and 100, both without anything built; no "more time" button and no taking "All good" back.

Answered on 2026-12-25: the seven-day rule stays as it is for now, and the work and the merging go on.

**Open, for the owner:**
- Who asks people who work with victims to check the safety pages: the owner consults an attorney first. **Needed before any real ride.** Contact nobody.
- The proposal for neighbor pay in `docs/rides/neighbor-pay.md`: $1 a case, paid by the project, at most $100 a month in a trial. An attorney has to see it first. Do not build it.
- How long words about a lost item may stay on a driver's phone, and whether a rider should use a new address for every ride.
- An account with a wallet service, the app's public address, outside reviews, any spending.

**Never approved:** deploying, real money, real keys, opening accounts with providers, spending.

## Running it

Node 24, Rust with the GNU toolchain on Windows, Chrome for the journeys, the `gh` tool.

```
cd core && npm ci && cd ../app && npm ci && cd ../town && npm ci && cd ..
cd app && npm run build:web && cd ..            # the app the demo serves
npm run town --prefix town -- 8091              # demo: http://localhost:8091
```

On Windows the town needs `llvm-mingw` in `town/tools/llvm-mingw` or named in `TOWN_LLVM_MINGW` (`town/README.md`).

| Check | Command, in its folder |
|---|---|
| Types, unit tests | `npx tsc --noEmit` and `npx vitest run` in `app`; `npx vitest run` in `core` |
| Journeys in Chrome | build `app` with `EXPO_PUBLIC_GEO=bundled EXPO_PUBLIC_APP_LINK=https://blockassist.example`, then `npm run e2e`, and `npm run e2e -- --town` for the real programs |
| Programs on a validator | GitHub CI only |

- **The town's programs are pinned** in `town/programs/programs.json` to CI run 51697456841. GitHub deletes that file about 90 days after the run. If a program changes, pin the new run from the same commit and check both SHA-256 values.
- **Journeys that edit saved data by hand must close the app first** (see `erase` in `app/e2e/journeys/05-driving.mjs`). Otherwise the running app saves over the change, and the journey fails by chance.
- **Two folders of the same repository must not share a branch**, and nobody should commit a whole directory in a folder somebody else is working in.

## Working rules that proved their worth

- Whoever wrote a change does not review it. The independent checks found every serious fault of the last days, several of them in fixes.
- For each new rule, remove it once and see a test fail.
- Say what was not tested. Never tested so far: a real phone, Safari or Firefox, a real screen reader, Spanish read by a native speaker, people over 70, a public test network, an outside audit.
- The repository is public: no names, mail addresses or paths of anybody's computer in it.

## Known limits, not faults to rediscover

- The two people who sign the reviewer lists decide who can vote (`docs/architecture/jury.md`). About 40 staged disputes still work against lists of 20 and 20 (`docs/architecture/staged-disputes.md`).
- What a driver can still find out about a rider is listed in `docs/rides/SPEC.md`.
- In practice mode, two tabs saving at the same instant can still lose a ride or a price, and a clock set back and then corrected can settle a ride early. No real money is involved.
- The town's head start lasts for about 60 paid rides; then start it again (`docs/rides/TOWN.md`).
- `rides` and `jury` refuse every network but a local validator, and their program IDs are placeholders. Only the owner may lift that.
