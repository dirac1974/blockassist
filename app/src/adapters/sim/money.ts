import { isCents } from '@blockassist/core';
import { RideError, type Money } from '../../ports';
import type { Engine } from './engine';
import { freeCents, heldCents, writeLine } from './ledger';
import type { SavedAccount } from './world';

const MOST_AT_ONCE = 1000_00;

/** Practice money: numbers on this phone, worth nothing. */
export function createMoney(engine: Engine, practice: () => boolean): Money {
  const { sim } = engine;
  const lines = () => sim.world().money;
  const mine = (): SavedAccount | undefined => sim.world().accounts.find((a) => a.id === sim.world().signedIn);
  return {
    free: () => freeCents(lines()),
    held: () => heldCents(lines()),
    lines: () => [...lines()].reverse(),
    async add(cents) {
      if (!practice()) throw new RideError('practice_only');
      engine.change(() => {
        if (!sim.world().signedIn) throw new RideError('signed_out');
        if (!isCents(cents, MOST_AT_ONCE) || cents === 0) throw new RideError('invalid_amount');
        writeLine(lines(), 'added', cents, sim.time());
      });
    },
    accountNumber: () => mine()?.address ?? null,
    newKey: () => mine()?.newKey ?? false,
    async newKeyRead() {
      engine.change(() => { delete mine()?.newKey; });
    },
    subscribe: engine.subscribe,
  };
}
