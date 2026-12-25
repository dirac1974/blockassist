import { afterEach, describe, expect, it } from 'vitest';
import { offline } from './beacons';
import { openPhone, type Phone } from './phone';

const DAY = 24 * 3600;
let phone: Phone;
afterEach(() => phone?.close());

async function dispute(cents: number, script = {}): Promise<{ id: string; fare: number; driver: string }> {
  phone = await openPhone(script, 7, false, { beacons: offline }); // neighbors: panel.test.ts
  const id = await phone.takeRide();
  await phone.tell(id, { what: 'problem', kind: 'very_late', askedCents: cents, words: 'I missed my appointment.' });
  expect((await phone.ride(id)).state).toBe('ended'); // told only, not on the chain
  expect(await phone.act(id, { call: 'open_dispute', cents })).toEqual({ sent: 'done' });
  const { fareCents, driver, state } = await phone.ride(id);
  expect(state).toBe('agreeing');
  return { id, fare: fareCents, driver };
}

/** What everybody has in the end: the person, the vault, the driver. */
const money = async (id: string, driver: string): Promise<number[]> => [await phone.cents(phone.me), await phone.cents(id), await phone.cents(driver)];

describe('problems', () => {
  it('the driver offers what was asked, and the person says yes', async () => {
    const { id, fare, driver } = await dispute(300, { answers: 'agree' });
    await phone.pass(17);
    expect((await phone.ride(id)).driverOfferCents).toBe(300);
    const [words] = await phone.said('words');
    expect(words?.what === 'words' && [words.words.en, words.words.es]).toEqual([expect.stringMatching(/\w/), expect.stringMatching(/\w/)]);
    expect(await phone.act(id, { call: 'accept_offer', cents: 200 })).toEqual({ sent: 'refused', program: phone.town && (await phone.town.accounts({ keys: [id] })).accounts[0]!.owner, error: 6007 });
    expect(await phone.act(id, { call: 'accept_offer', cents: 300 })).toEqual({ sent: 'done' });
    expect(await money(id, driver)).toEqual([100_00 - fare + 300, 0, fare - 300]);
    expect(await phone.settledBy(id)).toEqual([`agreement 300 ${fare - 300}`]);
  });

  it('they meet in the middle: a counter-offer, a new offer, and the driver says yes', async () => {
    const { id, fare, driver } = await dispute(500, { answers: 'counter' });
    await phone.pass(17);
    const first = (await phone.ride(id)).driverOfferCents!;
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(500);
    await phone.act(id, { call: 'make_offer', cents: 1 }); // less than the driver has offered himself
    await phone.pass(15);
    expect((await phone.ride(id)).state).toBe('settled');
    expect(await money(id, driver)).toEqual([100_00 - fare + 1, 0, fare - 1]);
  });

  it('the person gives in: the driver gets the whole fare', async () => {
    const { id, fare, driver } = await dispute(300, { answers: 'silent' });
    await phone.act(id, { call: 'concede' });
    expect(await money(id, driver)).toEqual([100_00 - fare, 0, fare]);
    expect(await phone.settledBy(id)).toEqual([`concession 0 ${fare}`]);
  });

  it('nobody agrees: after 7 days the rule decides, with the highest offer of the driver', async () => {
    const { id, fare, driver } = await dispute(500, { answers: 'counter' });
    await phone.pass(17);
    const { driverOfferCents: offer, disputedAt } = await phone.ride(id);
    expect(await phone.act(id, { call: 'ask_panel' })).toEqual({ sent: 'done' });
    await phone.pass(2);
    expect((await phone.ride(id)).state).toBe('panel');
    await phone.town.skip({ ride: id }); // to the draw, which cannot be made
    await phone.town.skip({ ride: id });
    const after = await phone.ride(id);
    expect([after.state, after.settledAt! - disputedAt!]).toEqual(['settled', 7 * DAY]);
    expect(await money(id, driver)).toEqual([100_00 - fare + offer!, 0, fare - offer!]);
    expect(await phone.settledBy(id)).toEqual([`fallback ${offer} ${fare - offer!}`]);
  });

  it('nobody does anything: 24 hours to agree, then the panel state, then the rule, and the driver keeps the fare', async () => {
    const { id, fare, driver } = await dispute(500, { answers: 'silent' });
    const { disputedAt } = await phone.ride(id);
    await phone.town.skip({ ride: id });
    expect((await phone.ride(id)).state).toBe('panel');
    await phone.pass(1);
    await phone.town.skip({ ride: id }); // to the draw
    await phone.town.skip({ ride: id });
    expect((await phone.ride(id)).settledAt! - disputedAt!).toBe(7 * DAY);
    expect(await money(id, driver)).toEqual([100_00 - fare, 0, fare]);
  });

  it('a note asks for nothing: the driver answers, and the fare is paid as always', async () => {
    phone = await openPhone();
    const id = await phone.takeRide();
    await phone.tell(id, { what: 'problem', kind: 'lost_item', askedCents: null, words: 'My umbrella.' });
    await phone.pass(17);
    expect(await phone.said('words')).toHaveLength(1);
    expect((await phone.ride(id)).state).toBe('ended');
    await phone.town.skip({ ride: id });
    expect((await phone.ride(id)).state).toBe('settled');
  });

  it('a safety report: from then on nothing is sent for this ride, by the town or for the phone', async () => {
    phone = await openPhone();
    const id = await phone.takeRide();
    await phone.tell(id, { what: 'unsafe' });
    const steps = (await phone.town.history({ ride: id })).length;
    await expect(phone.act(id, { call: 'confirm' })).rejects.toThrow('not_now');
    await phone.town.skip({ ride: id });
    await phone.pass(30);
    expect((await phone.ride(id)).state).toBe('ended');
    expect(await phone.town.history({ ride: id })).toHaveLength(steps);
    // The rest of the town goes on.
    const next = await phone.takeRide();
    expect((await phone.ride(next)).state).toBe('ended');
  });

  it('a safety report during the trip: the car drives to the end, and the chain hears nothing of it', async () => {
    phone = await openPhone();
    const id = await phone.takeRide('in_trip');
    await phone.tell(id, { what: 'unsafe' });
    const steps = (await phone.town.history({ ride: id })).length;
    while ((await phone.said('stopped')).length === 0) await phone.town.skip({ ride: id });
    await phone.pass(60);
    expect((await phone.ride(id)).state).toBe('in_trip');
    expect(await phone.town.history({ ride: id })).toHaveLength(steps);
  });

  it('the same thing told twice counts once', async () => {
    phone = await openPhone();
    const id = await phone.takeRide();
    const tell = { what: 'problem', kind: 'lost_item', askedCents: null, words: null } as const;
    expect(await phone.town.tell({ id: 'one', ride: id, tell })).toBeNull();
    expect(await phone.town.tell({ id: 'one', ride: id, tell })).toBeNull();
    await expect(phone.town.tell({ id: 'two', ride: id, tell })).rejects.toThrow('not_now');
  });
});
