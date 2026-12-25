# Round 2, member 5 (Delivery and QA)

**C1 Fare: Product wins. I concede.** My `watchOffers` and `chooseOffer` ports go; replace them with `quote()` and `book(quoteId)`. Protocol's `book_ride` then `accept_ride` works with a fixed fare.
- *Who sets the formula:* today, the project does; the app must say so. The formula is a versioned function in `core/`; its version goes into the ride's terms hash.
- *Gap:* Product promises votes on fares, but Governance's votable list has none.
- *Control risk:* real. Drivers see full terms, set a private minimum fare, and decline without penalty. Counsel decides if that suffices.

**C2 Start: combine all three.** Product's HERON 4 has one digit, so a guess works one time in ten. Use a word for the eye plus four digits.
1. Driver taps **I'm here**. Both phones show **HERON**; only the rider's shows **4827**.
2. Rider reads out 4827. Driver types it and taps **Start**.
3. The rider's phone checks it and signs `start_trip` without a tap. Five wrong tries lock it.

If the rider's phone is offline, the trip does not start.

**C5 Panels: one panel of five now.** Protocol's verdict deadline is 7 days. One panel with a redraw takes 24 + 60 + 60 h, which is 6 days. Adding Governance's second panel takes 9.5 to 12 days, so the case expires mid-appeal. Keep `level` in the engine, build no appeal screen, and say: "This decision is final in this version." Governance's own table puts capture at 14-21% with a 20% crew, so real money needs an appeal and a longer deadline first.

**C6 On-chain jury: simulate it, but build it fully.** I agree with Risk on the chain, not if "trade away" means thinning the feature. Reporting, seating, voting and verdict must work end to end in the app: it is the owner's core requirement.
- **Write now:** `ride-core`, then the `rides` program.
- **Do not write now:** the `jury` program. Two new CI-only programs is too much unproven money code.
- **Consequence to state:** without a jury program, every on-chain dispute without a friendly split ends in `expire_dispute`. We cannot say "users decide disputes" about the chain, only about the demo.

**C10 Fresh `app/`: no one objected, but my port list was wrong.**
- **Drop** `safety-background` (Risk is right), `order-actions` and `escrow-status`: they serve the old escrow.
- **Port** `money`, `hash`, `base58`, `secure-store`, `auth-session`, `wallet-signer`, `evidence`, and contacts with S11 fixed.
- **Never port** the fake location fallback (S10).
- `mobile/` stays until driver mode ships, then goes in its own PR.

**C11 Votes visible to the server: acceptable in v1 if disclosed.** Governance's published hash shows votes were not changed; it does not hide them from the server holding the salts. Defer it to the live adapter.
- *Demo:* "Practice panel: the other neighbours are simulated."
- *Live:* "Votes are hidden from the rider, driver and other reviewers until voting closes. The service operator could see them earlier."

**C12 Cut:** (1) the second panel; (2) live rule voting, leaving a read-only rules page; (3) scheduled rides and family helper.

## Build order

Protocol's `ride-core` with shared vectors has one flaw: vectors exported from Rust prove only that TypeScript copies Rust, mistakes included. **The reviewed table must come first, and both must pass it.**

Already needed: Protocol rounds the rider's share down, Governance rounds it up. My ruling: round up to the whole cent for the rider; the driver gets the rest.

1. **Finish M0.** The fixes for my two defects are committed on `fix/RIDE-000-integration-green`; I have not tested them. The merged branch must pass full CI, contracts included.
2. **Freeze one JSON file:** states, clocks, rounding, tally. Protocol and Governance sign it. Freeze ports.
3. **Parallel:** Rust `ride-core`, TypeScript `core`, design system, map.
4. **Rider flow, simulated.** First screenshots.
5. **Driver, reporting, jury, simulated.** In parallel, the `rides` program with Bankrun in CI (two pushes for its IDL; check `Cargo.lock` stays version 3).
6. **Live adapter conformance**, then retire `mobile/`.

The contract track never blocks the app. `rides` merges only when CI is green.

## Other concessions

- "Appears to need no contract change" was **wrong**. Protocol's table refutes it: no cancel, no split, clocks in days, no auto-release at $50+.
- Product's five-person test beats my single tester. Only the owner can run it.
