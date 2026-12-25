# Rides program

**Owner**: Lead Smart Contract Engineer
**Date**: 2026-12-23
**Code**: `contracts/programs/rides/src/lib.rs` (accounts, money) and `contracts/ride-core/` (states, clocks, split). This page matches both; change them together.
**Rules**: `core/rules/ride-rules.json` and its `vectors.json`, shared with the app's TypeScript core.
**Tests**: `contracts/tests/rides.spec.ts`, `contracts/ride-core/tests/`.
**Status**: tested on a local validator in CI. Not audited. **Not deployable to any cluster but localnet**, see §7.

## 1. What it does

It holds one fixed fare for one ride between one rider and one driver, and divides it. It does not match riders with drivers, set prices or know where anybody is.

Two weaknesses matter more than the rest of this page:

- **Two key holders fill the lists of reviewers.** `resolve_dispute` takes its verdict from the jury program (`jury.md`). It draws the reviewers at random from lists that its operator writes and its approver signs, so the two together can still fill them with accounts of their own: at once with the first lists, later within weeks (`jury.md` §1). No program can check who may be a reviewer; both signers vouch for it.
- **Users do not govern anything on-chain today.** The upgrade key can replace this code (§6).

## 2. States

```
Booked ──accept_ride──► OnTheWay ──mark_arrived──► Arrived ──start_trip──► InTrip ──end_trip──► Ended ──confirm / finalize──► Settled
   │                       │                          │                                           │
   └───────────────────────┴── cancel_ride ───────────┘                                     open_dispute
                           │   expire_ride                                                        ▼
                           ▼                                                                  Agreeing ──accept_offer──────────► Settled
                       Cancelled (full refund)                                                    │ ask_panel
                                                                                                  ▼
                                                                                                Panel ──resolve_dispute (jury program)──► Settled
                                                                                                      ──expire_dispute (fallback)──► Settled
```

`Settled` and `Cancelled` are final. They record what each side is owed; `pay_out` and `close_ride` follow. `expire_dispute` also works from `Agreeing`, when nobody asked for the panel. Not drawn: `concede`, from `Agreeing` and `Panel` to `Settled`.

| From | Instruction | To | Who signs | Condition |
|---|---|---|---|---|
| (none) | `book_ride(ride_id, driver, fare, terms_hash)` | Booked | Rider, and `payer` for the rent | Not paused; pinned USDC mint; fare $7 to $250 in whole cents; driver is not the rider |
| Booked | `accept_ride(fare, terms_hash)` | OnTheWay | Driver | Within 3 minutes; fare and terms equal the booked ones |
| Booked | `cancel_ride` | Cancelled | Rider only | Before the deadline. A driver who does not want the ride lets the 3 minutes pass |
| OnTheWay | `cancel_ride` | Cancelled | Either side | Before the deadline |
| Arrived | `cancel_ride` | Cancelled | Rider at once; driver after a 10 minute wait | Before the deadline |
| Booked, OnTheWay, Arrived | `expire_ride` | Cancelled | Anyone | From the deadline on |
| OnTheWay | `mark_arrived` | Arrived | Driver | A claim; no money depends on it |
| Arrived | `start_trip` | InTrip | Rider only | The signature is the evidence that both met |
| InTrip | `end_trip` | Ended | Either side; anyone after 12 hours | After 12 hours the trip counts as ended at that deadline, whoever sends this |
| Ended | `confirm` | Settled | Rider | Driver gets the whole fare |
| Ended | `finalize` | Settled | Anyone | From the payout deadline on; driver gets the whole fare |
| Ended | `open_dispute(asked)` | Agreeing | Either side | Before the payout deadline; at least one cent. The amount is a claim, not an offer. A report that asks for nothing is a note in the app: it is refused here and stops no clock |
| Agreeing | `make_offer(refund)` | Agreeing | Either side | Within 24 hours |
| Agreeing | `accept_offer(refund)` | Settled | The other side | Within 24 hours; must name exactly the latest offer |
| Agreeing, Panel | `concede` | Settled | Either side | Before the 7 days are over. The signer gives up everything: the rider pays the whole fare, or the driver returns it |
| Agreeing | `ask_panel` | Panel | Either side; anyone after 24 hours | Closes the offers |
| Panel | `resolve_dispute(rider_bps, disputed_at)` | Settled | Resolver PDA of `JURY_PROGRAM_ID` | Nobody can sign it (§7). `disputed_at` must be this ride's |
| Agreeing, Panel | `expire_dispute` | Settled | Anyone | 7 days after the dispute was opened |
| Settled, Cancelled | `pay_out(to)` | unchanged | Anyone | Once per side |
| Settled, Cancelled | `close_ride` | closed | Anyone | Both sides paid |

Admin instructions: `initialize_config` (upgrade authority, once), `propose_admin`, `accept_admin`, `set_paused`.

## 3. Clocks

Before a deadline only people act; from the deadline on only the clock does. The two never overlap, so nobody can race a deadline. "The clock" is any signer: no bot has a privilege, and a late call changes nothing but the time of payment. `settled_at` is the time of the settling call.

| Clock | Length | From | Then |
|---|---|---|---|
| Accept | 3 minutes | booking | full refund |
| Driver may leave | 10 minutes | arrival | the driver may cancel, full refund |
| No progress | 2 hours | accepting, and again from arrival | full refund |
| Trip | 12 hours | start | the trip counts as ended |
| Payout | 72 hours, whoever ended the trip | the ending; for a clock ending, the 12-hour deadline | driver is paid |
| Agree | 24 hours | dispute | panel |
| Fallback | 7 days | dispute | §5 |

A trip nobody ended can therefore be reported and paid in one go once 12 + 72 hours have passed. Whoever wants to object to such a trip sends `end_trip` and `open_dispute` in one transaction before that.

**Why 72 hours** (it was 24 when a person ended the trip): a rider who needs time after a bad ride has to do nothing, and that looks like any rider who forgot to answer (`safety-hold.md`). The price is paid by drivers who get no "All good", and by whoever paid for the booking, whose rent comes back two days later. `ride-rules.json` still has two numbers, one for each way a trip can end. They are equal, and the tests check both.

**The longest ride did not get longer.** A trip nobody ended already waited 72 hours. From booking to the last settlement it is at most 3 minutes, 2 + 2 + 12 hours, 72 hours and 7 days, less than 11 days. A trip that a person ended is now settled 3 + 7 days after its end at the latest, instead of 1 + 7. The clocks of a panel count from the dispute and do not change.

**A safety hold has no on-chain counterpart yet.** In the app a safety report stops the ride's clocks and keeps the fare on hold. The program knows nothing of it: its clocks run on, and after a safety report about a finished trip anyone can still have the driver paid. A rider can stop that only with `open_dispute`, which gains 7 days.

## 4. Money

- The fare moves once, at booking, into the vault: the USDC token account of the ride PDA `[b"ride", rider, ride_id]`. There are no fees.
- Settling only writes `rider_due` and `driver_due`; together they are always the fare. It touches no token account, so one side's closed or frozen account cannot stop the other side's money.
- `pay_out` pays one side. Anyone can push the money to that side's own associated token account (ATA). The side itself can name any token account it owns. **From 30 days after `settled_at`, anyone can name such an account**; the owner is checked in every case.
- Why the 30 days: a side can sign its ATA over to somebody else, and nobody can create a second one. Without this rule the ride could never be closed and the rent of whoever paid for the booking would be lost. If the side has no usable account at all:
  - A closed ATA can be created again by anyone, at any time.
  - After 30 days the caller creates an ordinary token account with the side as its owner and pays into that, in one transaction. Only the owner can move the money. `RidePaid` names the account, so the app can show where it went.
  - An account frozen by the USDC issuer cannot receive; after 30 days another account of the same side can.
- Offers are whole cents and are kept exactly as signed. Only a verdict is a share (basis points), rounded up to the cent for the rider.
- `close_ride` returns the rent, and any tokens somebody sent to the vault by hand, to `payer`.

## 5. How a dispute ends

| How it ends | Rider gets back |
|---|---|
| One side accepts the other's offer within 24 hours | The offer |
| One side gives up (`concede`), at any time before the 7 days are over | Nothing if the rider gave up; the whole fare if the driver did |
| A panel gives its verdict before the 7 days are over (`jury.md`) | 0 to 100%, rounded up to the cent |
| 7 days pass | The highest refund the driver ever offered, else nothing |

A trip that never started cannot be disputed and needs no dispute: `expire_ride` gives the whole fare back.

The fallback favours the driver. Without a verdict, a driver who ends a started trip at once and offers nothing is owed the whole fare on day 7. There is no verdict if no lists were public 72 hours before the booking, if too few invited people claim a seat, or if nobody submits the draw in time. Whether the fallback should favour the driver in those cases too is open for the owner. **No real money may be put in while one operator fills the lists.**

## 6. Trust limits

| Who | Can | Cannot |
|---|---|---|
| Upgrade key | Replace the code, and so move every fare | Nothing is out of reach until the key is frozen or behind a time lock |
| Jury operator and approver together, through the jury program | Fill the lists that reviewers are drawn from, a tenth a week, and so decide most fares in `Panel` in the end. Each alone can stop new lists; without any lists the fallback applies | Pay a third party; touch a ride in any other state |
| Upgrade key of the jury program | Decide every fare in `Panel` | The same |
| Admin | Stop new bookings; hand over the role in two steps | Touch a booked ride |
| USDC issuer | Freeze the vault or an account: payouts wait for the thaw | Change what is owed |
| Rider, driver | What §2 says | Settle a dispute alone; take back a signed offer after it was accepted |

Also outside the program: a ride's location or conduct is never proved on-chain; the app's safety hold does not stop the on-chain clocks (§3); the terms hash must be salted (32 random bytes), because an unsalted hash of an address or a name can be guessed. Keys, amounts and times are public.

## 7. The jury seat

`resolve_dispute` accepts one signature: the PDA `[b"resolver"]` of `JURY_PROGRAM_ID`. A PDA has no private key; only the program it is derived from can sign for it. So only the jury program can give a verdict (`jury.md`).

The ID is a constant, so no admin can appoint another resolver, and there is no build flag for tests. **It is a placeholder** (ADV-F-014), and rides trusts whatever runs there: whoever holds that key could deploy a program of their own. Real IDs come before any deployment outside localnet. `set-program-ids.ts --check`, whose tests run in CI, fails if the constant differs from the jury's `declare_id!` or cannot be read, also behind a `cfg` attribute.

Both programs stay on localnet until the owner decides otherwise (`docs/decisions/DECISIONS.md`, 2026-12-23). The random draw and the two signatures on the lists exist as drafts and do not change that by themselves:

- `scripts/devnet/deploy-programs.sh` and `.github/workflows/deploy-devnet.yml` refuse `rides` and `jury` on every cluster but a local validator.
- `scripts/devnet/verify-deploy.ts` fails if anything is found at either ID on another cluster. Both scripts look at the genesis hash as well as the URL, because a loopback URL can be a tunnel.
- The ID check fails if either program is taken off that list while a safeguard or the owner's decision is missing.

These are guards in our own tooling. They do not stop somebody else from deploying a copy. Both programs are audited together.

## 8. For whoever stores rides off-chain

- **The key of a ride is (`ride`, `booked_at`)**, not the address alone. The address comes from the rider and the `ride_id`; once a ride is closed, the same rider can book the same `ride_id` again. `RideBooked` carries the time (`at`).
- A verdict names the dispute by its `disputed_at`, for the same reason: one meant for an earlier ride at the address is refused.
- `Ride.version` is 1. The last 64 bytes are zero and reserved, so that later fields do not change the size of booked rides.

## 9. Attacks considered

Test names are from `contracts/tests/rides.spec.ts`.

| # | Attack | Why it fails | Test |
|---|---|---|---|
| 1 | A stranger redirects a payout | A stranger can only push to the side's own ATA, and after 30 days only to an account that side owns | `a stranger can only push money to the side's own ATA`, `after 30 days anyone can pay a side ...` |
| 2 | Paying twice, or before settlement | `pay_out` takes the amount due and leaves zero | `pays nothing before the ride is settled, and nothing twice` |
| 3 | Paying from another ride's vault or a fake one | The vault must be the associated account of this ride | `is paid only from its own vault` |
| 4 | A forged verdict | Only the jury program can sign for the resolver (§7) | `no key can give a verdict ...`; `verdict_tests.rs` |
| 5 | The rider swaps in a cheaper ride while the driver accepts | The driver signs the fare and the terms hash | `a rider cannot swap in a cheaper ride` |
| 6 | An offer is lowered just before it is accepted | Accepting names the amount | `an offer changed at the last moment is not accepted` |
| 7 | A closed or frozen account blocks the other side | Settling needs no token account; payouts are separate | `a rider who closed their token account ...`, `a frozen token account blocks only its owner` |
| 8 | Creating the vault first, or sending tokens to it | Creation tolerates an existing account; amounts come from the ride, not the balance | `works when somebody created the vault account first`, `tokens sent to the vault by hand ...` |
| 9 | Trapping the fare by silence | Every state has a deadline that anyone can use | `a trip that never started ...`, `without an answer ...`, `a trip nobody ended ...`, `a dispute nobody touched again ...` |
| 10 | The admin or a pause traps the fare | Pause blocks `book_ride` only; no admin instruction takes a ride | `pause stops new bookings and nothing else`, `no instruction lets the admin touch a ride` |
| 11 | A side gives away its ATA to keep the sponsor's rent locked | After 30 days the money can go to any account of that side | `after 30 days anyone can pay a side ...` |
| 12 | Conceding for somebody else | Only the two sides can sign, each for itself | `either side can give up everything ...` |

Not defended on-chain: a dishonest jury operator and approver (§1), the driver who ends a started trip at once and gets no verdict (§5), a rider and driver who are the same person with two wallets (they only move their own money), and anything the upgrade key does.

## 10. Not tested

- Anything on devnet, with real USDC or under real load. No external review.
- What the jury leaves open: `jury.md` §9 and §10.
