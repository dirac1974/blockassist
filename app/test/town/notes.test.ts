import { readFileSync } from 'node:fs';
import { clockMs } from '@blockassist/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TownServices } from '../../src/adapters/town';
import { TOWN_KEY } from '../../src/adapters/town/engine';
import { createLink } from '../../src/adapters/town/link';
import { chainRide } from '../../src/adapters/town/view';
import type { World } from '../../src/adapters/town/world';
import { memoryStorage } from '../sim/helpers';
import { createFakeTown, type FakeTown } from './fakeTown';
import { begun, book, openPhone, until, type Phone } from './phone';

// With the programs, a note is this phone's own business: the town is told nothing, and the ride stays what the chain says.

let town: FakeTown;
let storage: ReturnType<typeof memoryStorage>;
const open: TownServices[] = [];
const keep = (s: TownServices): TownServices => { open.push(s); return s; };
const phone = (): Phone => ({ link: createLink('http://localhost:8230/town', town.fetch), storage });
const saved = (): World => JSON.parse(storage.data.get(TOWN_KEY)!) as World;

beforeEach(() => { town = createFakeTown(); storage = memoryStorage(); });
afterEach(() => { for (const s of open.splice(0)) s.stop(); });

async function riding() {
  const s = keep(await begun(phone()));
  const { id } = await book(s);
  town.move(id, 'on_the_way', town.driver, { acceptedAt: 1_800_000_010 });
  await until(() => s.network.ride(id)!.state === 'on_the_way');
  return { s, id };
}
const others = () => town.asked.filter((a) => a.call !== 'news').length;

describe('a note with the town', () => {
  it('is told to nobody, and nothing about the ride or the money is different', async () => {
    const { s, id } = await riding();
    const quiet = async () => { for (let n = -1; n !== others();) { n = others(); await new Promise((done) => { setTimeout(done, 150); }); } };
    await quiet();
    const seen = () => JSON.stringify([s.network.ride(id), s.money.free(), s.money.held(), s.money.lines()]);
    const [before, told] = [seen(), others()];
    await s.notes.keep(id);
    await quiet();
    expect(others()).toBe(told);
    expect(seen()).toBe(before);
    await s.saved();
    expect(saved().notes).toMatchObject([{ side: 'rider', driver: s.network.ride(id)!.driver!.firstName }]);
  });

  it('stays when there is another town, with the rides gone', async () => {
    const { s, id } = await riding();
    await s.notes.keep(id);
    await s.saved();
    s.stop();
    town = createFakeTown(78);
    const again = keep(await openPhone(phone()));
    await until(() => again.town.trouble() === 'restarted');
    again.town.startAgain();
    await until(() => again.network.myRides('rider').length === 0);
    expect(again.notes.list()).toHaveLength(1);
  });
});

describe('a fare that an earlier version put on hold in this app', () => {
  // Saved by the app as it was before RIDE-014. The programs never knew of a hold.
  const before = JSON.parse(readFileSync(new URL('./fixtures/before-note.json', import.meta.url), 'utf8')) as Record<'rider' | 'driver', World>;
  const start = async (world: World) => {
    storage.data.set(TOWN_KEY, JSON.stringify(world));
    return keep(await openPhone(phone()));
  };

  it('is what the chain says, with its time until the payment', async () => {
    const s = await start(before.rider);
    const [entry] = before.rider.entries;
    const ride = s.network.ride(entry!.id)!;
    expect(ride).toMatchObject({ state: 'ended', problem: null, settlement: null });
    const { endedAt } = chainRide(entry!)!;
    expect(ride.stateDeadlineAt! - ride.endedAt!).toBe(clockMs('payoutAfterEndedByPerson'));
    expect(ride.endedAt).toBe(endedAt! * 1000 + before.rider.town!.screenOffset);
    await s.saved();
    expect(storage.data.get(TOWN_KEY)).not.toMatch(/unsafeAt|unsafeFrom|endedHere/);
    expect(saved().notes).toEqual([]);
  });

  it('is a trip that goes on, for a driver who had ended it only in the app, and still names nobody', async () => {
    const s = await start(before.driver);
    const [entry] = before.driver.entries;
    expect(s.network.ride(entry!.id)).toMatchObject({ state: 'in_trip', rider: { firstName: '' } });
    expect(s.network.activeRide('driver')?.id).toBe(entry!.id);
  });
});
