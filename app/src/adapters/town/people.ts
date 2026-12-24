import { isCents } from '@blockassist/core';
import type { Lang } from '../../i18n/dictionary';
import { RideError, SignInError, type Account, type Money, type PracticeControls, type ReviewDesk, type SignIn } from '../../ports';
import { myPracticeCar } from '../sim/cast';
import { TRIES, againAt, isOpen, isTooSoon, sixDigits } from '../sim/codes';
import { communityTotals } from '../sim/community';
import { fingerprint, plainContact, shorten } from '../sim/contacts';
import { heldCents } from '../sim/ledger';
import { freshProfile, type OpenCode } from '../sim/world';
import type { WalletService } from '../wallet/types';
import type { TownEngine } from './engine';
import { linesOf } from './lines';
import type { Link } from './link';
import { meAsPerson } from './network';
import { bringBack, putAway } from './world';

const MOST_AT_ONCE = 1000_00;

/** The balance is what the chain says. The lines are this app's own record of how it came about. */
export function createMoney(engine: TownEngine, link: Link): Money {
  const { world } = engine;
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
    accountNumber() {
      const { accounts, signedIn } = world();
      return accounts.find((a) => a.id === signedIn)?.address ?? null;
    },
    subscribe: engine.subscribe,
  };
}

export function createAccount(engine: TownEngine, language: () => Lang, forgetKeys: (accounts: readonly string[]) => Promise<void>): Account {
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
    reset: () => engine.reset(forgetKeys),
    notSaved: engine.notSaved,
    subscribe: engine.subscribe,
  };
}

/** The same stand-in for a service that sends codes as in practice mode. The accounts here are other ones, with keys of their own. */
export function createSignIn(engine: TownEngine, wallets: WalletService, realNow: () => number, randomBytes: (length: number) => Uint8Array, reachable: () => Promise<void>): SignIn {
  const { world } = engine;
  const openCode = (): OpenCode | null => {
    const { code } = world();
    return code && code.triesLeft > 0 && isOpen(code, realNow()) ? code : null;
  };
  let confirming: { typed: string; result: Promise<{ isNew: boolean }> } | null = null;

  async function confirm(typed: string): Promise<{ isNew: boolean }> {
    const code = openCode();
    if (!code) throw new SignInError('code_expired');
    if (code.code !== typed) {
      engine.change(() => { code.triesLeft -= 1; });
      throw code.triesLeft > 0 ? new SignInError('wrong_code', code.triesLeft) : new SignInError('code_expired');
    }
    await reachable().catch(() => { throw new SignInError('no_connection'); });
    const plain = plainContact(code.contact)!;
    const known = fingerprint(plain);
    const id = world().accounts.find((a) => a.known === known)?.id ?? `account-${engine.chance.code()}`;
    const wallet = await wallets.open(id).catch(() => { throw new SignInError('no_connection'); });
    if (openCode()?.sentAt !== code.sentAt) throw new SignInError('code_expired'); // signed in from another tab, or started over
    return engine.changePerson(() => bringBack(world(), { id, contact: shorten(plain), known, address: wallet.address() }));
  }

  return {
    session() {
      const { accounts, signedIn } = world();
      const account = accounts.find((a) => a.id === signedIn);
      return account ? { contact: account.contact } : null;
    },
    pending() {
      const code = openCode();
      return code && { contact: code.contact, practiceCode: code.code, againAt: againAt(code) };
    },
    returning: () => world().accounts.length > 0,
    async start(contact) {
      const plain = plainContact(contact);
      if (!plain) throw new SignInError('bad_contact');
      const { code } = world();
      if (code && plainContact(code.contact) === plain && isTooSoon(code, realNow())) throw new SignInError('too_many_codes');
      const next: OpenCode = { contact: { kind: contact.kind, value: contact.value.trim() }, code: sixDigits(randomBytes), sentAt: realNow(), triesLeft: TRIES };
      engine.change(() => { world().code = next; });
      return { practiceCode: next.code, againAt: againAt(next) };
    },
    confirm(typed) {
      if (confirming?.typed !== typed) { // a second tap gets the answer to the first
        const mine = { typed, result: confirm(typed.replace(/\s/g, '')).finally(() => { if (confirming === mine) confirming = null; }) };
        confirming = mine;
      }
      return confirming.result;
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

export function createPractice(engine: TownEngine, link: Link): PracticeControls {
  const { world } = engine;
  let speed: 1 | 10 | 60 | null = null; // as asked for, until the town's next clock says so
  let skipping = false;
  const quietly = (work: Promise<unknown>): void => { void work.catch(() => {}); }; // if the town is gone, the page says so already
  const number = (): number | null => world().town?.number ?? null;
  return {
    speed: () => speed ?? engine.speed(),
    setSpeed(x) {
      const town = number();
      if (town === null) return;
      speed = x;
      engine.change(() => {});
      quietly(link.ask('practice', { town, speed: x }).finally(() => { speed = null; }));
    },
    skipToNextDeadline(rideId) {
      const town = number();
      if (town === null || skipping) return;
      skipping = true;
      quietly(link.ask('skip', { town, ride: rideId }).finally(() => { skipping = false; }));
    },
    now: engine.now,
    nextTrip: () => world().nextTrip,
    setNextTrip(x) {
      const town = number();
      if (town === null) return;
      quietly(link.ask('practice', { town, nextTrip: x }).then(() => engine.change(() => { world().nextTrip = x; })));
    },
    riderSays(rideId) {
      const entry = engine.find(rideId);
      return entry?.side === 'driver' && engine.view(entry)?.state === 'arrived' ? entry.heard : null;
    },
  };
}
