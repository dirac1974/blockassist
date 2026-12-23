# BlockAssist

A ride app where the price is fixed before you book, and where users settle fare disputes themselves: if a rider and a driver cannot agree, five neighbors who use the app decide what is fair.

**Status: practice mode.** Drivers, riders, neighbors and money are simulated. Nothing is deployed, no real money is held, and no outside audit has been done. See `docs/status/PROJECT_STATUS.md`.

## Try it

You need Node 24.

```
cd core && npm ci
cd ../app && npm ci
npm run build:web
npm run serve
```

## What is here

| Path | What | State |
|---|---|---|
| `app/` | Ride app for web, Android and iOS, English and Spanish | Works in practice mode |
| `core/` | The ride rules as plain TypeScript | Used by the app |
| `contracts/` | Solana programs (Anchor) | Tested on a local validator only |
| `sdk/` | TypeScript client for the programs | Not connected to `app/` |
| `backend/` | Supabase schema, indexer, notifications | Not connected to `app/` |
| `console/` | Mediator console for the older delivery escrow | Not used for rides |
| `mobile/` | The earlier delivery app | To be retired |

## Read next

- `docs/rides/FEATURES.md`: what was added, removed and left out, and why
- `docs/rides/SPEC.md`: how the app behaves
- `docs/ROADMAP.md`: what has to happen before real rides
- `docs/claude.md`: rules for contributors and agents
