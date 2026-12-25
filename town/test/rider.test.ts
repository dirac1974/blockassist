import { afterEach, describe, expect, it, vi } from 'vitest';
import { rideCall } from '../../app/src/adapters/town/chain/rides';
import { openChain } from '../src/chain';
import { SCREEN_OFFSET } from '../src/town';
import { openPhone, START, type Phone } from './phone';

let phone: Phone;
afterEach(() => phone?.close());

describe('a person who rides', () => {
  it('pays the whole fare after "all good"', async () => {
    phone = await openPhone();
    expect(await phone.cents(phone.me)).toBe(100_00);
    const id = await phone.takeRide();
    const { fareCents, driver, state } = await phone.ride(id);
    expect(state).toBe('ended');
    expect(await phone.cents(id)).toBe(fareCents);
    expect(await phone.act(id, { call: 'confirm' })).toEqual({ sent: 'done' });
    expect((await phone.ride(id)).state).toBe('settled');
    expect([await phone.cents(phone.me), await phone.cents(id), await phone.cents(driver)]).toEqual([100_00 - fareCents, 0, fareCents]);
    expect(await phone.settledBy(id)).toEqual([`rider 0 ${fareCents}`]);
  });

  it('waits 72 hours for a word, and pays by itself in the next second', async () => {
    phone = await openPhone();
    const id = await phone.takeRide();
    const { endedAt } = await phone.ride(id);
    const hoursOpen = (at: number): number => (at - (START - SCREEN_OFFSET) / 1000) / 3600;
    await phone.until(hoursOpen(endedAt! + 72 * 3600 - 1));
    expect((await phone.ride(id)).state).toBe('ended');
    await phone.until(hoursOpen(endedAt! + 72 * 3600));
    expect(await phone.ride(id)).toMatchObject({ state: 'settled', settledAt: endedAt! + 72 * 3600 });
  });

  it('pays by the clock after 72 hours without a word', async () => {
    phone = await openPhone();
    const id = await phone.takeRide();
    const { fareCents, endedAt } = await phone.ride(id);
    await phone.town.skip({ ride: id });
    const after = await phone.ride(id);
    expect([after.state, after.settledAt! - endedAt!]).toEqual(['settled', 72 * 3600]);
    expect(await phone.settledBy(id)).toEqual([`clock 0 ${fareCents}`]);
  });
});

describe('a ride that does not happen', () => {
  it('gives the money back when no driver answers', async () => {
    phone = await openPhone();
    await phone.town.practice({ nextTrip: 'no_driver' });
    const id = await phone.book();
    const { bookedAt } = await phone.ride(id);
    expect(await phone.cents(phone.me)).toBeLessThan(100_00);
    await phone.town.skip({ ride: id });
    const after = await phone.ride(id);
    expect([after.state, after.settledAt! - bookedAt]).toEqual(['cancelled', 180]);
    expect(await phone.cents(phone.me)).toBe(100_00);
  });

  it('gives the money back when the person cancels', async () => {
    phone = await openPhone();
    const id = await phone.book();
    await phone.pass(8);
    expect((await phone.ride(id)).state).toBe('on_the_way');
    expect(await phone.act(id, { call: 'cancel_ride' })).toEqual({ sent: 'done' });
    expect([(await phone.ride(id)).state, await phone.cents(phone.me)]).toEqual(['cancelled', 100_00]);
  });

  it('tries the digits again when they were wrong, and starts nothing by itself', async () => {
    phone = await openPhone({ typesNumber: (digits, tries) => (tries === 0 ? '1111' : digits) });
    const id = await phone.book();
    await phone.pass(8);
    while ((await phone.ride(id)).state === 'on_the_way') await phone.town.skip({ ride: id });
    await phone.pass(20);
    expect(await phone.said('digits')).toEqual([]); // nothing was read out yet
    await phone.tell(id, { what: 'digits', digits: '4071' });
    await phone.pass(13);
    await phone.tell(id, { what: 'wrong_digits' });
    await phone.pass(8);
    expect((await phone.said('digits')).map((d) => d.what === 'digits' && d.digits)).toEqual(['1111', '4071']);
    expect((await phone.ride(id)).state).toBe('arrived');
  });

  it('a skip at the car stops when the driver has typed the digits: only the phone can start the trip', async () => {
    phone = await openPhone();
    const id = await phone.book();
    await phone.pass(8);
    while ((await phone.ride(id)).state === 'on_the_way') await phone.town.skip({ ride: id });
    await phone.tell(id, { what: 'digits', digits: '4071' });
    await phone.town.skip({ ride: id });
    expect(await phone.said('digits')).toHaveLength(1);
    expect(await phone.act(id, { call: 'start_trip' })).toEqual({ sent: 'done' });
  });

  it('five wrong numbers: the trip cannot start any more, and the town goes on', async () => {
    phone = await openPhone();
    const id = await phone.book();
    await phone.pass(8);
    while ((await phone.ride(id)).state === 'on_the_way') await phone.town.skip({ ride: id });
    for (let i = 0; i < 5; i++) await phone.tell(id, { what: 'wrong_digits' });
    await expect(phone.act(id, { call: 'start_trip' })).rejects.toThrow('not_now'); // the program would take it
    expect((await phone.ride(id)).state).toBe('arrived');
    expect(await phone.act(id, { call: 'cancel_ride' })).toEqual({ sent: 'done' });
  });

  it('a chain that says something else after a step of the person: the town stops at once', async () => {
    const silent = vi.spyOn(console, 'error').mockImplementation(() => {});
    const chain = openChain();
    let changed = '';
    phone = await openPhone({}, 7, false, {
      chain: {
        ...chain,
        accounts: async (keys) => (await chain.accounts(keys)).map((a, i) => {
          if (!a || keys[i] !== changed) return a;
          const data = Buffer.from(a.data, 'base64');
          data[201]! ^= 1; // the fare
          return { ...a, data: data.toString('base64') };
        }),
      },
    });
    const id = await phone.takeRide();
    const sign = await phone.sign([rideCall(phone.me, id, { call: 'open_dispute', cents: 100 })]);
    changed = id;
    await expect(phone.town.send(sign)).rejects.toThrow('broken');
    silent.mockRestore();
  });
});
