import { expect, it, vi } from 'vitest';
import type { createNetwork } from '../../src/adapters/sim/network';
import { isTestKey } from '../../src/adapters/wallet/standIn';
import { ANA, memoryStorage, onboarded, open, useFakeTime } from './helpers';

let practice = true;
vi.mock('../../src/adapters/sim/network', async (original) => {
  const real = await original<{ createNetwork: typeof createNetwork }>();
  return { ...real, createNetwork: (...given: Parameters<typeof createNetwork>) => {
    const network = real.createNetwork(...given);
    return { ...network, capabilities: () => ({ ...network.capabilities(), practice }) };
  } };
});

useFakeTime();

it('makes no test key outside practice', async () => {
  practice = false;
  const storage = memoryStorage();
  const s = await open({ storage });
  const { practiceCode } = await s.signIn.start(ANA);
  await expect(s.signIn.confirm(practiceCode!)).rejects.toThrow('practice only');
  expect(s.signIn.session()).toBeNull();
  expect([...storage.data.keys()].filter(isTestKey)).toEqual([]);
});

it('adds no practice money outside practice', async () => {
  practice = true;
  const s = await onboarded();
  practice = false;
  await expect(s.money.add(20_00)).rejects.toMatchObject({ code: 'practice_only' });
  expect(s.money.free()).toBe(100_00);
});
