# BlockAssist ride app

One app for riders, drivers and neighbor reviewers, for web, Android and iOS (Expo, React Native). It runs in **practice mode**: no real cars, people or money.

## Open it

```
cd core && npm ci
cd ../app && npm ci
npm run build:web
npm run serve
```

Then open the address it prints. The app answers only on this computer; to try it from a phone on the same network, set `HOST=0.0.0.0`.

The map, search and routes use public OpenStreetMap-based services. To use the built-in offline town instead, set `EXPO_PUBLIC_GEO=bundled` before building.

"Invite a friend" hands out the address in `EXPO_PUBLIC_APP_LINK`. It is read when the app is built, and it has to start with `https://`, be a name that others can reach, and have no user, `?` or `#`. With a wrong or missing address, or on a computer of your own (`localhost`, an address made of numbers), the page says that there is no link yet..

## Check it

```
npm run typecheck
npm test
npm run e2e      # needs Google Chrome and a build made with EXPO_PUBLIC_GEO=bundled and EXPO_PUBLIC_APP_LINK=https://blockassist.example
```

## Where things are

| Path | What |
|---|---|
| `src/app/` | Routes. One line each, pointing to a screen. |
| `src/features/` | Screens: rider, driver, problem, reviewer, account |
| `src/ui/` | Design system |
| `src/i18n/` | All words, English and Spanish |
| `src/ports/` | What the screens may ask for (rides, places, people) |
| `src/adapters/` | Who answers: today a simulator, plus map and search services |
| `src/state/` | Connects the two. `services.ts` is the only file that picks adapters for the screens. The map in `src/map/` also reads the town's geometry from `adapters/geo`. |
| `../core/` | The ride rules, with no screen or network code |

What it does and why: `docs/rides/SPEC.md` and `docs/rides/FEATURES.md`.
