import { describe, expect, it } from 'vitest';
import { SignInError, type Contact, type SignIn, type SignInProblem } from '../../ports';
import { comeBackTo } from './comeBack';
import { askForCode, codeIn, readContact, tryCode } from './codes';

/** Remembers what was asked, and refuses when told to. */
function fake(refuse?: SignInProblem, left: number | null = null) {
  const asked: Contact[] = [];
  let open: ReturnType<SignIn['pending']> = null;
  const answer = () => { if (refuse) throw new SignInError(refuse, left); };
  const signIn: SignIn = {
    session: () => null, pending: () => open, returning: () => false, cancel: async () => {}, signOut: async () => {}, subscribe: () => () => {},
    async start(contact) { asked.push(contact); answer(); open = { contact, practiceCode: '482913', againAt: 0 }; return open; },
    async confirm() { answer(); return { isNew: true }; },
  };
  return { signIn, asked };
}
const PHONE: Contact = { kind: 'phone', value: '+17025550134' };

describe('the phone number or email', () => {
  it('is the same number however it is written', () => {
    for (const text of ['702 555 0134', '(702) 555-0134', '+1 702.555.0134']) expect(readContact('phone', text)).toEqual(PHONE);
  });
  it('says what is wrong before anything is asked', () => {
    expect(readContact('phone', '555 0134')).toBe('short');
    expect(readContact('phone', '123 456 7890')).toBe('wrong');
    for (const text of ['', 'rosa', 'rosa@example', 'rosa @example.com']) expect(readContact('email', text)).toBe('email');
    expect(readContact('email', ' rosa@example.com ')).toEqual({ kind: 'email', value: 'rosa@example.com' });
  });
});

describe('asking for a code', () => {
  it('goes back to a code that is still open, and asks again only when told to or for another number', async () => {
    const { signIn, asked } = fake();
    await askForCode(signIn, PHONE);
    await askForCode(signIn, PHONE);
    expect(asked).toHaveLength(1);
    await askForCode(signIn, PHONE, true);
    await askForCode(signIn, { kind: 'phone', value: '+17025550199' });
    expect(asked).toHaveLength(3);
  });
  it('puts every refusal in words the page has', async () => {
    expect(await askForCode(fake('too_many_codes').signIn, PHONE)).toBe('often');
    expect(await askForCode(fake('no_connection').signIn, PHONE)).toBe('failed');
    expect(await tryCode(fake('phone_trouble').signIn, '482913')).toEqual({ trouble: 'phone', left: null });
    expect(await askForCode(fake('bad_contact').signIn, PHONE)).toBe('wrong');
    expect(await askForCode(fake('bad_contact').signIn, { kind: 'email', value: 'a@b.co' })).toBe('email');
  });
});

describe('the code', () => {
  it('is found in whatever was pasted', () => {
    expect(codeIn('Your code is 482 913.')).toBe('482913');
    expect(codeIn('4829134')).toBe('482913');
  });
  it('is not tried before it is complete, and says how many tries are left', async () => {
    expect(await tryCode(fake().signIn, '4829')).toEqual({ trouble: 'short', left: null });
    expect(await tryCode(fake('wrong_code', 3).signIn, '111111')).toEqual({ trouble: 'code', left: 3 });
    expect(await tryCode(fake('code_expired').signIn, '482913')).toEqual({ trouble: 'old', left: null });
    expect(await tryCode(fake().signIn, '482913')).toBeNull();
  });
});

describe('the page to come back to', () => {
  it('is a page inside the app and nothing else', () => {
    expect(comeBackTo('/receipt/ride-12')).toBe('/receipt/ride-12');
    for (const path of ['//example.com', 'https://example.com', '/\\example.com', '/a?b=c', '/..', '/', '/me', '/welcome', undefined, ['/ride']]) expect(comeBackTo(path)).toBeNull();
  });
});
