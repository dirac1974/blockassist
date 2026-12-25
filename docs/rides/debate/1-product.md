# Product & UX position

**The product: a ride at one fixed price, where neighbours settle the arguments.** Rides only. Dollars only. The blockchain is plumbing.

## 1. Teardown

Replace all 14 screens; reuse the services.

- **Wrong job.** Home opens with "USDC-escrow gig platform on Solana" (`app/(tabs)/index.tsx:38`). Nothing asks "Where to?"
- **People are hex.** Orders are titled by ID (`orders.tsx:47`); the other party is a clipped wallet address (`order/[id].tsx:115`).
- **Reporting costs $10** (`order/[id].tsx:27`). A $14 rider won't post it.
- **It says untrue things.** Everyone is "Bronze" (`profile.tsx:46`). Tourist Mode promises checkout tips that don't exist (`tourist-onboarding.tsx:115`). Without location it substitutes a demo position (`useUserLocation.ts:127`), which is dangerous for a pickup.
- **Languages barely exist.** Eight strings are translated (`tourist-mode.ts:255`), used on one screen.
- **Hard to read.** 39 text styles are 9–13pt; "In progress" amber measures 2.5:1.
- **Payment trap.** Automatic release refuses orders of $50+ (`escrow/src/lib.rs:294`), so one forgotten tap leaves an airport driver unpaid.

## 2. Screens and flows (24)

Rider tabs: **Ride · My rides · Me**. **Help** sits on every ride screen. One main action per screen.

**Start:** S1 Language and role. S2 Phone and code.
**Rider:** R1 Where to? R2 Pickup. R3 Price. R4 Your driver. R5 On the way. R6 Arrived. R7 My rides. R8 My places.
**Help:** H1 Help. P1 What went wrong? P2 What would be fair? P3 Where it stands.
**Reviewer:** J1 Your turn. J2 Both sides. J3 Your decision.
**Driver:** D1 Go online. D2 Ride offer. D3 Drive. D4 Earnings. D5 Setup.
**Shared:** M1 Me. M2 Our community.

**Rider: three taps to book a saved place, one to finish**
1. R1: tap **Home** (or type or dictate a place).
2. R2: "Pick you up at 418 Maple Street?" → **Yes, pick me up here**. If location is unknown, ask; never guess.
3. R3: "$14.20 to Home. This price will not change." → **Book this ride**. Optional: later, help to the door, wheelchair or walker.
4. R4, no taps: searching → name, photo, car, plate, minutes → "Marisol is here".
5. **Match the sign:** both phones show, say, **HERON 4**. The rider reads it out; the driver enters the number to start.
6. R6: **All good** or **Something went wrong**. With no tap, the driver is paid after 24 hours, at any fare.

**Driver:** Go online → offer shows what you earn, pickup distance, destination, help needed → Accept or No thanks (no penalty) → navigate → "I'm here" → enter sign → "We've arrived". D4 separates **Yours now** from **Arriving tomorrow**.

**A problem with my ride**
1. P1 tiles: wrong charge / wrong route / driver didn't come / car or behaviour / left something / **I was hurt or felt unsafe**.
2. P2: what happened, optional photo, then full refund, half refund, or "just want it known". **Free to report.**
3. The driver has 24 hours to agree.
4. Otherwise five neighbours decide within three days. P3 shows a dated timeline.
5. Either side may ask once for a second look by a larger group.

"Hurt or unsafe" **never** goes to neighbours: it shows 911 first and needs a named human responder. None exists, which blocks real use. Lost items go to the driver.

**Reviewer:** "Two neighbours need a fair decision. About 4 minutes." → facts, then both sides in equal space, with names, faces and exact addresses hidden → full refund / half / driver keeps the fare → one-line reason → result once all have decided. "I know these people" and "Not today" carry no penalty.

**Needed from protocol and governance:** neighbours decide first, not on appeal; half refunds (`resolve_dispute` is all-or-nothing, `lib.rs:422`); no reporter bond; 24-hour release.

## 3. Words

| Never shown | Shown |
|---|---|
| USDC, token | $ |
| Wallet | Your money |
| Escrow | Set aside until you arrive |
| Release | Pay the driver |
| Transaction | "Booked", "Paid" |
| Gas, signature, hash | nothing |
| Dispute, evidence | A problem with your ride, what happened |
| Juror, mediator | Neighbour reviewer |
| Bond, collateral | Driver deposit (drivers only) |
| Governance | Community vote |
| Reputation tier | "212 rides, 98% all good" |
| Devnet | **Practice mode: no real money** |

**Crypto is disclosed twice.** Before the first payment: "Your fare is held as digital dollars by a shared computer program, not by a company. *How this works*." Permanently: Me → **How your money is held**.

## 4. Accessibility targets

- Body 20pt, minimum 18, buttons 22, headings 32, place names 28.
- Main buttons 64pt high, full width; every target at least 56×56, 12pt apart.
- Text contrast 7:1; icons and borders 3:1. Colour never carries meaning alone.
- No truncation at 200% system text on a 360pt width.
- Booking and problem flows fully usable with VoiceOver and TalkBack; status changes announced.
- Every icon has a word. No gesture-only actions. No rider countdowns.
- Sixth-grade reading level. Complete English and Spanish at launch; Chinese after native review.
- **Gate:** five people aged 70+ each book unaided in under two minutes. Until people do, we say "designed for", not "proven".

## 5. Keep / add / remove

| Item | Call | Logic |
|---|---|---|
| Home | REPLACE | Becomes "Where to?" |
| Marketplace, delivery listings, create-listing | REMOVE | A second business; riders shouldn't shop |
| Orders, order detail | REPLACE | My rides, live ride, plain receipt |
| Profile | REPLACE | Me; deposit moves to driver setup |
| Sign-in | KEEP | One code; drop passkey stubs |
| Events, event boost | REMOVE | Mock data |
| Hot zones | REMOVE | Placeholder numbers; driver map later, from real demand |
| Surge, matching multiplier | REMOVE | Breaks "price will not change" |
| Tourist mode, Tonight card | REMOVE | Not transport; language choice goes app-wide |
| Tipping calculator | REMOVE | One optional tip row on R6 |
| Night theme | KEEP | Follow the phone's setting, not the clock |
| SOS | REPLACE | It messages nobody (`safety-background.ts:18`); open the 911 dialler |
| Safety buddy | REPLACE | Background checks can lag hours; "Text my family" opens a prefilled message |
| Emergency contacts | KEEP | Becomes "My people" |
| Tier badge | REMOVE | Fabricated |
| Status, photo upload, live updates | KEEP | Sound |
| Match the sign | ADD | Prevents wrong-car rides; proves pickup |
| Family helper | ADD | A relative books; the rider gets in |
| Book for later | ADD | Medical appointments |
| Help to the door | ADD | Often the real barrier at 75 |
| Community page | ADD | Published outcomes; votes on fares and rules |

## 6. Visual direction: "Street signs"

Road signs: few words, huge type, one meaning per colour.

- **Colour:** sign green `#0B5943` (white text 8.3:1) means *go*. Marigold `#FFC21A` with ink text (10.3:1) means *you*. Red `#A3201A`, on white, means *Help*. Ink `#12211D`, cool mist `#EAF1EE`, white panels.
- **Type:** Overpass ExtraBold, from highway lettering, for places and prices. Atkinson Hyperlegible, made for low vision, for the rest.
- **Signature:** the match sign, a full-width plate with a bold word and number, repeated on the receipt.
- **Map:** mist land, white roads, main street names, one thick green route, sign-shaped markers.
- **Motion:** the sign flips once when a driver is found; the car glides. Nothing else moves. Reduced motion makes both instant.

## 7. What I would trade

**First:** tip row, dark theme, scheduling, second look.
**Then:** 24-hour release (up to 72), five reviewers (three on small fares), family helper.
**Last:** half refunds.
**Never:** fixed price; three-tap booking; free reporting; neighbours deciding first; safety cases kept from neighbours; no crypto words in the ride flow; type and target sizes; honest practice-mode labels.
