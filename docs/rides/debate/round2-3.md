# Round 2 - Governance

**C1. Product wins on one fixed price.** My votable list wrongly omitted the formula. Before real use its rates belong to a rider-and-driver double-majority vote. But drivers jointly setting prices may raise competition-law and worker-control questions: counsel first. v1 uses a published demo formula and no vote.

**C3. Product wins; I concede my $3.** A payment screen punishes the honest confused rider and barely slows a fraudster. Protocol's 10% bond ($1.40 on $14) has the same flaw. Use one open claim per person and the ID gate instead.

**C4. Protocol wins on-chain; I concede.** The chain knows who signed and when. It does not know distance, lateness or destination. My `recordDefault` would need someone to attest GPS facts: a hidden mediator. Keep trip facts as a refusable *suggestion* only.
But Protocol's default has a hole: a driver starts the trip, drops the rider early, and gains if reviewers don't turn up. Two fixes:
- one redraw before any default;
- if the driver signed a refund offer, that offer is the floor when the panel fails.

**C5. Smallest honest version: one panel of 5, quorum 3, median, one redraw, no appeal.** Clock: 24 h to agree + 12 h seating + 48 h voting = 84 h; a redraw adds 60 h, total 144 h. That fits Protocol's 7-day deadline; mine did not. Price of the cut: a 10% crew captures about 2-4% of panels (simulated, with assumed turnout) instead of under about 1%. Fine for test money only. Keep panel size a parameter, and the deadline fixed per ride at booking, so the appeal can return. Until then remove Product's "second look".

I hold **five choices** against Product's three. With three, a complaint worth a quarter gets nothing or half. Show dollars ("$4 back"), not percentages.

**C6. Both, in order.**
1. The pure engine and a labelled simulation.
2. The `rides` program, with split settlement and a jury-only resolver.
3. A minimal `jury` program, only after `rides` is green in CI. It is a stretch goal, not promised.

Risk is right that a simulation is fine for the demo, but wrong to treat the jury as tradeable without limit: until a verdict moves the money, the owner's core requirement is demonstrated, not delivered. Say exactly that.

**My largest concession: no mediator for rides at all.** Protocol is right. My four-stage retirement plan solved a problem we can avoid creating. With fewer than 30 eligible reviewers, cases end by agreement or by the default, and the app says so.

**C7. Drop the fee in v1.** "Arrived" is only a claim, and a contested $5 fee costs $5 in reviewer credits. The rider gets a full refund; the driver may leave after 5 minutes. Drivers bear wasted trips; count them and revisit.

**C8. 24 h is acceptable when the driver or rider ended the trip; 72 h when it ended by timeout.** The chain can tell these apart. Safety reports have no deadline, but the app must say a paid fare cannot be pulled back.
A gap no paper closes: a safety case gets no panel, so `expire_dispute` pays the accused driver. My "fare returned without blame" had no funding source. Demo text: "Your fare is on hold. A trained person must handle this. This demo has none." Solve it before any pilot.

**C11. Acceptable in v1 if stated.** Reviewer screen: "The rider, driver and other reviewers can't see your choice until voting ends. BlockAssist's computers can." Publish totals, never who chose what.

**Weakest claim: Delivery's "no contract change" adapter.** Existing escrow pays one side everything (`escrow/src/lib.rs:422`) and has 7- and 14-day clocks. A "half back" verdict cannot pass the shared conformance suite. Map adapter (b) to `rides`. The `Disputes` port also lacks `offerSplit`, `acceptSplit`, `recuse`, `cannotDecide` and `flagSafety`.

**C12. My three cuts**
1. Second panel, deposits and blind re-hearings (mine).
2. Voting on settings (mine). The Community page shows rules and outcomes, read-only.
3. Product's "Book for later" and "Family helper". No driver stands behind the first; the second breaks rider-signed start, because the relative's phone holds the ride.

**Still not negotiable:** users make the first contested decision; partial refunds; free reporting; safety never goes to a panel.
