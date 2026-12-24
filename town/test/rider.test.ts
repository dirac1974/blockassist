import { afterEach, describe, expect, it } from 'vitest';
import { openPhone, type Phone } from './phone';

let phone: Phone;
afterEach(() => phone?.close());

describe('a person who rides', () => {
  it('pays the whole fare after "all good"', async () => {
    phone = await openPhone();
    expect(await phone.cents(phone.me)).toBe(100_00);
    const id = await phone.ride_();
    const { fareCents, driver, state } = await phone.ride(id);
    expect(state).toBe('ended');
    expect(await phone.cents(id)).toBe(fareCents);
    expect(await phone.act(id, { call: 'confirm' })).toEqual({ sent: 'done' });
    expect((await phone.ride(id)).state).toBe('settled');
    expect([await phone.cents(phone.me), await phone.cents(id), await phone.cents(driver)]).toEqual([100_00 - fareCents, 0, fareCents]);
    expect(await phone.settledBy(id)).toEqual([`rider 0 ${fareCents}`]);
  });

  it('pays by the clock after 24 hours without a word', async () => {
    phone = await openPhone();
    const id = await phone.ride_();
    const { fareCents, endedAt } = await phone.ride(id);
    await phone.town.skip({ ride: id });
    const after = await phone.ride(id);
    expect([after.state, after.settledAt! - endedAt!]).toEqual(['settled', 24 * 3600]);
    expect(await phone.settledBy(id)).toEqual([`clock 0 ${fareCents}`]);
  });
});
