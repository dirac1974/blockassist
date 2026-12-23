# Position 3 - Governance and disputes

**Position:** users decide the first contested ruling, not just the appeal. The mediator is a measured, temporary backstop. No token, slashing or quadratic voting.

Blockers today: $10 minimum bond (`dispute/src/lib.rs:59`); all-or-nothing rulings (`escrow/src/lib.rs:422`); expiry refunds the customer in full, rewarding stalling (`escrow-state-machine.md` §5). Rides need `resolve_split(customer_bps)` and an evidence-based expiry. Nothing is on mainnet: change it now.

## 1. Tiers (clocks from report; report within 24 h of ride end)

| Tier | Who decides | Clock | Cost to user |
|---|---|---|---|
| 0 Trip record | Fixed rules *suggest* a refund | instant | free |
| 1 Agree | Rider and driver: Agree / Suggest another amount, one counter each | 24 h | free |
| 2 Neighbor panel | 5 users | 12 h seating + 48 h vote | free |
| 3 Bigger panel, final | 9 different users | 24 h to ask + 12 h + 48 h | $5 deposit |

Worst case 7 days, 12 with one redraw per panel; inside the 14-day window.

- Tier 1 silence: respondent accepts the suggestion (none: goes to a panel); claimant accepts the last offer.
- Appeal needs at least $5 at stake for the appellant. Deposit returns if the result moves 25+ points their way.
- After 3 panel claims at 0% in 90 days, a claimant posts $3, returned if they win anything. Respondents never pay.
- Jurors get a flat $1 ride credit. At an assumed 1 panel per 400 rides that costs 1.25c a ride; at 1 in 50, 10c. Paid from the platform fee; simulated in the demo. Tax and worker status go to counsel.

**Tier 0 rules (first match):** no start code and no trip movement: 100%. Driver never arrived: 100%. Rider no-show after driver waited 5 min within 100 m: rider pays only the cancellation fee. Dropped >500 m short without a rider-approved change: missing distance share, rounded up to 25%. Pickup >15 min later than promised: 25%. Otherwise no suggestion. `recordDefault` = the suggestion if any; else 0% if start code and destination match; else 100%. GPS can be faked, so either side can refuse.

## 2. Selection and capture

**Eligible:** one ID-verified person, account 14+ days, 3+ completed rides with 3 different people, 2-minute practice case, not staff, not resting. Max 2 open seats, 4 per 30 days.
**Excluded per case:** the parties; anyone who rode with either in 180 days; shared device, payment method, address or referral; anyone already on the case.
**Seats:** 2 drivers, 2 riders, 1 either (9: 4/4/1). Seats go in draw order, never first-come.

Capture = a crew holds most votes. Ideal: hypergeometric. Realistic: my simulation (40,000 trials; crew always responds, honest jurors accept 60% and vote 90%, both assumed), mixed to all-driver crew.

| Pool | Crew | 5 ideal | 5 realistic | 9 realistic |
|---|---|---|---|---|
| 30 | 3 (10%) | 0.25% | 1.7-2.8% | 0.02-0.1% |
| 30 | 6 (20%) | 4.1% | 14-20% | 6-11% |
| 60 | 6 (10%) | 0.54% | 2.5-3.8% | 0.4-0.8% |
| 150 | 30 (20%) | 5.5% | 16-21% | 10-13% |

**No-shows raise capture 4-11x at a 10% crew**, and a bigger pool does not fix a 20% crew; turnout, ID checks, seat caps and appeal reduce it. A 10% crew expects under $1 per $20 case. Phone-only identity is not Sybil resistance; no real money on it.

## 3. Voting

- Question: "How much should the rider get back?" None / a quarter / half / three quarters / all / I can't tell.
- **Result = median.** A crew with a minority of votes cannot push it outside the honest range.
- Quorum: 3 of 5, 5 of 9, excluding "can't tell". Short: one redraw, then the section 6 backstop (tier 2) or the tier 2 result stands (tier 3).
- **Sealed, but no user-facing reveal.** One tap; the server publishes a salted hash at once and opens all votes at close. It can see votes early.
- No bonus for matching the majority. No-show: no credit; 2 in 90 days: 30-day rest.
- 5% of cases get a blind 9-person re-hearing, no money effect, to measure quality.

## 4. Never to a panel

Assault, sexual misconduct, threats, weapons, stalking, crashes, injury, emergencies, impaired driving, discrimination (including service animals), minors, wrong driver or car, account takeover.

Route: "Call 911" first; then a trained safety person; the reported account is paused as a precaution, not a finding; fare returned without blame; evidence preserved; referral to insurer, police or civil-rights agency. Parties, jurors and keyword checks can move a case **up**; only safety staff can move it back. Users see counts only. **No such team exists: the demo must say so, and real rides cannot start without one.** Non-safety driver removals go to a 9-person panel.

## 5. Privacy

Jurors see: "Rider" and "Driver", the reason, fare, planned vs actual time and distance, a street-name-free route sketch with both ends cut, "Tuesday evening", two 300-character statements (redacted), and photos only after blur and consent. Never names, faces, ratings, addresses, exact times or past disputes. Drop the public "Open Courtroom" (`docs/dispute-ui-spec.md`); publish monthly totals.

## 6. Community rules

**Votable, with bounds:** platform fee 0-15%; cancellation fee $0-$8; free waiting 2-10 min; juror credit $0-$3; appeal deposit $0-$10; report window 24-72 h.
**Not votable:** safety, identity, privacy, law, individuals, past cases, custody.

Process: max(10, 1% of active users) supporters; 7 days' discussion, 7 days' vote, one person one vote. Passes only with a majority of voting riders **and** of voting drivers, and turnout of max(20, 10%). One change moves at most a quarter of the range; 14-day delay; 90-day cooldown. Only veto: legal or safety, with a published reason.

**Retiring the mediator:**

| Stage | Enter when | Mediator |
|---|---|---|
| A | start | decides unresolved cases; app says "staff decides" |
| B | 30 eligible, 60% seat response | only after two failed panels; appeals open at 60 eligible |
| C | 100 eligible, 50 panel cases, 95% decided on time, re-hearings within 25 points in 85% | key removed; `recordDefault` is the backstop |
| D | 6 months in C | admin settings move only by user vote |

If pool or turnout stays under 80% of entry for 30 days the stage falls back, but after C the mediator returns only by user vote. Do not claim "user-governed" before B.

## 7. Example

Rose, 75, pays $16 to reach her pharmacy. Sam drops her half a mile away. She taps **Dropped at the wrong place**. The app says: "The trip ended early. We suggest $4 back." Rose asks for $8. Sam says no. Five neighbors who know neither of them choose a quarter, a quarter, half, three quarters, all. The middle answer is half. "Your neighbors decided: **$8 back to you, $8 to Sam.** Disagree? Ask a bigger group by Friday."

## 8. Engine (pure; integer cents, bps, epoch ms; no clock, no I/O)

```
rank(seed,case,level,j) = sha256(seed|case|level|j)          // ascending
invite: eligible minus excluded, per role, lowest rank; 5+5 (tier 2), 9+9 (tier 3)
        refuse if eligible after exclusions < 3*seats
seat at close: accepted in rank order; fill 2D,2R (4D,4R); remaining seats by rank
tally: v = sort(votes minus UNSURE); if len<quorum -> REDRAW | FALLBACK
       odd: v[mid]; even: (v[mid-1]+v[mid])/2
refund = ceil(fare*bps/10000); driver = fare - refund        // platform fee only on driver part
depositBack = (newBps-oldBps)*dir >= 2500                    // dir +1 rider, -1 driver
step(state,event,now) -> {state, effects[]}; deadline: now >= t closes
```
Seed: a public randomness-beacon round fixed **after** the pool snapshot hash is published.

**Property tests:** refund + driver = fare; 0 <= refund <= fare; tally ignores vote order; raising one vote never lowers the result; a minority cannot leave the honest range; same seed gives same panel; no party, excluded or repeated juror ever seated; every event sequence terminates by day 14; late events rejected; safety flag from any open state blocks panels.

## Under cross-examination

**Give up first:** the 5% re-hearings, role quotas (they slightly help an all-driver crew), beacon randomness in the demo, counter-offers, then votable settings beyond fee and cancellation.
**Give up last:** users decide the first contested case; partial refunds; no cost to report; safety never goes to a panel; juror privacy; a published mediator exit.
**Weakest points:** the server sees votes early; we have no ID vendor; stage B may take months.
