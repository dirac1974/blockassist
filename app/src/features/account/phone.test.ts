import { describe, expect, it, vi } from 'vitest';
import { dialable, formatPhone, phoneProblem } from './phone';

vi.mock('react-native', () => ({ Linking: { openURL: vi.fn() } }));
vi.mock('@/ui/theme', () => ({ isWeb: false }));

describe('phone numbers', () => {
  it('writes finished U.S. numbers the usual way, however they were typed', () => {
    for (const typed of ['7025550134', '702-555-0134', '702.555.0134', '+1 702 555 0134', '1 (702) 555-0134']) {
      expect(formatPhone(typed)).toBe('(702) 555-0134');
      expect(dialable(typed)).toBe('+17025550134');
      expect(phoneProblem(typed)).toBeNull();
    }
  });
  it('leaves unfinished numbers as typed and says what is missing', () => {
    expect(formatPhone('702555')).toBe('702555');
    expect(phoneProblem('702555')).toBe('short');
    expect(phoneProblem('911')).toBe('short');
    expect(phoneProblem('')).toBe('short');
  });
  it('refuses numbers that cannot exist', () => {
    expect(phoneProblem('0025550134')).toBe('wrong');
    expect(phoneProblem('7021550134')).toBe('wrong');
    expect(phoneProblem('70255501345')).toBe('wrong');
    expect(phoneProblem('702555013x')).toBe('wrong');
  });
  it('accepts numbers from other countries when they start with +', () => {
    expect(phoneProblem('+52 55 1234 5678')).toBeNull();
    expect(dialable('+52 55 1234 5678')).toBe('+525512345678');
    expect(phoneProblem('+52 55')).toBe('wrong');
  });
});

describe('the text message link', () => {
  it('keeps the whole message, with accents and signs', async () => {
    const { smsUrl } = await import('./phoneApps');
    const message = 'Voy a casa & llego a las 2:30. ¿Está bien?';
    const url = smsUrl('(702) 555-0134', message);
    expect(url.startsWith('sms:+17025550134?&body=')).toBe(true);
    expect(decodeURIComponent(url.split('body=')[1]!)).toBe(message);
    expect(smsUrl(null, 'Hi')).toBe('sms:?&body=Hi');
  });
});
