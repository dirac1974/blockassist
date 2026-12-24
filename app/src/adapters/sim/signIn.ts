import { SignInError, type SignIn } from '../../ports';
import { testKeyOf } from '../wallet/standIn';
import type { WalletService } from '../wallet/types';
import { bringBack, putAway } from './accounts';
import { TRIES, againAt, isOpen, isTooSoon, sixDigits } from './codes';
import { fingerprint, plainContact, shorten } from './contacts';
import type { Engine } from './engine';
import { SavedDataUnreadable } from './storage';
import type { OpenCode } from './world';

export interface SignInInput {
  engine: Engine;
  wallets: WalletService;
  realNow: () => number;
  randomBytes: (length: number) => Uint8Array;
  forgetKey: (key: string) => Promise<void>;
}

/**
 * Stands in for a service that sends codes. Nothing is sent: the code is shown on the page of whoever asks. So it proves
 * nothing about who somebody is, and anybody holding this phone can sign in as anybody who has used it.
 */
export function createSignIn({ engine, wallets, realNow, randomBytes, forgetKey }: SignInInput): SignIn {
  const { sim } = engine;
  const openCode = (): OpenCode | null => {
    const { code } = sim.world();
    return code && code.triesLeft > 0 && isOpen(code, realNow()) ? code : null;
  };
  let confirming: { typed: string; result: Promise<{ isNew: boolean }> } | null = null;

  function check(typed: string): OpenCode {
    const code = openCode();
    if (!code) throw new SignInError('code_expired');
    if (code.code === typed) return code;
    code.triesLeft -= 1;
    throw code.triesLeft > 0 ? new SignInError('wrong_code', code.triesLeft) : new SignInError('code_expired');
  }

  async function confirm(typed: string): Promise<{ isNew: boolean }> {
    const { contact, sentAt } = engine.change(() => check(typed));
    const plain = plainContact(contact)!;
    const known = fingerprint(plain);
    const find = () => sim.world().accounts.find((a) => a.known === known);
    const id = find()?.id ?? `account-${sim.chance.code()}`;
    const era = engine.era();
    const wallet = await wallets.open(id).catch((error: unknown) => {
      throw error instanceof SavedDataUnreadable ? new SignInError('no_connection') : error;
    });
    if (era !== engine.era() || openCode()?.sentAt !== sentAt) { // started over, or signed in from another tab
      if (find()?.id !== id) await forgetKey(testKeyOf(id)).catch(() => {});
      throw new SignInError('code_expired');
    }
    return engine.changePerson(() => bringBack(sim.world(), { id, contact: shorten(plain), known, address: wallet.address() }, realNow()));
  }

  return {
    session() {
      const { accounts, signedIn } = sim.world();
      const account = accounts.find((a) => a.id === signedIn);
      return account ? { contact: account.contact } : null;
    },
    pending() {
      const code = openCode();
      return code && { contact: code.contact, practiceCode: code.code, againAt: againAt(code) };
    },
    returning: () => sim.world().accounts.length > 0 || sim.world().unclaimed !== null,
    async start(contact) {
      const plain = plainContact(contact);
      if (!plain) throw new SignInError('bad_contact');
      return engine.change(() => {
        const world = sim.world();
        // Only for the same contact: somebody who mistyped a number can correct it at once.
        if (world.code && plainContact(world.code.contact) === plain && isTooSoon(world.code, realNow())) throw new SignInError('too_many_codes');
        world.code = { contact: { kind: contact.kind, value: contact.value.trim() }, code: sixDigits(randomBytes), sentAt: realNow(), triesLeft: TRIES };
        return { practiceCode: world.code.code, againAt: againAt(world.code) };
      });
    },
    confirm(typed) {
      if (confirming?.typed !== typed) { // a second tap gets the answer to the first
        const mine = { typed, result: confirm(typed.replace(/\s/g, '')).finally(() => { if (confirming === mine) confirming = null; }) };
        confirming = mine;
      }
      return confirming.result;
    },
    async signOut() {
      engine.changePerson(() => putAway(sim.world(), realNow()));
      await engine.eraseDrafts();
    },
    subscribe: engine.subscribe,
  };
}
