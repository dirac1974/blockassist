import { isCents } from '@blockassist/core';
import { RideError, type Money } from '../../ports';
import type { Engine } from './engine';
import { freeCents, heldCents, writeLine } from './ledger';

const MOST_AT_ONCE = 1000_00;

/** Practice money: numbers on this phone, worth nothing. */
export function createMoney(engine: Engine): Money {
  const { sim } = engine;
  const lines = () => sim.world().money;
  return {
    free: () => freeCents(lines()),
    held: () => heldCents(lines()),
    lines: () => [...lines()].reverse(),
    async add(cents) {
      engine.change(() => {
        if (!sim.world().signedIn) throw new RideError('signed_out');
        if (!isCents(cents, MOST_AT_ONCE) || cents === 0) throw new RideError('invalid_amount');
        writeLine(lines(), 'added', cents, sim.time());
      });
    },
    accountNumber() {
      const { accounts, signedIn } = sim.world();
      return accounts.find((a) => a.id === signedIn)?.address ?? null;
    },
    subscribe: engine.subscribe,
  };
}
