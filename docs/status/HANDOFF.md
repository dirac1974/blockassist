# Handoff: how to go on with the ride app

**Paused**: 2026-12-24, late evening (Pacific), at the owner's request. **Owner of this page**: PM. Read this first, then `docs/decisions/DECISIONS.md` from 2026-12-23 on. Whoever goes on updates or deletes this page.

## Where things stand

Fifteen draft pull requests, #48 to #62, each based on the one before. **Nothing is merged, deployed or marked ready, and no real money or key is involved.** All of them were mergeable, with green CI, when this page was written; look again before relying on it. The newest code is on the last branch, `feature/RIDE-014-safety-note`.

Merge order, once the owner says so (**#58 comes before #57**):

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

## Unfinished: two open tabs (#62)

An independent check of commit 8b03b5b found two faults in how two open tabs of the app join what they saved (town mode, `app/src/adapters/town/`):

1. **Medium.** A driver accepts an offer with two tabs open: the offer comes back, with the rider's first name and exact places, for up to five minutes. This undoes part of #60.
2. **Low, older.** A declined offer can come back, and a tap on yes then takes the ride.

<!-- STATE-OF-FIX -->
The fix was under way when this page was written. Look at the newest commits of `feature/RIDE-014-safety-note`, and for a branch `feature/RIDE-015-tabs-wip`, which holds it if it was not finished.
<!-- /STATE-OF-FIX -->

## What to do next, in this order

1. Finish the point above, let somebody who did not write it check it, and get CI green on #62.
2. Ask the owner the open questions below. Do not answer them yourself.
3. Merge only on the owner's word, in the order above. `grok_feedback.md` conflicts on almost every merge upwards: keep both entries.
4. Then: retire `mobile/` in its own pull request (step R4 of `docs/ROADMAP.md`), real phones and people over 70 (R6), a public test network (R5).

## What the owner has decided, and what not

Approved, for drafts only: no mediator first, no $50 minimum, split refunds; the draw with drand, 10 invited for 5 seats, at least 20 riders and 20 drivers; lists change by a tenth a week at most, with a second signature; sign-in, town and invite link without rewards; six open cases; no hold after a safety report; payment after 72 hours; push every commit.

**Open, for the owner:**
- When to merge.
- Who the second approver of the lists is, independent of the operator.
- Whether the seven-day rule should still favour the driver when no panel was possible.
- Whether neighbors are paid (D9), and whether the first lists should have about 100 riders and 100 drivers.
- A button "I need more time with this fare" (recommended: not yet) and taking "All good" back (recommended: not for now).
- Who asks people who work with victims to check the safety pages, and whether that may cost something. **Needed before any real ride.**
- How long words about a lost item may stay on a driver's phone, and whether a rider should use a new address for every ride.
- An account with a wallet service, the app's public address, outside reviews, any spending.

**Never approved:** merging, deploying, real money, real keys, opening accounts with providers, spending.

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
