import { clockMs, isCents } from '@blockassist/core';
import type { Lang } from '../../i18n/dictionary';
import { RideError, SignInError, type Account, type Money, type PracticeControls, type PracticeTrip, type SignIn } from '../../ports';
import { myPracticeCar } from '../sim/cast';
import { againAt, askForCode, checkCode, endWait, openCode } from '../sim/codes';
import { fingerprint, plainContact, shorten } from '../sim/contacts';
import { heldCents } from '../sim/ledger';
import { SavedDataUnreadable } from '../sim/storage';
import { freshProfile } from '../sim/world';
import type { WalletService } from '../wallet/types';
import type { TownEngine } from './engine';
import { linesOf } from './lines';
import { TownError, type Link } from './link';
import type { Neighbor } from './neighbor';
import { meAsPerson } from './network';
import { bringBack, putAway } from './world';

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

export function createPractice(engine: TownEngine, link: Link, neighbor: Neighbor): PracticeControls {
  const { world } = engine;
  let speed: 1 | 10 | 60 | null = null; // as asked for, until the town's next clock says so
  let skipping = false;
  const quietly = (work: Promise<unknown>): void => { void work.catch(() => {}); }; // if the town is gone, the page says so already
  /** Right after opening the app this waits for the town, so that no choice gets lost. */
  const wish = (what: { speed?: 1 | 10 | 60; nextTrip?: PracticeTrip }) => engine.before(() => link.ask('practice', { town: engine.townOf().number, ...what }));

  /** At the pickup the rider reads out the digits first, and that ends a skip. The driver wants the end of the ten minutes. */
  async function skip(rideId: string | null): Promise<void> {
    /** What the page says about it. A neighbor who said yes meanwhile, say, is not on it, and must not swallow the tap. */
    const stands = () => {
      const entry = rideId === null ? undefined : engine.find(rideId);
      return JSON.stringify(entry ? engine.view(entry) : neighbor.review.cases().find((c) => c.id === rideId));
    };
    const go = (ride: string | null) => engine.before(async () => {
      await link.ask('skip', { town: engine.townOf().number, ride });
      await engine.refresh(ride === null ? [] : [ride]);
      await neighbor.work();
    });
    const shown = stands();
    await engine.before(async () => {
      await engine.refresh(rideId === null ? [] : [rideId]);
      await neighbor.work(); // whatever this phone still has to send goes first
    });
    if (stands() !== shown) return; // it has already gone on, only the page did not know yet
    // An answer the person has given must be sent and opened in time, so no other skip passes over that.
    for (let i = 0; i < 10; i += 1) {
      const due = neighbor.next();
      const own = rideId === null ? undefined : engine.find(rideId);
      const until = rideId === null ? Infinity : (own ? engine.view(own)?.stateDeadlineAt : neighbor.review.cases().find((c) => c.id === rideId)?.closesAt) ?? 0;
      if (!due || due.id === rideId || due.at >= until - engine.offset()) break;
      await go(due.id);
      if (stands() !== shown) return;
    }
    for (let i = 0; i < 3; i += 1) {
      await go(rideId);
      if (rideId === null) return neighbor.seekNow();
      const entry = engine.find(rideId);
      const ride = entry && engine.view(entry);
      if (entry?.side !== 'driver' || ride?.state !== 'arrived' || engine.now() >= ride.arrivedAt! + clockMs('driverMayLeaveAfter')) return;
    }
  }
  return {
    speed: () => speed ?? engine.speed(),
    setSpeed(x) {
      speed = x;
      engine.change(() => {});
      quietly(wish({ speed: x }).then(() => engine.refresh()).finally(() => { speed = null; }));
    },
    skipToNextDeadline(rideId) {
      if (skipping) return;
      skipping = true;
      quietly(skip(rideId).finally(() => { skipping = false; }));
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
