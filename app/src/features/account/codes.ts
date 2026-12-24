import { SignInError, type Contact, type SignIn, type SignInProblem } from '../../ports';
import { dialable, phoneProblem } from './phone';

export const CODE_LENGTH = 6;

/** What went wrong, in the terms the pages have words for. */
export type Trouble = 'short' | 'wrong' | 'email' | 'often' | 'code' | 'old' | 'phone' | 'failed';

const BY_CODE: Record<SignInProblem, Trouble> = { bad_contact: 'wrong', too_many_codes: 'often', wrong_code: 'code', code_expired: 'old', phone_trouble: 'phone', no_connection: 'failed' };
const troubleOf = (error: unknown): Trouble => (error instanceof SignInError ? BY_CODE[error.code] : 'failed');

export function readContact(kind: Contact['kind'], text: string): Contact | Trouble {
  if (kind === 'phone') return phoneProblem(text) ?? { kind, value: dialable(text) };
  const value = text.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@.]+$/.test(value) ? { kind, value } : 'email';
}

/** Asks for a code, unless one for exactly this contact is still open: going back to look and on again costs nothing. */
export async function askForCode(signIn: SignIn, contact: Contact, again = false): Promise<Trouble | null> {
  const open = signIn.pending()?.contact;
  if (!again && open?.kind === contact.kind && open.value === contact.value) return null;
  try {
    await signIn.start(contact);
    return null;
  } catch (error) {
    const trouble = troubleOf(error);
    return trouble === 'wrong' && contact.kind === 'email' ? 'email' : trouble;
  }
}

/** The digits out of whatever was typed or pasted, also "Your code is 482 913". */
export const codeIn = (text: string): string => text.replace(/\D/g, '').slice(0, CODE_LENGTH);

export async function tryCode(signIn: SignIn, code: string): Promise<{ trouble: Trouble; left: number | null } | null> {
  if (code.length < CODE_LENGTH) return { trouble: 'short', left: null };
  try {
    await signIn.confirm(code);
    return null;
  } catch (error) {
    return { trouble: troubleOf(error), left: error instanceof SignInError ? error.attemptsLeft : null };
  }
}
