import { fromBase64, type Address } from '../../src/adapters/town/chain/bytes';
import type { RawAccount } from '../../src/adapters/town/chain/accounts';
import raw from './fixtures/rides.json';

type Kept = { owner: string; data: string } | null;
interface Frame { after: string; at: number; ride: Kept; vault: Kept; riderDollars: Kept; driverDollars: Kept; events: string[] }
export type StoryName = keyof typeof raw.rides;

export const STORIES = Object.keys(raw.rides) as StoryName[];
export const PEOPLE: { fees: Address; mint: Address; rider: Address; driver: Address } = raw;

export const account = (kept: Kept): RawAccount => ({ owner: kept!.owner, data: fromBase64(kept!.data) });

/** A ride as it really went on the program, one frame after each step. */
export function story(name: StoryName) {
  const { ride, vault, rideId, termsHash, frames } = raw.rides[name];
  return { ride, vault, rideId: fromBase64(rideId), termsHash: fromBase64(termsHash), frames: frames as Frame[] };
}
export function frame(name: StoryName, after: string): Frame {
  const found = story(name).frames.findLast((f) => f.after === after);
  if (!found) throw new Error(`${name} has no ${after}`);
  return found;
}

/** The same account with some bytes changed. */
export function tampered({ owner, data }: RawAccount, at: number, bytes: Uint8Array): RawAccount {
  const copy = data.slice();
  copy.set(bytes, at);
  return { owner, data: copy };
}
