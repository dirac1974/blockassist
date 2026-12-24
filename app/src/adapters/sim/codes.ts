import type { OpenCode } from './world';

const MINUTE = 60_000;
const LASTS = 10 * MINUTE;
const WAIT = MINUTE / 2;
export const TRIES = 5;

// All on the clock on the wall: a real person looks for a code, however fast practice time goes.
export const codeEndsAt = ({ sentAt }: OpenCode): number => sentAt + LASTS;
export const againAt = ({ sentAt }: OpenCode): number => sentAt + WAIT;

// The distance, not the difference: with a phone clock that was set back, neither may last for years.
export const isOpen = ({ sentAt }: OpenCode, realNow: number): boolean => Math.abs(realNow - sentAt) < LASTS;
export const isTooSoon = ({ sentAt }: OpenCode, realNow: number): boolean => Math.abs(realNow - sentAt) < WAIT;

export function sixDigits(randomBytes: (length: number) => Uint8Array): string {
  const bytes = randomBytes(6);
  const number = bytes.reduce((n, byte) => n * 256 + byte, 0); // 48 bits, so every code is as likely as any other
  return String(number % 1_000_000).padStart(6, '0');
}
