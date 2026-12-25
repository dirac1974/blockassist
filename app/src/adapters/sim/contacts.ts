import { sha256 } from '@noble/hashes/sha2.js';
import { hex, utf8 } from '@scure/base';
import type { Contact } from '../../ports';

/** The same for every way of writing one number or address, or null if nothing could be sent to it. */
export function plainContact({ kind, value }: Contact): string | null {
  const text = value.trim();
  if (kind === 'email') {
    const plain = text.toLowerCase();
    return plain.length <= 254 && /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(plain) ? plain : null;
  }
  if (!/^\+?[\d\s().-]+$/.test(text)) return null;
  const digits = text.replace(/\D/g, '');
  if (text.startsWith('+') && !digits.startsWith('1')) return /^\d{8,15}$/.test(digits) ? `+${digits}` : null;
  const national = digits.replace(/^1(?=\d{10}$)/, '');
  return national.length === 10 ? `+1${national}` : null;
}

/** What screens may show of it: "(•••) •••-0134", "r•••@example.com". */
export function shorten(plain: string): string {
  const at = plain.lastIndexOf('@');
  if (at > 0) return `${[...plain][0]}•••${plain.slice(at)}`;
  return plain.startsWith('+1') ? `(•••) •••-${plain.slice(-4)}` : `+••• ••• ${plain.slice(-4)}`;
}

/**
 * Kept instead of the contact, to know somebody again. It is not a secret: whoever has this phone's data could try all
 * telephone numbers until one fits.
 */
export const fingerprint = (plain: string): string => hex.encode(sha256(utf8.decode(plain)));
