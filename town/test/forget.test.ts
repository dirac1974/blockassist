import { afterEach, describe, expect, it } from 'vitest';
import { publicSpotNear } from '../../app/src/adapters/geo/areas';
import { termsHash } from '../../app/src/adapters/town/terms';
import type { Request } from '../protocol';
import { HERE, openPhone, type Phone } from './phone';

// What the town still tells a driver's phone about a rider once the ride is over: nothing, however often it is asked.

let phone: Phone;
afterEach(() => phone?.close());

/** The next one, without going online again: that would put the car back where it began. */
async function next(before?: Request): Promise<Request> {
  for (let i = 0; i < 60; i++) {
    const last = (await phone.said('request')).at(-1);
    if (last && last.request.ride !== before?.ride) return last.request;
    await phone.pass(1);
  }
  throw new Error('nobody asked');
}
const accept = ({ ride, terms, salt }: Request) => phone.act(ride, { call: 'accept_ride', fareCents: terms.fareCents, termsHash: termsHash(Buffer.from(salt, 'base64'), terms) });
async function driveToTheEnd(asked: Request, pickupOnly = false): Promise<void> {
  const { ride: id } = asked;
  await accept(asked);
  if (pickupOnly) return;
  await phone.act(id, { call: 'mark_arrived' });
  await phone.pass(5);
  const said = (await phone.said('digits')).findLast((d) => d.ride === id)!;
  await phone.tell(id, { what: 'digits', digits: said.digits });
  expect((await phone.ride(id)).state).toBe('in_trip');
  await phone.act(id, { call: 'end_trip' });
}
async function online(script: Parameters<typeof openPhone>[0] = {}, seed?: number): Promise<Request> {
  phone = await openPhone(script, seed);
  await phone.town.online({ on: true, at: HERE.at });
  return next();
}
const secretsOf = ({ rider, terms, salt }: Request): string[] =>
  [rider.firstName, terms.pickup.name, terms.pickup.detail, terms.dropoff.name, terms.dropoff.detail, salt, ...[terms.pickup.at, terms.dropoff.at].flat().map(String)].filter(Boolean);
/** Everything it has ever said about this ride, as a phone would hear it that asks from the beginning. */
const allAbout = async (ride: string): Promise<string> => JSON.stringify((await phone.town.news({ after: 0, wait: false })).items.filter((i) => i.ride === ride));

describe('after a ride somebody drove', () => {
  it('the next offers start from a public place, never from where a rider got out', async () => {
    for (const seed of [7, 8, 9]) {
      const first = await online({ riderAfterwards: 'all_good' }, seed);
      await driveToTheEnd(first);
      const second = await next(first);
      const [start] = second.approach.points;
      expect(start).toEqual(publicSpotNear(first.terms.dropoff.at));
      if (String(publicSpotNear(first.terms.dropoff.at)) !== String(first.terms.dropoff.at)) expect(start).not.toEqual(first.terms.dropoff.at);
      await driveToTheEnd(second, true);
      await phone.act(second.ride, { call: 'cancel_ride' });
      const third = await next(second);
      expect(third.approach.points[0]).toEqual(start); // it was given up on the way: neither its pickup nor the car's place shows
      phone.close();
    }
  });

  it('its news says nothing of the rider any more, also if it is asked from the beginning', async () => {
    const asked = await online({ riderAfterwards: 'all_good' });
    expect(await allAbout(asked.ride)).toContain(asked.salt);
    await driveToTheEnd(asked);
    const text = await allAbout(asked.ride);
    for (const secret of secretsOf(asked)) expect(text).not.toContain(secret);
    expect(text).toContain('drives');
    const numbers = (await phone.said('digits')).filter((d) => d.ride === asked.ride);
    expect(numbers.length).toBeGreaterThan(0);
    expect(numbers.every((d) => d.digits === '')).toBe(true);
  });

  it('nor of a request that was declined, or that nobody answered', async () => {
    const first = await online();
    await phone.town.decline({ ride: first.ride });
    const second = await next(first);
    await phone.pass(181);
    for (const asked of [first, second]) {
      const text = await allAbout(asked.ride);
      for (const secret of secretsOf(asked)) expect(text).not.toContain(secret);
    }
  });

  it('keeps what the rider said while a problem is open, and drops it with the end', async () => {
    phone = await openPhone();
    await phone.town.practice({ nextTrip: 'short' });
    await phone.town.online({ on: true, at: HERE.at });
    const asked = await next();
    await driveToTheEnd(asked);
    await phone.pass(16);
    const [problem] = await phone.said('problem');
    expect(problem!.words!.en).toMatch(/\w/);
    const count = async () => (await phone.town.news({ after: 0, wait: false })).items.length;
    const before = await count();
    await phone.act(asked.ride, { call: 'concede' });
    expect(await count()).toBeGreaterThanOrEqual(before); // none is taken away: "Skip ahead" counts them
    expect(await allAbout(asked.ride)).not.toContain(problem!.words!.en);
    expect((await phone.said('problem'))[0]).toMatchObject({ kind: problem!.kind, askedCents: problem!.askedCents });
  });

  it('also what the rider answered when the driver had reported', async () => {
    for (const share of [0, 1]) {
      const asked = await online({ riderAfterwards: 'silent' });
      await driveToTheEnd(asked);
      await phone.act(asked.ride, { call: 'open_dispute', cents: 100 });
      await phone.act(asked.ride, { call: 'make_offer', cents: share * asked.terms.fareCents });
      const words = async () => (await phone.said('words')).filter((w) => w.ride === asked.ride);
      for (let i = 0; i < 60 && (await words()).length === 0; i++) await phone.pass(1);
      const [said] = await words();
      const { state } = await phone.ride(asked.ride);
      if (share === 1) { // the answer was a yes: said and settled at once
        expect([state, said!.words.en]).toEqual(['settled', '']);
      } else {
        expect(state).toBe('agreeing');
        expect(said!.words.en).toMatch(/\w/);
        await phone.act(asked.ride, { call: 'concede' });
        expect(await allAbout(asked.ride)).not.toContain(said!.words.en);
      }
      phone.close();
    }
  });

  it('a rider’s own ride keeps the driver’s words: that phone still shows them', async () => {
    phone = await openPhone();
    const id = await phone.takeRide();
    await phone.act(id, { call: 'open_dispute', cents: 500 });
    const words = async () => (await phone.said('words')).filter((w) => w.ride === id);
    for (let i = 0; i < 60 && (await words()).length === 0; i++) await phone.pass(1);
    const [said] = await words();
    await phone.act(id, { call: 'concede' });
    expect((await phone.ride(id)).state).toBe('settled');
    expect((await words())[0]).toEqual(said);
  });
});
