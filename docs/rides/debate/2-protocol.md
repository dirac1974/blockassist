# Position 2: Protocol (Solana / Anchor)

**Add a new `rides` program with its own vault. Leave `escrow`, `marketplace` and `dispute` unchanged and out of the ride path.** Reuse their patterns (pinned mint, resolver PDA, entry-only pause), not their state machine.

(`escrow:N` = contracts/programs/escrow/src/lib.rs line N.)

## 1. Fit of what exists

| Ride need | Today | Fit |
|---|---|---|
| Rider asks, driver offers a fare | Assistant posts a priced listing first; amount must equal it (escrow:763). $0.05 fee, public title | Backwards |
| Minutes-long clocks | 7 d work, 72 h challenge, 14 d dispute (escrow:53-55) | Unusable |
| Arrive, start code, no-show, cancel fee | InProgress to `mark_delivered`, nothing between. Driver can mark done 1 s after accepting | Missing |
| Driver cancels | No instruction. Rider waits 7 d or disputes | Missing |
| Airport ride of $50+ | No auto-release (escrow:293-296). Silent rider means the driver must dispute, bond $10, and is refunded *against* if nobody rules | Harmful |
| Partial refund, tip | Whole vault, one payee (escrow:422-441) | Missing |
| $14 dispute | $10 minimum bond, 48 h evidence (dispute:59-60) | Disproportionate |
| Someone else pays network costs | Rent payer is hard-wired to the customer (escrow:692) | Blocks "no crypto" UX |
| Collateral, registry | Slashing halted; no other program reads the registry | Skip |

Adapting escrow rewrites nearly every transition, its tests and SDK. A thin layer over it cannot split money or shorten its clocks.

## 2. The `rides` program

Requests and offers stay **off-chain**; the first transaction books one chosen offer.

```
Booked -> Accepted -> Arrived -> InTrip -> Ended -> Settled
Booked/Accepted/Arrived -> Settled (cancel, no-show, timeout)
Accepted*/Arrived*/InTrip/Ended -> Disputed -> Settled     *only over a held fee
```

**Accounts:** `RidesConfig` (admin, mint, paused, max fare); `Ride` (rider, driver, **payer**, fare, cancel fee, terms hash, start commitment, timestamps, state, pending split); vault; `DriverStats` (counts, rating sum).

| Instruction | Signer | Rule / timeout |
|---|---|---|
| `book_ride` | rider + payer | Funds the fixed fare |
| `accept_ride` | driver | Within 3 min, else anyone refunds |
| `cancel` | either | Driver: full refund to rider, counted. Rider: free before acceptance, for 2 min after it, or when the driver is late; otherwise the cancel fee |
| `mark_arrived` | driver | A claim, not proof |
| `no_show` | driver | 5 min after arrival; cancel fee only |
| `start_trip` | **rider** | Proves both were present |
| `end_trip` | either | Anyone, 12 h after start |
| `confirm` (stars, tip) | rider | Pays the driver at once |
| `finalize` | anyone | 24 h after end, **any amount** |
| `settle_split(bps)` | both | Friendly settlement, any time before a verdict |
| `open_dispute` | either | Before `finalize` |
| `resolve_dispute(rider_bps)` | jury PDA | Before the 7-day deadline |
| `expire_dispute` | anyone | After it: started means driver paid; never started means rider refunded |
| `close_ride` | anyone | Rent to `payer` |

Cancel and no-show fees are **held 24 h and contestable**; the rest returns immediately. Otherwise tapping "arrived" from home is theft.

**Start code:** a 4-digit code hashed on-chain can be brute-forced in 10,000 tries. The digits are a right-car check between the phones; the chain relies on the rider's signature.

Accepted/Arrived with no progress for 2 h: anyone refunds the rider. Every state has a permissionless timeout. Fee: 0%.

**Never on-chain:** pickup, drop-off, route, live location, names, plates, phone numbers, chat, evidence files. A plain hash of an address is guessable, so commit to salted terms. Wallet, fare and timing remain public.

## 3. What "decentralized" can truthfully mean

| Part | Truth |
|---|---|
| Fare custody and payout rules | On-chain; no company key in the normal path |
| Disputes | User-run **only when a jury verdict moves the money**. The mediator path is not |
| Upgrade key | **Can replace the code and take every vault** until frozen or behind multisig + timelock |
| Admin key | Can stop new rides, cannot touch funded ones |
| Matching, indexer, maps, push, fee relay | Centralized. Can hide, delay or censor; cannot redirect fares |
| Juror list / identity attester | Trusted |

Say "the app cannot take your fare" and "other users decide disputes" only once each is true.

## 4. Partial outcomes

`rider_bps` 0-10,000. Rider gets `floor(vault * bps / 10000)`, driver gets the remainder. Friendly split comes first.

## 5. Jury interface

A separate `jury` program. It depends on `rides` to read `Ride`; `rides` hard-codes the jury program ID and accepts only its resolver PDA (as escrow:912).

- **Rides gives:** parties, contested amount, `disputed_at`, one verdict deadline, start/end facts, evidence commitments, completed-ride counts for eligibility.
- **Jury gives:** one `rider_bps` before the deadline. Suggested ballot 0/25/50/75/100%, **median wins**.
- **Jury owns:** pool, draw, voting, bonds, pay.
- **Jury failure** falls to `expire_dispute`.
- Bond must scale: at most 10% of fare.

This departs from jury-spec D1 (mediator first), D2 ($50 floor) and D8 (no splits), so it needs a DECISIONS entry.

## 6. Bugs in existing programs

1. **Late case cannot be ruled (reproduced).** `open_case` caps the evidence deadline at the ruling deadline (dispute:146-149); `rule` needs that deadline passed *or* both sides' evidence (dispute:257-262). Driver opens after day 12, customer stays silent: every ruling fails (6006), then the customer is refunded. Reproduced on the real `rule` entrypoint with a stub clock and a hand-built case account; a day-1 case passed the check. Fix: refuse late cases, or reserve ruling time.
2. **Free refund by disputing.** `dispute_delivery` costs nothing (escrow:320); with no case, `expire_dispute` refunds the customer (escrow:460-479). The worker must post $10 to defend $14. Documented, still exploitable.
3. **Free freeze by the worker.** Accept, then dispute immediately (escrow:331-337): customer money is stuck up to 14 days.
4. **A mediator who shops always wins.** `open_case` refuses when the mediator is a party (dispute:135-137), so no case can exist and bug 2's refund applies.

2-4 are from reading, not executed. Fix 1 and 4 now, 2 and 3 before reusing escrow.

## 7. Testing on this Windows machine

| Route | Result today |
|---|---|
| `cargo test`, default MSVC toolchain | Fails: no Visual Studio linker |
| `cargo test`, GNU toolchain + portable zig as C compiler | **Works**: all five programs compile, unit tests pass, a few minutes cold |
| Real entrypoint + stubbed syscalls | **Works** up to the first CPI (bug 1) |
| `solana-program-test` 1.18.26 | Builds with Rust 1.88; test binary crashes at startup. Not usable yet |
| `solana-bankrun` / `litesvm` npm | No Windows binaries published |
| Solana 1.18.26 CLI | No Windows release (2.1.0 has one) |
| GitHub Actions | Authoritative; recent runs 4-6.5 min |

Plan:
1. Put transitions, timeouts and split maths in a dependency-free `ride-core` crate; test exhaustively here.
2. Export its cases as JSON vectors that the app's TypeScript simulator must also pass.
3. Bankrun tests in CI for accounts, CPIs, time travel, compute and stack.

Constraints: stay on Anchor 0.30.1. The IDL is built in CI, so a new program takes two pushes. `Cargo.lock` must stay **version 3**; local cargo 1.99 wrote version 4 when I added a crate. Add `rides` to `Anchor.toml` and the CI and deploy lists.

## 8. Concessions

**First to go:** on-chain ratings and tips; `DriverStats`; the contestable no-show fee (drop the fee too); exact window lengths; 5-way ballot (keep 3).

**Last to go:** no location on-chain; split payouts; a timeout out of every state; rider-signed start; no admin or mediator power over a funded ride; separate `payer`.
