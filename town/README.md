# The town

The town runs BlockAssist's real `rides` and `jury` programs on your own computer, so that the app can be tried on them.

**It is** a test chain on this computer, with test keys and test dollars, and a town of played people around you: drivers, riders, and whoever else a ride needs.

**It is not** a public network. No real money, no real cars, nobody is checked, and nobody else can reach it. It holds every key but yours, so it shows how the programs work, not that a town could be trusted.

What it does and why: `docs/rides/TOWN.md`.

## Before the first start

You need:

- **Node 24** or newer, and **git**
- **Rust**, from https://rustup.rs
- **GitHub's tool `gh`**, from https://cli.github.com. Run `gh auth login` once.
- **A C compiler**, see below

Then, in the main folder of the project:

```
npm ci --ignore-scripts --prefix core
npm ci --ignore-scripts --prefix sdk
npm ci --ignore-scripts --prefix app
npm ci --ignore-scripts --prefix town
npm run programs --prefix town
npm run build:web --prefix app
```

`programs` fetches the two programs from the test run named in `programs/programs.json` and keeps them only if they are exactly the files written there.

The map and the address search ask public map services. To do without them, set `EXPO_PUBLIC_GEO=bundled` before `build:web` (PowerShell: `$env:EXPO_PUBLIC_GEO = 'bundled'`).

### The C compiler on Linux

Install your system's usual one. On Debian and Ubuntu: `sudo apt install build-essential`.

### The C compiler on Windows

One of these is enough.

**A. Visual Studio Build Tools** with "Desktop development with C++". This is an installation. The town finds it by itself.

**B. llvm-mingw**, a folder you unpack; nothing is installed. This is the one that was tried:

| | |
|---|---|
| File | `llvm-mingw-20261215-msvcrt-x86_64.zip` (173 MB) |
| From | https://github.com/mstorsjo/llvm-mingw/releases/tag/20261215 |
| SHA-256 | `e390be04258b2d8b18d9c62b4cbdca0e91cc590201f4a3ecf0572a14d5c14278` |

1. Check the file in PowerShell: `Get-FileHash llvm-mingw-20261215-msvcrt-x86_64.zip`. If the number differs, delete it.
2. Unpack it to a folder that stays, and name that folder: `$env:TOWN_LLVM_MINGW = 'D:\tools\llvm-mingw'`. That holds for this window only. Or unpack it into `town/tools/llvm-mingw`, which needs no setting and is not part of the repository.
3. Run `rustup toolchain install stable-x86_64-pc-windows-gnu --profile minimal`.

## Start

```
npm run town --prefix town
```

The first start builds the small chain program, which takes a few minutes. Later starts take seconds. Then:

1. Open http://localhost:8230 on the same computer.
2. Sign in as in practice mode. The code is shown on the page.
3. On the page with your name, among the practice controls, press **Use the test program on this computer**. You sign in once more, because rides and test dollars there are separate. Practice without the town stays as it was.

Up to 12 people can have a town at the same time, for example in different browser profiles. When a 13th comes, the town that nobody has used for the longest time ends, but never one with an open ride, a promised vote or an open app. If all 12 have one, the 13th is told that the town is full. The environment variable `TOWN_MOST` sets another number, 100 at most, because every town runs a chain program of its own. The tests of the app need more than 12, and give their towns back when the town was started with `TOWN_FOR_TESTS=1`; otherwise nobody can end a town from outside.

If port 8230 is taken: `npm run town --prefix town -- 8231`. If something is missing, the town says what, and how to get it.

## Neighbors

When you and the driver do not agree, ten neighbors are drawn, up to five get a seat, and the middle one of their answers divides the fare. You can also be one of the ten for a ride of others.

- **The draw is real.** The jury program draws from its lists with a public random number of [drand](https://drand.love), and checks that number itself. The number is fixed by the time of the report. The town cannot choose it.
- **The town's clock runs 180 days in the past**, so that those numbers exist already. That also means that this draw's result could be looked up in advance. With a real clock it could not.
- **The other neighbors are played.** They do not always come, vote or agree. The problems of others are invented, but they are real rides on this chain.
- **To be a neighbor you have to be drawn.** The town keeps 12 problems ready and submits their draws one after another until you are among the ten, about one draw in five. The app says how many it took.
- **What you read about a ride comes from the town**, not from the chain: the words, the drawing, the times.
- **Your vote stays on your phone** until the town says that the time for sealing is over. Until then the town has only the sealed one. A town that lies about the clock or the account could get it earlier; `docs/rides/TOWN.md`, section 4, says what has to be added before real people take part.
- **Internet:** the town asks `api.drand.sh` or `api2.drand.sh` for a number and sends nothing else. If it gets none, it says so, and the 7-day rule decides. To see that, start the town with `TOWN_OFFLINE=1` (PowerShell: `$env:TOWN_OFFLINE = '1'`).
- **After 180 days of town time** there are no numbers any more, and the 7-day rule decides. A skip to the payment uses 3 days, a ride with neighbors up to 10. Then stop the town and start it again.

## Stop

Press Ctrl+C in its window.

## What is thrown away

- **When the town stops:** the whole chain, with every ride, every test dollar and every key of the played people. Nothing is written to disk. The next start is a new town, and the app says that the old one is gone.
- **What stays:** your test key and the app's own list of your rides, in your browser. "Start over" in the app clears them.
- **To remove everything:** delete `town/townchain/target`, `town/programs/*.so` and the `node_modules` folders.

## When GitHub no longer has the programs

GitHub keeps the files of a test run for about 90 days; those of the run named now until 24 March 2027. Files you already have go on working. On a new computer, `npm run programs` will then say that the run could not be fetched, and a newer run has to be named:

1. Find a run of "CI - Smart Contracts" that passed **from start to end**: `gh run list --workflow ci-contracts.yml --status success`
2. Fetch it into an empty folder: `gh run download <run> --name programs --dir <folder>`
3. Take the SHA-256 of `rides.so` and `jury.so` (Linux `sha256sum`, PowerShell `Get-FileHash`), and write run, commit and both numbers into `programs/programs.json`.
4. Run `npm run programs --prefix town` and `npm test --prefix town`. Commit only if all tests pass. If the programs have changed, the tests may show that the town has to change too.

## Check it

```
npm run typecheck --prefix town
npm test --prefix town
npm run e2e --prefix app -- --town     # needs Google Chrome and a build with EXPO_PUBLIC_GEO=bundled
```

The tests never ask the internet. The drand numbers they need are in `town/test/beacons.json`; the program checks them like any others. A test that needs new ones: run the tests once with `TOWN_RECORD=1`.
