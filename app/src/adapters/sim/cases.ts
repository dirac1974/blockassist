import { RULES, clockMs, panelTimes, refundFor, signWordFor, step } from '@blockassist/core';
import type { LngLat, Place, Ride, RideEvent, RouteInfo } from '@blockassist/core';
import { RideError, type Places, type ReviewCase } from '../../ports';
import type { Lang } from '../../i18n/dictionary';
import { lengthMeters, positionAlong } from '../geo/geometry';
import { PRACTICE_HOME } from '../geo/places.data';
import { sketchRoutes } from '../geo/sketch';
import { CAST_DRIVERS, chooseDriver } from './cast';
import { STORIES, type Story } from './cases.data';
import { drawNeighbors, releaseClaims } from './panels';
import type { Sim } from './sim';
import { caseEntry, type Roads } from './trips';
import { roughTime } from './words';
import { NO_NEEDS, myId, type CaseFile, type Entry, type World } from './world';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const METERS_PER_MILE = 1609.344;

export const isWaiting = (e: Entry): boolean => e.file?.mine === 'invited';
/** The same limit as in real panels: nobody has more than this many cases at once. */
export const MOST_OPEN = RULES.panel.maxOpenSeats;
/** The app looks for another case only while fewer than this many wait for an answer: a short list, not six at once. */
export const UNANSWERED = 2;
export const openCases = (world: World): Entry[] => world.entries.filter((e) => e.file && e.file.mine !== 'gone' && e.ride.state === 'panel');

/** The story not told for the longest time. */
export function nextStory(world: World): Story {
  const { told } = world.cases;
  return STORIES.find((s) => !told.includes(s.id)) ?? STORIES.reduce((a, b) => (told.lastIndexOf(a.id) <= told.lastIndexOf(b.id) ? a : b));
}

export interface StoryRoute { pickup: Place; dropoff: Place; route: RouteInfo; actual: CaseFile['actual']; sketch: CaseFile['sketch']; plannedSketch: CaseFile['sketch'] }

/** Works out what was planned and what was driven, and keeps only a drawing nobody can place on a map. */
export async function storyRoute(story: Story, places: Places, roads: Roads, seed: string): Promise<StoryRoute> {
  const known = [PRACTICE_HOME, ...places.suggestions()];
  const find = (id: string): Place => known.find((p) => p.id === id) ?? known[0]!;
  const pickup = find(story.from);
  const dropoff = find(story.to);
  const route = await roads.between(pickup.at, dropoff.at);
  let driven: { points: readonly LngLat[]; meters: number; seconds: number } = route;
  if (story.via) {
    const middle = find(story.via).at;
    const [a, b] = await Promise.all([roads.between(pickup.at, middle), roads.between(middle, dropoff.at)]);
    driven = { points: [...a.points, ...b.points], meters: a.meters + b.meters, seconds: a.seconds + b.seconds };
  }
  const share = 1 - Math.min(0.5, (story.shortBy ?? 0) / driven.meters);
  const [sketch, plannedSketch] = sketchRoutes([share < 1 ? cutAfter(driven.points, share) : driven.points, route.points], seed);
  return {
    pickup, dropoff, route, sketch: sketch!, plannedSketch: plannedSketch!,
    actual: { meters: Math.round(driven.meters * share), seconds: Math.round(driven.seconds * share) + (story.slowBy ?? 0) * 60 },
  };
}

function cutAfter(points: readonly LngLat[], share: number): LngLat[] {
  const end = lengthMeters(points) * share;
  const kept: LngLat[] = [];
  let walked = 0;
  for (const [i, p] of points.entries()) {
    if (i > 0) walked += lengthMeters([points[i - 1]!, p]);
    if (walked >= end) break;
    kept.push(p);
  }
  return [...kept, positionAlong(points, share)!.at];
}

/** From the report until the neighbors who said yes get their seats. */
const UNTIL_SEATED = panelTimes(0).firstDraw + clockMs('panelSeating');

/**
 * A finished practice ride between two invented people, taken through the real rules up to the moment five neighbors
 * have their seats. One of the five is the person holding the phone, as if they had been drawn and had said yes. The
 * others answer once this person has, or before the time is up. Null if the rules find too few neighbors.
 */
export function openCase(sim: Sim, story: Story, trip: StoryRoute): Entry | null {
  const now = sim.time();
  const { chance } = sim;
  const driver = chooseDriver(CAST_DRIVERS, NO_NEEDS, null, 'en', chance)!;
  const minutes = (from: number, to: number) => chance.between(from, to) * MINUTE;
  const told = minutes(20, 90);
  const answered = minutes(10, 60);
  const wait = 6 * MINUTE + (story.lateBy ?? 0) * MINUTE;
  const drive = trip.actual.seconds * SECOND;
  const reportedAt = now - UNTIL_SEATED;
  const endedAt = reportedAt - told;
  const startedAt = endedAt - drive;
  const arrivedAt = startedAt - 2 * MINUTE;
  const acceptedAt = arrivedAt - wait;

  const entry = caseEntry(sim.world(), chance, { ...trip, driver, bookedAt: acceptedAt - 5 * SECOND });
  const fare = entry.ride.quote.totalCents;
  const problemEvents: [number, RideEvent][] = [
    [reportedAt, {
      type: 'report', by: story.by, kind: story.kind, statement: story[story.by]?.en ?? null,
      askedCents: story.asks === null ? null : refundFor(fare, story.asks),
    }],
  ];
  const other = story.by === 'rider' ? 'driver' : 'rider';
  if (story[other]) problemEvents.push([reportedAt + answered, { type: 'statement', by: other, text: story[other].en }]);
  // `offers` is a share of the fare in stories; an offer is an amount of money, so round it like a person would.
  if (story.offers !== null) problemEvents.push([reportedAt + answered, { type: 'offer', by: 'driver', refundCents: Math.round(refundFor(fare, story.offers) / 50) * 50 }]);

  const events: [number, RideEvent][] = [
    [acceptedAt, { type: 'driver_accepts', by: 'driver', driver, signWord: signWordFor(entry.ride.id), promisedPickupAt: acceptedAt + 6 * MINUTE }],
    [arrivedAt, { type: 'driver_arrives', by: 'driver' }],
    [startedAt, { type: 'pin_tried', by: 'driver', matches: true }],
    [endedAt, { type: 'end', by: 'driver', metersFromDropoff: story.shortBy ?? 15 }],
    ...problemEvents,
    [now - clockMs('panelSeating'), { type: 'tick' }], // the draw
  ];
  entry.ride = events.reduce((ride, [at, event]) => follow(ride, event, Math.round(at)), entry.ride);
  entry.file = { story: story.id, sketch: trip.sketch, plannedSketch: trip.plannedSketch, actual: trip.actual, mine: 'invited' };
  if (!drawNeighbors(sim, entry)) return null;
  const neighbors = entry.accepted.slice(0, RULES.panel.seats - 1).map((reviewerId) => ({ reviewerId, simulated: true }));
  if (neighbors.length < RULES.panel.quorum) return null;
  const seats = [{ reviewerId: myId(sim.world()), simulated: false }, ...neighbors];
  entry.ride = follow(follow(entry.ride, { type: 'panel_seated', seats }, now - MINUTE), { type: 'tick' }, now);
  releaseClaims(entry);
  const { phaseEndsAt } = entry.ride.problem!.panel!;
  entry.tasks = neighbors.map(({ reviewerId }) => ({ at: phaseEndsAt - minutes(1, 6 * 60), do: 'vote', neighbor: reviewerId }));
  return entry;
}

function follow(ride: Ride, event: RideEvent, at: number): Ride {
  const result = step(ride, event, at);
  if (!result.ok) throw new RideError(result.error);
  return result.ride;
}

const miles = (meters: number): number => Math.round((meters / METERS_PER_MILE) * 10) / 10;
const minutesOf = (seconds: number): number => Math.max(1, Math.round(seconds / 60));

function lateMinutes({ arrivedAt, promisedPickupAt }: Ride): number | null {
  return arrivedAt === null || promisedPickupAt === null ? null : Math.max(0, Math.round((arrivedAt - promisedPickupAt) / MINUTE));
}

export function reviewCase(entry: Entry, me: string, lang: Lang): ReviewCase {
  const { ride, file } = entry;
  const problem = ride.problem!;
  const story = STORIES.find((s) => s.id === file!.story);
  const offers = problem.offers.filter((o) => o.by === 'driver');
  return {
    id: ride.id,
    kind: problem.kind,
    fareCents: ride.quote.totalCents,
    when: roughTime(ride.startedAt!, lang),
    planned: { miles: miles(ride.quote.meters), minutes: minutesOf(ride.quote.seconds) },
    actual: { miles: miles(file!.actual.meters), minutes: minutesOf(file!.actual.seconds) },
    pickupLateMinutes: lateMinutes(ride),
    sketch: file!.sketch,
    plannedSketch: file!.plannedSketch ?? [],
    statements: {
      rider: story?.rider?.[lang] ?? problem.statement.rider,
      driver: story?.driver?.[lang] ?? problem.statement.driver,
    },
    askedCents: problem.askedCents,
    offeredCents: offers.at(-1)?.refundCents ?? null,
    closesAt: ride.settlement?.at ?? problem.panel!.phaseEndsAt,
    seat: 'seated',
    phoneMustSend: false,
    myVote: problem.panel!.seats.find((s) => s.reviewerId === me)?.vote ?? null,
    result: ride.settlement ? { how: ride.settlement.how as 'panel', gaveIn: ride.settlement.concededBy ?? null, refundCents: ride.settlement.refundCents, votes: ride.settlement.votes ?? [] } : null,
  };
}
