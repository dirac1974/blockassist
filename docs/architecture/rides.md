# Rides program

**Owner**: Lead Smart Contract Engineer
**Date**: 2026-12-23
**Code**: `contracts/programs/rides/src/lib.rs` (accounts, money) and `contracts/ride-core/` (states, clocks, split). This page matches both; change them together.
**Rules**: `core/rules/ride-rules.json` and its `vectors.json`, shared with the app's TypeScript core.
**Tests**: `contracts/tests/rides.spec.ts`, `contracts/ride-core/tests/`.
**Status**: tested on a local validator in CI. Not audited. **Not deployable to any cluster but localnet**, see §7.

## 1. What it does

It holds one fixed fare for one ride between one rider and one driver, and divides it. It does not match riders with drivers, set prices or know where anybody is.

Two things it does not do yet, which matter more than the rest of this page:

- **There is no jury.** `resolve_dispute` is a reserved seat that nobody can use. A dispute ends only by an offer both sides signed, or by the fallback after 7 days (§5).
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
                                                                                                Panel ──resolve_dispute (no caller exists)
                                                                                                      ──expire_dispute (fallback)──► Settled
```

`Settled` and `Cancelled` are final. They record what each side is owed; `pay_out` and `close_ride` follow. `expire_dispute` also works from `Agreeing`, when nobody asked for the panel.

| From | Instruction | To | Who signs | Condition |
|---|---|---|---|---|
| (none) | `book_ride(ride_id, driver, fare, terms_hash)` | Booked | Rider, and `payer` for the rent | Not paused; pinned USDC mint; fare $7 to $250 in whole cents; driver is not the rider |
| Booked | `accept_ride(fare, terms_hash)` | OnTheWay | Driver | Within 3 minutes; fare and terms equal the booked ones |
| Booked, OnTheWay | `cancel_ride` | Cancelled | Either side | Before the deadline |
| Arrived | `cancel_ride` | Cancelled | Rider at once; driver after a 10 minute wait | Before the deadline |
| Booked, OnTheWay, Arrived | `expire_ride` | Cancelled | Anyone | From the deadline on |
| OnTheWay | `mark_arrived` | Arrived | Driver | A claim; no money depends on it |
| Arrived | `start_trip` | InTrip | Rider only | The signature is the evidence that both met |
| InTrip | `end_trip` | Ended | Either side; anyone after 12 hours | |
| Ended | `confirm` | Settled | Rider | Driver gets the whole fare |
| Ended | `finalize` | Settled | Anyone | From the payout deadline on; driver gets the whole fare |
| Ended | `open_dispute(asked)` | Agreeing | Either side | Before the payout deadline; amount above zero. The amount is a claim, not an offer |
| Agreeing | `make_offer(refund)` | Agreeing | Either side | Within 24 hours |
| Agreeing | `accept_offer(refund)` | Settled | The other side | Within 24 hours; must name exactly the latest offer |
| Agreeing | `ask_panel` | Panel | Either side; anyone after 24 hours | Closes the offers |
| Panel | `resolve_dispute(rider_bps)` | Settled | Resolver PDA of `JURY_PROGRAM_ID` | No such program exists |
| Agreeing, Panel | `expire_dispute` | Settled | Anyone | 7 days after the dispute was opened |
| Settled, Cancelled | `pay_out(to)` | unchanged | Anyone | Once per side |
| Settled, Cancelled | `close_ride` | closed | Anyone | Both sides paid |

Admin instructions: `initialize_config` (upgrade authority, once), `propose_admin`, `accept_admin`, `set_paused`.

## 3. Clocks

Before a deadline only people act; from the deadline on only the clock does. The two never overlap, so nobody can race a deadline. "The clock" is any signer: no bot has a privilege, and a late call changes nothing but the time of payment.

| Clock | Length | From | Then |
|---|---|---|---|
| Accept | 3 minutes | booking | full refund |
| Driver may leave | 10 minutes | arrival | the driver may cancel, full refund |
| No progress | 2 hours | accepting, and again from arrival | full refund |
| Trip | 12 hours | start | the trip counts as ended |
| Payout | 24 hours, or 72 hours if the clock ended the trip | the ending; for a clock ending, the moment it was reported | driver is paid |
| Agree | 24 hours | dispute | panel |
| Fallback | 7 days | dispute | §5 |

## 4. Money

- The fare moves once, at booking, into the vault: the USDC token account of the ride PDA `[b"ride", rider, ride_id]`. There are no fees.
- Settling only writes `rider_due` and `driver_due`; together they are always the fare. It touches no token account, so one side's closed or frozen account cannot stop the other side's money.
- `pay_out` pays one side. Anyone can push the money to that side's own associated token account; only the side itself can name another account, and it must own it.
- Offers are whole cents and are kept exactly as signed. Only a verdict is a share (basis points), rounded up to the cent for the rider.
- `close_ride` returns the rent, and any tokens somebody sent to the vault by hand, to `payer`.

## 5. Disputes without a jury

| How it ends | Rider gets back |
|---|---|
| One side accepts the other's offer within 24 hours | The offer |
| 7 days pass | The highest refund the driver ever offered, else nothing |

A trip that never started cannot be disputed and needs no dispute: `expire_ride` gives the whole fare back.

This favours the driver. A driver who ends a started trip at once and offers nothing is owed the whole fare on day 7; a dispute only delays that. **No real money may be put in before a verdict is possible.**

## 6. Trust limits

| Who | Can | Cannot |
|---|---|---|
| Upgrade key | Replace the code, and so move every fare | Nothing is out of reach until the key is frozen or behind a time lock |
| Whoever deploys at `JURY_PROGRAM_ID` | Divide every disputed fare, between the two sides only | Pay a third party; touch a ride that is not in `Panel` |
| Admin | Stop new bookings; hand over the role in two steps | Touch a booked ride |
| USDC issuer | Freeze the vault or an account: payouts wait for the thaw | Change what is owed |
| Rider, driver | What §2 says | Settle a dispute alone; take back a signed offer after it was accepted |

Also outside the program: a ride's location or conduct is never proved on-chain; the app's safety hold does not stop the on-chain clocks; the terms hash must be salted (32 random bytes), because an unsalted hash of an address or a name can be guessed. Keys, amounts and times are public.

## 7. The reserved jury ID

`JURY_PROGRAM_ID` is `kCAUevGzgNKebLVZJHBbFZJHWZAh3r6BqU7HBo9cYcZ`, a placeholder for a program that does not exist. It is a constant so that no admin can appoint a resolver. Nobody is known to hold a key for it, but that is not something the chain enforces: **whoever deploys a program at that ID decides every ride dispute.**

Therefore, until the owner has decided on the jury (`docs/dispute/jury-spec.md` §13):

- `scripts/devnet/deploy-programs.sh` and `.github/workflows/deploy-devnet.yml` refuse `rides` on every cluster but a local validator, and every plan prints the warning.
- `scripts/devnet/verify-deploy.ts` fails if anything is found at the rides ID or the jury ID on another cluster.
- `scripts/devnet/cluster-policy.ts` lists the ID with its reason. `set-program-ids.ts --check` accepts exactly that name with exactly that value; any other unknown ID fails.

When a jury program is built, its real ID replaces the constant, the entry is removed (the check then asks for it), and both programs are audited together.

These are guards in our own tooling. They do not stop somebody else from deploying a copy.

## 8. Attacks considered

Test names are from `contracts/tests/rides.spec.ts`.

| # | Attack | Why it fails | Test |
|---|---|---|---|
| 1 | A stranger redirects a payout | A stranger can only push to the side's own associated account | `a stranger can only push money to the side's own ATA` |
| 2 | Paying twice, or before settlement | `pay_out` takes the amount due and leaves zero | `pays nothing before the ride is settled, and nothing twice` |
| 3 | Paying from another ride's vault or a fake one | The vault must be the associated account of this ride | `is paid only from its own vault` |
| 4 | A forged verdict | The resolver is a PDA of `JURY_PROGRAM_ID` and must sign | `nobody can give a verdict` |
| 5 | The rider swaps in a cheaper ride while the driver accepts | The driver signs the fare and the terms hash | `a rider cannot swap in a cheaper ride` |
| 6 | An offer is lowered just before it is accepted | Accepting names the amount | `an offer changed at the last moment is not accepted` |
| 7 | A closed or frozen account blocks the other side | Settling needs no token account; payouts are separate | `a rider who closed their token account ...`, `a frozen token account blocks only its owner` |
| 8 | Creating the vault first, or sending tokens to it | Creation tolerates an existing account; amounts come from the ride, not the balance | `works when somebody created the vault account first`, `tokens sent to the vault by hand ...` |
| 9 | Trapping the fare by silence | Every state has a deadline that anyone can use | `a trip that never started ...`, `without an answer ...`, `a trip nobody ended ...`, `a dispute nobody touched again ...` |
| 10 | The admin or a pause traps the fare | Pause blocks `book_ride` only; no admin instruction takes a ride | `pause stops new bookings and nothing else`, `no instruction lets the admin touch a ride` |

Not defended on-chain: the driver who ends a started trip at once (§5), a rider and driver who are the same person with two wallets (they only move their own money), and anything the upgrade key does.

## 9. Not tested

- A successful `resolve_dispute` call. Only refusals can be tested on-chain without a jury; the split itself is tested in Rust.
- Anything on devnet, with real USDC or under real load. No external review.
