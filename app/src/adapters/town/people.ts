import { clockMs, isCents, type Ride, type RideState } from '@blockassist/core';
import type { Lang } from '../../i18n/dictionary';
import { RideError, SignInError, type Account, type Money, type PracticeControls, type PracticeTrip, type ReviewDesk, type SignIn } from '../../ports';
import { myPracticeCar } from '../sim/cast';
import { againAt, askForCode, checkCode, endWait, openCode } from '../sim/codes';
import { communityTotals } from '../sim/community';
import { fingerprint, plainContact, shorten } from '../sim/contacts';
import { heldCents } from '../sim/ledger';
import { SavedDataUnreadable } from '../sim/storage';
import { freshProfile } from '../sim/world';
import type { WalletService } from '../wallet/types';
import type { TownEngine } from './engine';
import { linesOf } from './lines';
import { TownError, type Link } from './link';
import { meAsPerson } from './network';
import { bringBack, putAway, type Entry } from './world';

const MOST_AT_ONCE = 1000_00;

/** The balance is what the chain says. The lines are this app's own record of how it came about. */
export function createMoney(engine: TownEngine, link: Link): Money {
  const { world } = engine;
  const mine = () => world().accounts.find((a) => a.id === world().signedIn);
  return {
    free: () => world().freeCents,
    held: () => heldCents(linesOf(world()).lines),
    lines: () => linesOf(world()).lines.reverse(),
    async add(cents) {
      if (!isCents(cents, MOST_AT_ONCE) || cents === 0) throw new RideError('invalid_amount');
      const { number } = engine.townOf();
      await engine.before(async () => {
        const before = world().freeCents;
        const silent = await link.ask('addDollars', { town: number, cents }).then(() => null, (error: unknown) => error);
        await engine.refresh();
        if (silent && world().freeCents < before + cents) throw silent;
      });
    },
    accountNumber: () => mine()?.address ?? null,
    newKey: () => mine()?.newKey ?? false,
    async newKeyRead() {
      engine.change(() => { delete mine()?.newKey; });
    },
    subscribe: engine.subscribe,
  };
}

export function createAccount(engine: TownEngine, language: () => Lang, eraseAll: (accounts: readonly string[]) => Promise<void>): Account {
  const { world } = engine;
  return {
    me() {
      const { me } = world();
      if (!me) return null;
      const car = myPracticeCar(language());
      return { ...meAsPerson(engine), ...me, car: { summary: `${car.make} ${car.model}, ${car.plate}` } };
    },
    async update(patch) {
      if (!world().signedIn) throw new RideError('signed_out');
      engine.change(() => {
        const given = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
        world().me = { ...(world().me ?? freshProfile(`person-${engine.chance.code()}`)), ...given };
      });
    },
    reset: () => engine.reset(eraseAll),
    notSaved: engine.notSaved,
    subscribe: engine.subscribe,
  };
}

/** The same stand-in for a service that sends codes as in practice mode. The accounts here are other ones, with keys of their own. */
export function createSignIn(engine: TownEngine, wallets: WalletService, realNow: () => number, randomBytes: (length: number) => Uint8Array, reachable: () => Promise<void>, expected: (me: string) => Promise<void>): SignIn {
  const { world } = engine;
  const pending = () => openCode(world(), realNow());
  let confirming: { typed: string; result: Promise<{ isNew: boolean }> } | null = null;

  async function confirm(typed: string): Promise<{ isNew: boolean }> {
    const { contact, sentAt } = engine.change(() => checkCode(world(), typed, realNow()));
    await reachable().catch(() => { throw new SignInError('no_connection'); });
    const plain = plainContact(contact)!;
    const known = fingerprint(plain);
    const id = world().accounts.find((a) => a.known === known)?.id ?? `account-${engine.chance.code()}`;
    const wallet = await wallets.open(id).catch((error: unknown) => {
      throw error instanceof SavedDataUnreadable ? new SignInError('phone_trouble') : error;
    });
    await expected(wallet.address()).catch((error: unknown) => {
      if (!(error instanceof TownError && error.code === 'full')) throw new SignInError('no_connection'); // full: signed in all the same, and the notice above every page says it
    });
    if (pending()?.sentAt !== sentAt) throw new SignInError('code_expired'); // signed in from another tab, cancelled or started over
    return engine.changePerson(() => {
      endWait(world(), known);
      return bringBack(world(), { id, contact: shorten(plain), known, address: wallet.address() });
    });
  }

  return {
    session() {
      const { accounts, signedIn, last } = world();
      const account = accounts.find((a) => a.id === signedIn);
      return account ? { contact: account.contact, samePerson: last === signedIn } : null;
    },
    pending() {
      const code = pending();
      return code && { contact: code.contact, practiceCode: code.code, againAt: againAt(code) };
    },
    returning: () => world().accounts.length > 0,
    start: async (contact) => engine.change(() => askForCode(world(), contact, realNow(), randomBytes)),
    confirm(typed) {
      if (confirming?.typed !== typed) { // a second tap gets the answer to the first
        const mine = { typed, result: confirm(typed.replace(/\s/g, '')).finally(() => { if (confirming === mine) confirming = null; }) };
        confirming = mine;
      }
      return confirming.result;
    },
    async cancel() {
      if (world().code) engine.change(() => { world().code = null; });
    },
    async signOut() {
      engine.changePerson(() => putAway(world()));
      await engine.eraseDrafts();
    },
    subscribe: engine.subscribe,
  };
}

/** Neighbors are not drawn here yet, so nobody is asked to decide. */
export function createReviewDesk(): ReviewDesk {
  const nothing = async (): Promise<never> => { throw new RideError('not_found'); };
  return {
    cases: () => [], vote: nothing, recuse: nothing, credits: () => 0,
    community: () => communityTotals([]),
  };
}

const MOST_STOPS = 15;
const DRIVING: readonly unknown[] = ['searching', 'on_the_way', 'arrived', 'in_trip'] satisfies RideState[];

export function createPractice(engine: TownEngine, link: Link): PracticeControls {
  const { world } = engine;
  let speed: 1 | 10 | 60 | null = null; // as asked for, until the town's next clock says so
  let skipping = false;
  let tapped: { rideId: string; shown: string; at: number } | null = null; // the last tap, while the skip before is under way
  let wished: Promise<unknown> = Promise.resolve(); // one after the other, or an earlier choice could arrive last and stay
  const quietly = (work: Promise<unknown>): void => { void work.catch(() => {}); }; // if the town is gone, the page says so already
  /** Right after opening the app this waits for the town, so that no choice gets lost. */
  const wish = (what: { speed?: 1 | 10 | 60; nextTrip?: PracticeTrip }): Promise<unknown> => {
    wished = wished.catch(() => {}).then(() => engine.before(() => link.ask('practice', { town: engine.townOf().number, ...what })));
    return wished;
  };

  /** This person is the driver at the pickup, and may not leave yet. */
  const waitsAtPickup = (rideId: string): boolean => {
    const entry = engine.find(rideId);
    const ride = entry?.side === 'driver' ? engine.view(entry) : null;
    return ride?.state === 'arrived' && engine.now() < ride.arrivedAt! + clockMs('driverMayLeaveAfter');
  };

  /**
   * What a person can see of a ride and has not done themselves. A tap on "Skip ahead" counts for the page it was made on,
   * so it is dropped if that has changed since. What this phone has just sent must not swallow it, nor news on no page.
   */
  const seen = (ride: Ride | null, entry: Entry): unknown => ride && [
    ride.state, ride.settlement?.how, ride.problem?.offers.filter((o) => o.by !== entry.side).length, ride.problem?.statement[entry.side === 'rider' ? 'driver' : 'rider'], ride.problem?.panel?.round, ride.problem?.panel?.phase,
    entry.heard, entry.wrongDigits, waitsAtPickup(entry.id),
  ];
  const page = (rideId: string): string => {
    const entry = engine.find(rideId);
    return JSON.stringify(entry ? seen(engine.view(entry), entry) : null);
  };

  /**
   * The town stops at everything that is told, also at what no page shows. The person taps once, so after the trip this goes
   * on until the page says something new; before that a page also changes with the time alone. At the pickup the rider reads
   * out the digits first, but the driver wants the end of the ten minutes.
   */
  async function skip(rideId: string, shown: string, at: number): Promise<void> {
    /** Resolves with the last news the page has for certain: what comes while the accounts are read may not be on it yet. */
    const look = async (): Promise<number> => {
      await engine.hearNow();
      const { after } = world();
      await engine.refresh([rideId]);
      return after;
    };
    await engine.quiet(rideId);
    let after = await engine.before(look);
    if (page(rideId) !== shown) return; // it has already gone on, only the page did not know yet
    const atPickup = waitsAtPickup(rideId); // not if the driver only says so while this skip is ending
    for (let i = 0; i < MOST_STOPS; i += 1) {
      const { skipped } = await engine.before(() => link.ask('skip', { town: engine.townOf().number, ride: rideId, tapped: { after, at } }));
      if (skipped === 'news') await engine.pause(50); // for what the town waits for
      if (skipped === 'over') return;
      after = await engine.before(look);
      const entry = engine.find(rideId);
      const driving = skipped === 'done' && DRIVING.includes(entry && engine.view(entry)?.state);
      if (atPickup ? !waitsAtPickup(rideId) : !entry || driving || page(rideId) !== shown) return;
    }
  }
  return {
    speed: () => speed ?? engine.speed(),
    setSpeed(x) {
      speed = x;
      engine.change(() => {});
      const mine = wish({ speed: x });
      quietly(mine.then(() => engine.refresh()).finally(() => { if (wished === mine) speed = null; }));
    },
    /** A tap while the skip before is still under way waits for it, and the last one counts: it is for the page of now. It is dropped if that has changed since. */
    skipToNextDeadline(rideId) {
      tapped = { rideId, shown: page(rideId), at: Math.floor(engine.now() - engine.offset()) };
      if (skipping) return;
      skipping = true;
      quietly((async () => {
        while (tapped) {
          const { rideId: id, shown, at } = tapped;
          tapped = null;
          await skip(id, shown, at).catch(() => {});
        }
      })().finally(() => { skipping = false; }));
    },
    now: engine.now,
    nextTrip: () => world().nextTrip,
    setNextTrip(x) {
      const before = world().nextTrip;
      const choose = (trip: PracticeTrip) => engine.change(() => { world().nextTrip = trip; });
      choose(x);
      quietly(wish({ nextTrip: x }).catch(() => { if (world().nextTrip === x) choose(before); }));
    },
    riderSays(rideId) {
      const entry = engine.find(rideId);
      return entry?.side === 'driver' && engine.view(entry)?.state === 'arrived' ? entry.heard : null;
    },
  };
}
