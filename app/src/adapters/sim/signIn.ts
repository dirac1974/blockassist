import { SignInError, type SignIn } from '../../ports';
import { testKeyOf } from '../wallet/standIn';
import type { WalletService } from '../wallet/types';
import { bringBack, putAway } from './accounts';
import { againAt, askForCode, checkCode, endWait, openCode } from './codes';
import { fingerprint, plainContact, shorten } from './contacts';
import { PartUnusable, type Engine } from './engine';
import { SavedDataUnreadable } from './storage';

export interface SignInInput {
  engine: Engine;
  wallets: WalletService;
  realNow: () => number;
  randomBytes: (length: number) => Uint8Array;
  forgetKey: (key: string) => Promise<void>;
}

/** The phone could not read or keep something: nothing to do with the connection. */
function phoneTrouble(error: unknown): never {
  throw error instanceof SavedDataUnreadable ? new SignInError('phone_trouble') : error;
}

/**
 * Stands in for a service that sends codes. Nothing is sent: the code is shown on the page of whoever asks. So it proves
 * nothing about who somebody is, and anybody holding this phone can sign in as anybody who has used it.
 */
export function createSignIn({ engine, wallets, realNow, randomBytes, forgetKey }: SignInInput): SignIn {
  const { sim } = engine;
  const pending = () => openCode(sim.world(), realNow());
  let confirming: { typed: string; result: Promise<{ isNew: boolean }> } | null = null;

  async function confirm(typed: string): Promise<{ isNew: boolean }> {
    const { contact, sentAt } = engine.change(() => checkCode(sim.world(), typed, realNow()));
    const plain = plainContact(contact)!;
    const known = fingerprint(plain);
    const find = () => sim.world().accounts.find((a) => a.known === known);
    const id = find()?.id ?? `account-${sim.chance.code()}`;
    const era = engine.era();
    /** Started over, signed in from another tab, or cancelled, while this one was waiting for the phone. */
    const stillWanted = async () => {
      if (era === engine.era() && pending()?.sentAt === sentAt) return;
      if (find()?.id !== id) await forgetKey(testKeyOf(id)).catch(() => {});
      throw new SignInError('code_expired');
    };
    const wallet = await wallets.open(id).catch(phoneTrouble);
    await stillWanted();
    const enter = () => engine.changePerson(() => {
      endWait(sim.world(), known);
      return bringBack(sim.world(), { id, contact: shorten(plain), known, address: wallet.address() }, realNow());
    });
    try {
      return enter();
    } catch (error) {
      if (!(error instanceof PartUnusable)) throw error;
      await engine.giveUp(find()?.id ?? null).catch(phoneTrouble);
      await stillWanted();
      return enter();
    }
  }

  return {
    session() {
      const { accounts, signedIn, last } = sim.world();
      const account = accounts.find((a) => a.id === signedIn);
      return account ? { contact: account.contact, samePerson: last === signedIn } : null;
    },
    pending() {
      const code = pending();
      return code && { contact: code.contact, practiceCode: code.code, againAt: againAt(code) };
    },
    returning: () => sim.world().accounts.length > 0 || sim.world().unclaimed !== null,
    start: async (contact) => engine.change(() => askForCode(sim.world(), contact, realNow(), randomBytes)),
    confirm(typed) {
      if (confirming?.typed !== typed) { // a second tap gets the answer to the first
        const mine = { typed, result: confirm(typed.replace(/\s/g, '')).finally(() => { if (confirming === mine) confirming = null; }) };
        confirming = mine;
      }
      return confirming.result;
    },
    async cancel() {
      if (sim.world().code) engine.change(() => { sim.world().code = null; });
    },
    async signOut() {
      engine.changePerson(() => putAway(sim.world(), realNow()));
      await engine.eraseDrafts();
    },
    subscribe: engine.subscribe,
  };
}
