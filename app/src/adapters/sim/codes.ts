import { SignInError, type Contact } from '../../ports';
import { fingerprint, plainContact } from './contacts';
import type { OpenCode, Wait } from './world';

const MINUTE = 60_000;
const LASTS = 10 * MINUTE;
const WAIT = MINUTE / 2;
export const TRIES = 5;

// All on the clock on the wall: a real person looks for a code, however fast practice time goes.
export const codeEndsAt = ({ sentAt }: OpenCode): number => sentAt + LASTS;
export const againAt = ({ sentAt }: Pick<OpenCode, 'sentAt'>): number => sentAt + WAIT;

// The distance, not the difference: with a phone clock that was set back, neither may last for years.
export const isOpen = ({ sentAt }: OpenCode, realNow: number): boolean => Math.abs(realNow - sentAt) < LASTS;
export const isTooSoon = ({ sentAt }: Pick<OpenCode, 'sentAt'>, realNow: number): boolean => Math.abs(realNow - sentAt) < WAIT;

export function sixDigits(randomBytes: (length: number) => Uint8Array): string {
  const bytes = randomBytes(6);
  const number = bytes.reduce((n, byte) => n * 256 + byte, 0); // 48 bits, so every code is as likely as any other
  return String(number % 1_000_000).padStart(6, '0');
}

/** Where the code that was asked for is kept. */
export interface CodeBook { code: OpenCode | null; waits?: Wait[] }

/** Drops the full contact with a code that is too old, and the fingerprints once nobody has to wait. True if there was anything. */
export function forgetOld(book: CodeBook, realNow: number): boolean {
  const waits = (book.waits ?? []).filter((w) => isTooSoon(w, realNow));
  const code = openCode(book, realNow);
  const old = code !== book.code || waits.length < (book.waits?.length ?? 0);
  if (old) Object.assign(book, { code, waits });
  return old;
}

/** When `forgetOld` has something to do next. */
export const forgetsAt = ({ code, waits = [] }: CodeBook): number => Math.min(code ? codeEndsAt(code) : Infinity, ...waits.map(againAt));

export const openCode = ({ code }: CodeBook, realNow: number): OpenCode | null => (code && isOpen(code, realNow) ? code : null);

/** The wait belongs to the contact: asking for another one in between does not end it, and so gives no new tries either. */
export function askForCode(book: CodeBook, contact: Contact, realNow: number, randomBytes: (length: number) => Uint8Array): { practiceCode: string; againAt: number } {
  const plain = plainContact(contact);
  if (!plain) throw new SignInError('bad_contact');
  const known = fingerprint(plain);
  const waits = (book.waits ?? []).filter((w) => isTooSoon(w, realNow));
  if (waits.some((w) => w.known === known)) throw new SignInError('too_many_codes');
  book.code = { contact: { kind: contact.kind, value: contact.value.trim() }, code: sixDigits(randomBytes), sentAt: realNow, triesLeft: TRIES };
  book.waits = [...waits, { known, sentAt: realNow }];
  return { practiceCode: book.code.code, againAt: againAt(book.code) };
}

/** Counts a wrong try. With the last one the code goes, and with it the full contact. */
export function checkCode(book: CodeBook, typed: string, realNow: number): OpenCode {
  const code = openCode(book, realNow);
  if (!code) throw new SignInError('code_expired');
  if (code.code === typed) return code;
  code.triesLeft -= 1;
  if (code.triesLeft > 0) throw new SignInError('wrong_code', code.triesLeft);
  book.code = null;
  throw new SignInError('code_expired');
}

/** After the right code. Somebody who signs out may ask for the next one at once. */
export function endWait(book: CodeBook, known: string): void {
  book.waits = (book.waits ?? []).filter((w) => w.known !== known);
}
