import { RideError } from '../../ports';
import { readSaved, type KeyValueStorage } from '../sim/storage';
import { equalBytes, fromBase64, toBase64, type Address } from './chain/bytes';
import { VOTES, panelAddress } from './chain/jury';
import { panelsOf } from './panels';
import type { Ballot, Case } from './world';

// A sealed vote can only be opened with the salt it was made with. So vote and salt are on this phone, under a key of
// their own, before anything of them is sent, and what is there is what every tab seals and opens. They go nowhere else.

/** Runs one piece of work at a time across all tabs, where the browser can do that. */
export type Alone = <T>(name: string, work: () => Promise<T>) => Promise<T>;

export type Ballots = ReturnType<typeof createBallots>;

export function createBallots(storage: KeyValueStorage, prefix: string, pause: (ms: number) => Promise<void>) {
  const keyOf = (panel: Address, me: Address): string => `${prefix}${panel}.${me}`;
  const read = async (panel: Address, me: Address): Promise<Ballot | null> => readBallot(await readSaved(storage, keyOf(panel, me)));
  return {
    read,
    /** Saves it and makes sure that it is there. Without locks another tab may do the same at this moment: the last one stays, for both. */
    async keep(panel: Address, me: Address, vote: number, salt: Uint8Array): Promise<Ballot> {
      await storage.setItem(keyOf(panel, me), JSON.stringify({ vote, salt: toBase64(salt) })).catch(() => {});
      await pause(50);
      const kept = await read(panel, me).catch(() => null);
      if (!kept) throw new RideError('not_saved');
      return kept;
    },
    drop: (panel: Address, me: Address): Promise<void> => storage.removeItem(keyOf(panel, me)).catch(() => {}),
    /** The panels of these cases no longer exist: a new town has taken the place of theirs. */
    forget(cases: readonly Case[], me: Address): void {
      for (const panel of cases.flatMap(panelsOf)) void this.drop(panelAddress(panel), me);
    },
  };
}

function readBallot(text: string | null): Ballot | null {
  try {
    const { vote, salt } = JSON.parse(text ?? 'null') as Ballot;
    return vote in VOTES && fromBase64(salt).length === 32 && !equalBytes(fromBase64(salt), new Uint8Array(32)) ? { vote, salt } : null;
  } catch {
    return null;
  }
}
