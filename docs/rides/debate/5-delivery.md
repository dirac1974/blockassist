# 5. Architecture, delivery and QA position

**Position.** Fix the integration branch, then build a fresh `app/` on Expo SDK 58, web first, over a pure `core/` package. Ship the simulated network first and label it as a demo. Keep the SDK, backend and contracts. Retire `mobile/` after porting its good modules.

## 1. Health of the integration branch: red

I ran a copy on Windows with Node 24. All eight PRs are green on GitHub alone. Merged, they are not.

| Package | Typecheck | Lint | Tests | `npm audit`, production deps |
|---|---|---|---|---|
| sdk | pass (build passes) | none | 81 pass, 8 skipped (need a validator) | 5 high, 7 moderate |
| backend | pass | none | 50 pass | 0 |
| console | pass (build passes) | pass | 40 pass | 10 moderate |
| mobile | **fails, 1 error** | pass | 274 pass | 1 critical, 27 high, 25 moderate, 20 low |

Total: 445 pass, 0 fail, 8 skipped. Contract tests, Deno checks and pgTAP did not run: this machine lacks the tools.

Two merge defects:

1. **Typecheck.** `mobile/services/__tests__/marketplace-data.test.ts:218` uses `frozen`, which CONTRACT-005 removed. One-line fix.
2. **The indexer sees no events, and its tests stay green.** The contracts now use `emit_cpi!` (`contracts/programs/escrow/src/lib.rs:34`). The backend reads only `Program data:` log lines (`backend/supabase/functions/_shared/events.ts:138`), and `EscrowEvent` gained a leading `escrow` field (`lib.rs:1085`) its decoder lacks. In my probe, `emit_cpi!`-style logs gave 0 events, and the new layout threw `enum index 171 out of range`. Orders would never update. `sdk/src/events.ts:74` already handles the new format; the backend should reuse that logic.

Lesson: package tests with hand-made fixtures miss cross-package breaks. We need shared fixtures generated from the IDL.

## 2. Expo: move to SDK 58

- npm today: `expo` 58.1.5 is `latest`; 59 is still `next`. SDK 58 uses React Native 0.88 and React 19.3.
- A new SDK 58 app plus MapLibre has **3 moderate, 0 high, 0 critical** production advisories. The current app allowlists 45 IDs.
- MapLibre's native package needs Expo 54+ and React Native 0.80+, so SDK 51 blocks the keyless map.
- Start fresh; do not upgrade in place through seven majors.

## 3. Web rendering: proven

- **Old app:** its first web export failed. After adding three web packages, a resolver patch and a maps stub it rendered, with 1 critical and 6 serious axe findings. Screenshot: `scratch/arch-probe/shots/old-home.png`. It is a crypto developer menu; no screen is worth keeping.
- **New SDK 58 shell:** live map, route, fare, "Request ride", then simulated "Maria is on the way". Headless Chrome passed the flow with 0 axe violations on the first screen, and again with tiles blocked. Screenshot: `scratch/arch-probe/shots/new-home.png`.
- **Trap found:** MapLibre 6's worker fails under Metro. Copy `maplibre-gl-worker.mjs` to `public/` and call `setWorkerUrl`.
- `@blockassist/sdk` typechecks and bundles in the new shell. I did not execute it there.

**Keep and port:** `lib/money`, `hash`, `base58`, `secure-store`; `services/order-actions`, `escrow-status`, `evidence`, `auth-session`, `wallet-signer`, `safety-background`; their tests.
**Drop:** all screens, hot zones, surge, events, tourist mode, tipping calculator, `react-native-maps`.

**Not proven:** any iOS or Android build. MapLibre native needs a development build, not Expo Go.

## 4. Maps, search and routing without keys

| Need | Choice | Policy and limits | Fallback |
|---|---|---|---|
| Tiles | OpenFreeMap + MapLibre (web `maplibre-gl`; native `@maplibre/maplibre-react-native`) | No key or request limit; commercial use allowed; attribution required; no SLA | Bundled simple Las Vegas map; the ride flow never depends on tiles |
| Search | Bundled list of familiar places first, then Photon | "Extensive usage will be throttled"; no availability guarantee; autocomplete neither granted nor banned in its terms | Bundled list, or drop a pin |
| Routing | OSRM demo server | Best effort; access can be withdrawn; no paywall; attribution | Bundled routes, then distance × 1.3 marked "estimate" |

Rejected: **Nominatim** (its policy forbids autocomplete, 1 request/second maximum) and **tile.openstreetmap.org** (no offline use, access can be withdrawn).

Rules: debounce 400 ms, three-character minimum, cache, remote off switch. These hosts see searched places and routes, so the privacy text must say so. All three suit a demo, not a launch; production means self-hosting behind the same ports.

## 5. Ports and adapters

`core/` is pure TypeScript: no React, Expo, network, clock or randomness. It holds trip and dispute state machines, integer fare and split math, jury selection given a seed, vote tally, and reputation rules. Money is `bigint` base units.

```ts
interface Identity   { current(): User|null; signIn(): Promise<User>; signOut(): Promise<void> }
interface RideNetwork {
  requestRide(r: RideRequest): Promise<Trip>
  watchOffers(id: TripId, cb: (o: Offer[]) => void): Unsubscribe
  chooseOffer(id: TripId, offer: OfferId): Promise<Trip>
  act(id: TripId, a: TripAction): Promise<Trip>
  watchTrip(id: TripId, cb: (t: Trip) => void): Unsubscribe
}
interface Payments   { hold(q: FareQuote): Promise<HoldRef>; status(h: HoldRef): Promise<HoldState> }
interface Disputes   { open(id: TripId, c: Claim): Promise<Case>; addEvidence(id: CaseId, e: Evidence): Promise<void>
                       juryDuty(): Promise<Case[]>; vote(id: CaseId, v: Vote): Promise<void>
                       watch(id: CaseId, cb: (c: Case) => void): Unsubscribe }
interface Places     { search(q: string, near: LngLat): Promise<Place[]> }
interface Router     { route(a: LngLat, b: LngLat): Promise<Route & { source: 'live'|'bundled'|'estimate' }> }
interface Clock      { now(): number }
interface Rng        { next(): number }
```

- Screens import `core` and `ports` only; a lint rule enforces it. One composition file picks the adapters.
- **(a) Simulated:** in-memory and persisted, seeded, with fast-forward. The owner can play rider, driver and juror.
- **(b) Supabase + Solana devnet:** a driver's offer maps to a `Listing`; choosing it to `init_escrow` + `fund_escrow`; driver confirmation to `accept_listing`; arrival to `mark_delivered`; rider confirmation to `accept_delivery`. This appears to need no contract change; the protocol member should attack it.
- **One conformance suite runs against both adapters.** `capabilities()` drives the visible "Demo" label.
- Privy's Expo package is native; web sign-in needs its React package. A live (b) needs the owner's accounts and keys, so here it is tested against fakes, PGlite and CI's local validator, and reported as such.

## 6. Tests and gates

| Layer | Tool | Gate |
|---|---|---|
| Core | Vitest, property tests | Every state/event pair covered; money conserved; 95% branch coverage |
| Adapters | Conformance suite, PGlite, IDL-made fixtures | Same results from both adapters |
| Components | React Native Testing Library | Loading, empty, error and offline states |
| Browser flows | Playwright | Rider, driver, dispute and juror journeys, with map hosts blocked too |
| Accessibility | axe on every screen and state | 0 violations; 48 px targets; 200% text; keyboard only |
| Visual | Screenshots at 390, 768 and 1280 px, light and dark | Reviewer who did not build it signs off |
| Language | Banned-word test | No "wallet", "USDC", "escrow" or "gas" in primary flows |
| Contracts | Anchor in GitHub Actions | Green on the integrated branch |

axe does not prove a grandmother can use it. Someone unfamiliar with the app should book a ride unaided before we claim that.

**Milestones**
- **M0:** integration branch green, both defects fixed.
- **M1:** core and design system.
- **M2:** rider books a simulated ride. First owner screenshots.
- **M3:** driver mode, receipts, safety.
- **M4:** report a problem, evidence, jury, verdict.
- **M5:** adapter (b) conformance; native build attempt.

Each milestone ends with an independent review, screenshots and an honest feature list.

## 7. Work breakdown

**Step 0, one agent, serial:** fix M0; scaffold `core/`, `app/`, port types, route stubs, tokens, CI. Then freeze ports; changes go through the lead.

**Step 1, parallel, one owner per folder:**

| Agent | Owns |
|---|---|
| A Core | `core/` |
| B Design system | `app/src/ui/` |
| C Map and places | `app/src/map/`, `app/src/adapters/geo/` |
| D Simulator | `app/src/adapters/sim/` |
| E Backend | `backend/`, `app/src/adapters/live/` |
| F Contracts | `contracts/`, `sdk/` |

**Step 2, parallel:** G rider, H driver, I disputes and jury, J account and safety, each in `app/src/features/<name>/`. K owns `app/e2e/`.

**Step 3, serial:** integrate, visual pass, retire `mobile/`.

Only the lead edits `package.json`, lockfiles, the composition file and route files. Each agent uses its own git worktree.

## What I would give up

1. **First:** native builds in this effort, then dark mode and live routing.
2. **Next:** live devnet writes; keep adapter (b) tested in CI only.
3. **Last:** the pure core with one conformance suite, the demo label, and the rule that a red integrated branch stops feature work.
