import { clockMs, quoteFare, refundFor, signWordFor } from '@blockassist/core';
import type { RideEvent } from '@blockassist/core';
import { reviewCase, storyRoute, type StoryRoute } from '../../app/src/adapters/sim/cases';
import { STORIES, type Story } from '../../app/src/adapters/sim/cases.data';
import { CAST_DRIVERS } from '../../app/src/adapters/sim/cast';
import type { Chance } from '../../app/src/adapters/sim/chance';
import type { Roads } from '../../app/src/adapters/sim/trips';
import { roughTime } from '../../app/src/adapters/sim/words';
import { NO_NEEDS, type Entry } from '../../app/src/adapters/sim/world';
import type { Places } from '../../app/src/ports';
import type { CaseFile, Trip } from '../protocol';
import { ids, sdk, type Keypair } from './solana';

// Practice problems: the invented stories of practice mode, but each one is a ride that is really booked, driven, paid for
// and disputed on the chain, by two played people. Only the story is made up; the neighbors are drawn like for any ride.

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** One driver asks for nothing back in his story. The program needs an amount, so that one stays in practice mode. */
export const TOLD = STORIES.filter((s) => s.asks !== null && s.asks > 0);

/** The longest time from a booking in a story to the report. */
export const longestStory = (told: number): number => told + 150 * MINUTE;

export interface Tale {
  story: Story;
  way: StoryRoute;
  trip: Trip;
  rideId: Uint8Array;
  rider: Keypair;
  driver: Keypair;
  /** Milliseconds from the report, in order: the booking (null), the ride before it, and after it what both had to say. */
  events: [from: number, event: RideEvent | null][];
}

/** Everything about a story but when it happens. `told`: at most this long after the ride somebody complains. */
export async function tell(story: Story, told: number, people: { rider: Keypair; driver: Keypair }, from: { places: Places; roads: Roads; chance: Chance }): Promise<Tale> {
  const { chance } = from;
  const { rider, driver } = people;
  const rideId = chance.bytes();
  const ride = sdk.ridePda(ids, rider.publicKey, rideId).toBase58();
  const way = await storyRoute(story, from.places, from.roads, ride);
  const { meters, seconds } = way.route;
  const fare = quoteFare({ id: ride, meters, seconds }).totalCents;
  const pickupMinutes = 7;
  const trip: Trip = {
    ride, salt: Buffer.from(chance.bytes()).toString('base64'), route: way.route, approach: { ...way.route, points: [] },
    terms: { fareCents: fare, driver: driver.publicKey.toBase58(), rider: rider.publicKey.toBase58(), pickup: way.pickup, dropoff: way.dropoff, meters, seconds, needs: NO_NEEDS, pickupMinutes },
  };

  const minutes = (low: number, high: number): number => chance.between(low * 60, high * 60) * SECOND;
  const ended = -minutes(20, told / MINUTE);
  const started = ended - Math.round(way.actual.seconds) * SECOND;
  const arrived = started - 2 * MINUTE;
  const accepted = arrived - (pickupMinutes + (story.lateBy ?? 0)) * MINUTE;
  const answered = minutes(10, 60);
  const cast = CAST_DRIVERS[0]!;
  const words = (who: 'rider' | 'driver'): string | null => story[who]?.en ?? null;
  const other = story.by === 'rider' ? 'driver' : 'rider';
  const { roomyTrunk: _, helpsToDoor: __, car, ...person } = cast;

  const events: Tale['events'] = [
    [accepted - 5 * SECOND, null],
    [accepted, {
      type: 'driver_accepts', by: 'driver', signWord: signWordFor(ride), promisedPickupAt: 0, // set when it happens
      driver: { ...person, id: driver.publicKey.toBase58(), car: { ...car, colorName: car.colorName.en } },
    }],
    [arrived, { type: 'driver_arrives', by: 'driver' }],
    [started, { type: 'pin_tried', by: 'driver', matches: true }],
    [ended, { type: 'end', by: 'driver', metersFromDropoff: story.shortBy ?? 15 }],
    [0, { type: 'report', by: story.by, kind: story.kind, askedCents: refundFor(fare, story.asks!), statement: words(story.by) }],
  ];
  if (words(other)) events.push([answered, { type: 'statement', by: other, text: words(other)! }]);
  if (story.offers !== null) events.push([answered, { type: 'offer', by: 'driver', refundCents: Math.round(refundFor(fare, story.offers) / 50) * 50 }]);
  return { story, way, trip, rideId, rider, driver, events };
}

/** What a neighbor may read. The same as in practice mode, in both languages. */
export function caseFile(entry: Entry, screenOffset: number): CaseFile {
  const [en, es] = [reviewCase(entry, '', 'en'), reviewCase(entry, '', 'es')];
  const said = (who: 'rider' | 'driver') => (en.statements[who] === null ? null : { en: en.statements[who], es: es.statements[who] ?? en.statements[who] });
  const at = entry.ride.startedAt! + screenOffset;
  return {
    kind: entry.ride.problem!.kind, when: { en: roughTime(at, 'en'), es: roughTime(at, 'es') },
    planned: en.planned, actual: en.actual, pickupLateMinutes: en.pickupLateMinutes, sketch: en.sketch, plannedSketch: en.plannedSketch,
    askedCents: en.askedCents!, statements: { rider: said('rider'), driver: said('driver') },
  };
}

/** The first draw is due a day and an hour after the report. After the second time a panel could no longer finish. */
export const drawTimes = (reportedAt: number): { first: number; last: number } => {
  const panel = clockMs('panelSeating') + clockMs('panelVoting') + clockMs('panelOpening');
  return { first: reportedAt + Number(sdk.FIRST_DRAW_AFTER_SECS) * SECOND, last: reportedAt + clockMs('disputeDeadline') - 60 * MINUTE - panel };
};
