import { afterEach, describe, expect, it } from 'vitest';
import { termsHash } from '../../app/src/adapters/town/terms';
import { openPhone, request, type Phone } from './phone';

let phone: Phone;
afterEach(() => phone?.close());

const digitsFrom = async (): Promise<string> => {
  const said = (await phone.said('digits')).at(-1);
  return said?.what === 'digits' ? said.digits : '';
};

async function drive(): Promise<string> {
  const { ride: id, terms, salt } = await request(phone);
  const { fareCents } = await phone.ride(id);
  await phone.act(id, { call: 'accept_ride', fareCents, termsHash: termsHash(Buffer.from(salt, 'base64'), terms) });
  await phone.act(id, { call: 'mark_arrived' });
  await phone.pass(5);
  await phone.tell(id, { what: 'digits', digits: await digitsFrom() });
  return id;
}

describe('a person who drives', () => {
  it('sees a request that is booked already, on the terms that are on the chain', async () => {
    phone = await openPhone();
    const { ride: id, terms, salt, rider } = await request(phone);
    const ride = await phone.ride(id);
    expect([ride.state, ride.driver, ride.rider, ride.fareCents]).toEqual(['booked', phone.me, rider.id, terms.fareCents]);
    expect(Buffer.from(ride.termsHash)).toEqual(Buffer.from(termsHash(Buffer.from(salt, 'base64'), terms)));
    expect(await phone.cents(id)).toBe(terms.fareCents);
  });

  it('drives and is paid', async () => {
    phone = await openPhone({ riderAfterwards: 'all_good' });
    const id = await drive();
    expect((await phone.ride(id)).state).toBe('in_trip');
    await phone.tell(id, { what: 'stopped', metersFromDropoff: 12 });
    await phone.act(id, { call: 'end_trip' });
    await phone.pass(21);
    const { state, fareCents } = await phone.ride(id);
    expect([state, await phone.cents(phone.me)]).toEqual(['settled', 100_00 + fareCents]);
  });

  it('types wrong digits: told so, and after five tries the rider takes the money back', async () => {
    phone = await openPhone();
    const { ride: id, terms, salt } = await request(phone);
    await phone.act(id, { call: 'accept_ride', fareCents: terms.fareCents, termsHash: termsHash(Buffer.from(salt, 'base64'), terms) });
    await phone.act(id, { call: 'mark_arrived' });
    await phone.pass(5);
    const wrong = (await digitsFrom()) === '9218' ? '9217' : '9218';
    for (let i = 0; i < 5; i++) await phone.tell(id, { what: 'digits', digits: wrong });
    expect((await phone.said('digits_checked')).map((c) => c.what === 'digits_checked' && [c.right, c.triesLeft])).toEqual([[false, 4], [false, 3], [false, 2], [false, 1], [false, 0]]);
    await phone.pass(26);
    expect((await phone.ride(id)).state).toBe('cancelled');
    expect(await phone.cents(terms.rider)).toBe(terms.fareCents);
  });

  it('lets a request pass, or says no: the rider gets the money back either way', async () => {
    phone = await openPhone();
    const first = await request(phone);
    await phone.town.decline({ ride: first.ride });
    expect((await phone.ride(first.ride)).state).toBe('cancelled');
    await phone.pass(12);
    const second = (await phone.said('request')).at(-1)!;
    expect(second.ride).not.toBe(first.ride);
    await phone.pass(181);
    const after = await phone.ride(second.ride);
    expect([after.state, after.settledAt! - after.bookedAt]).toEqual(['cancelled', 180]);
    expect((await phone.said('request_gone')).map((g) => g.ride)).toEqual([first.ride, second.ride]);
  });

  it('stopped far too early: the rider asks for money back, and the driver gives in', async () => {
    phone = await openPhone();
    await phone.town.practice({ nextTrip: 'short' });
    const id = await drive();
    await phone.town.skip({ ride: id });
    await phone.tell(id, { what: 'stopped', metersFromDropoff: 2500 });
    await phone.act(id, { call: 'end_trip' });
    await phone.pass(16);
    const [problem] = await phone.said('problem');
    const { riderOfferCents, state, rider, fareCents } = await phone.ride(id);
    expect([state, problem?.what === 'problem' && problem.askedCents]).toEqual(['agreeing', riderOfferCents]);
    await phone.act(id, { call: 'concede' });
    expect([await phone.cents(phone.me), await phone.cents(rider)]).toEqual([100_00, fareCents]);
  });
});
