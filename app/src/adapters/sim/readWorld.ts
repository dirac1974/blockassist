import { RULES } from '@blockassist/core';
import type { Place, ProblemKind, Ride, RideState, Settlement } from '@blockassist/core';
import type { MoneyLine } from '../../ports';
import { leaveUnclaimed } from './accounts';
import { freeCents, heldCents, linesFor } from './ledger';
import { onTrip, type Part, type Task, type World } from './world';

/**
 * Null for anything that is not a complete saved world of this version. It checks every field a screen or the rules
 * rely on: a ride that is let in half broken would break the same page again after every reload.
 */
export function readWorld(text: string | null): World | null {
  if (!text) return null;
  try {
    const world = JSON.parse(text) as World; // or anything else: what does not look like one throws, or is refused below
    const old = world.accounts === undefined;
    if (old) addAccounts(world);
    for (const part of partsOf(world)) addNewFields(part);
    if (!isWorld(world)) return null;
    for (const part of partsOf(world)) {
      if (part.me) part.me.id ??= 'me'; // accounts from before ids were given: their rides say 'me'
      part.quotes = part.quotes.filter((q) => q.needs); // prices from before they said for whom the driver was chosen
      // Cases saved while seats were still open, from when answering took the last one. New ones come at once.
      part.entries = part.entries.filter((e) => !(e.file && e.ride.problem?.panel?.phase === 'seating'));
    }
    if (old) leaveUnclaimed(world);
    return world;
  } catch {
    return null;
  }
}

const partsOf = (world: World): Part[] => [world, ...world.accounts.flatMap((a) => a.part ?? []), ...(world.unclaimed ? [world.unclaimed] : [])];

/** A world from before people signed in, and before there was money. */
function addAccounts(world: World): void {
  Object.assign(world, { accounts: [], signedIn: null, code: null, unclaimed: null, money: linesFor(world.entries, world.clock.at) });
}

/** Rides saved by an earlier version do not have the fields that were added later. Damaged ones are left for the checks. */
function addNewFields({ entries, desk }: Part): void {
  for (const { ride } of [...entries, ...(desk.offer ? [desk.offer] : [])]) {
    const { problem } = ride;
    if (problem) problem.statementAt ??= { rider: null, driver: null };
    // Nobody wrote down where an old hold began. From these two nothing goes on, just as it was then.
    if (ride.held === undefined) {
      ride.held = ride.state === 'safety_hold' && problem ? { from: ride.startedAt === null ? 'arrived' : 'ended', at: problem.reportedAt, by: problem.reportedBy } : null;
    }
  }
}

type Loose = Record<string, unknown>;
type Check = (x: unknown) => boolean;

const isObject = (x: unknown): x is Loose => typeof x === 'object' && x !== null && !Array.isArray(x);
const isTime = (x: unknown): x is number => typeof x === 'number' && x >= 0 && x < 8e15;
const isNumber: Check = (x) => Number.isFinite(x);
const isText = (x: unknown): x is string => typeof x === 'string';
const isYesNo: Check = (x) => typeof x === 'boolean';
const isRole: Check = (x) => x === 'rider' || x === 'driver';
const isOneOf = (all: object): Check => (x) => isText(x) && Object.hasOwn(all, x);
const isList = (x: unknown, each: Check): boolean => Array.isArray(x) && x.every(each);
const orNull = (check: Check): Check => (x) => x === null || check(x);
const orMissing = (check: Check): Check => (x) => x === undefined || check(x);
const has = (fields: Record<string, Check>): Check => (x) => isObject(x) && Object.entries(fields).every(([key, check]) => check(x[key]));

const KINDS: Record<Place['kind'], true> = { home: true, saved: true, medical: true, shop: true, airport: true, fun: true, food: true, worship: true, address: true, pin: true };
const PROBLEMS: Record<ProblemKind, true> = {
  wrong_charge: true, wrong_place: true, wrong_route: true, very_late: true, no_show: true, car_condition: true, behaviour: true,
  damage_or_mess: true, something_else: true, lost_item: true, unsafe: true,
};
const ENDINGS: Record<Settlement['how'], true> = { all_good: true, auto: true, agreed: true, conceded: true, panel: true, fallback: true, cancelled: true };
const TASKS: Record<Task['do'], true> = {
  accept: true, arrive: true, type_number: true, leave: true, end: true, read_number: true, give_up: true, all_good: true, complain: true,
  answer: true, answer_note: true, no_draw: true, seat: true, vote: true,
};

const isSpot: Check = (x) => Array.isArray(x) && x.length === 2 && x.every(isNumber);
const isPlace = has({ id: isText, name: isText, detail: isText, at: isSpot, kind: isOneOf(KINDS) });
const isRoute = has({ points: (x) => isList(x, isSpot), meters: isTime, seconds: isTime });
const isQuote = has({ id: isText, totalCents: isTime, meters: isTime, seconds: isTime, lines: (x) => isList(x, has({ kind: isText, cents: isNumber })) });
const isNeeds = has({ wheelchair: isYesNo, walker: isYesNo, doorHelp: isYesNo, serviceAnimal: isYesNo });
const person = { id: isText, firstName: isText, photo: orNull(isText), ridesCompleted: isTime, ridesAllGood: isTime };
const isDriver = has({ ...person, car: has({ colorName: isText, colorHex: isText, make: isText, model: isText, plate: isText, wheelchairReady: isYesNo }) });

const isVote: Check = (x) => x === 'cannot_tell' || isTime(x);
const isPanel = has({
  round: isTime, phase: isOneOf({ waiting: true, seating: true, voting: true, failed: true, closed: true }), phaseEndsAt: isTime,
  seats: (x) => isList(x, has({ reviewerId: isText, vote: orNull(isVote), reason: orNull(isText) })),
});
const isProblem = has({
  kind: isOneOf(PROBLEMS), reportedBy: isRole, reportedAt: isTime, askedCents: orNull(isTime), deadlineAt: isTime,
  statement: has({ rider: orNull(isText), driver: orNull(isText) }), statementAt: has({ rider: orNull(isTime), driver: orNull(isTime) }), suggestion: orNull(has({ ruleId: isText, refundCents: isTime })),
  offers: (x) => isList(x, has({ by: isRole, refundCents: isTime, at: isTime })), panel: orNull(isPanel),
});
const isSettlement = has({
  how: isOneOf(ENDINGS), refundBps: orNull(isTime), refundCents: isTime, driverCents: isTime, at: isTime,
  votes: orMissing((x) => isList(x, isVote)), concededBy: orMissing(isRole),
});

const isState: Check = (x) => RULES.states.includes(x as string);
const isHeld = has({ from: isState, at: isTime, by: isRole, alsoAt: orMissing(isTime) });

const rideFields = has({
  id: isText, state: isState, pickup: isPlace, dropoff: isPlace, route: isRoute, quote: isQuote, needs: isNeeds,
  rider: has(person), driver: orNull(isDriver), signWord: orNull(isText), promisedPickupAt: orNull(isTime), bookedAt: isTime,
  acceptedAt: orNull(isTime), arrivedAt: orNull(isTime), startedAt: orNull(isTime), endedAt: orNull(isTime), endedBy: orNull(isOneOf({ person: true, timeout: true })), endedMetersFromDropoff: orNull(isTime),
  pinAttempts: isTime, problem: orNull(isProblem), held: orNull(isHeld), settlement: orNull(isSettlement), stateDeadlineAt: orNull(isTime),
  cancelledBy: orNull((x) => isRole(x) || x === 'clock'),
});

const ACCEPTED = ['driver', 'signWord', 'promisedPickupAt', 'acceptedAt'];
const ENDED = [...ACCEPTED, 'arrivedAt', 'startedAt', 'endedAt'];
/** What cannot be missing any more once a ride is in this state. */
const NEEDED: Record<RideState, string[]> = {
  searching: ['stateDeadlineAt'],
  on_the_way: [...ACCEPTED, 'stateDeadlineAt'],
  arrived: [...ACCEPTED, 'arrivedAt', 'stateDeadlineAt'],
  in_trip: [...ACCEPTED, 'arrivedAt', 'startedAt', 'stateDeadlineAt'],
  ended: [...ENDED, 'stateDeadlineAt'],
  agreeing: [...ENDED, 'problem', 'stateDeadlineAt'],
  panel: [...ENDED, 'problem', 'stateDeadlineAt'],
  safety_hold: [...ACCEPTED, 'problem', 'held'],
  settled: [...ENDED, 'settlement'],
  cancelled: ['settlement'],
};

const isRide: Check = (x) => rideFields(x) && isObject(x) && NEEDED[x.state as RideState].every((field) => x[field] !== null)
  && (x.state === 'safety_hold') === (x.held !== null) && (x.stateDeadlineAt !== null || !onTrip(x as unknown as Ride))
  && (x.state !== 'panel' || (x.problem as Loose).panel !== null);

const isSketch: Check = (x) => isList(x, has({ x: isNumber, y: isNumber }));
const entryFields = has({
  side: (x) => isRole(x) || x === 'reviewer', ride: isRide, number: isText, driver: orNull(isDriver), approach: isRoute, pickupMinutes: isTime,
  leg: orNull(has({ startAt: isTime, driveMs: isTime, holdShare: isNumber, holdMs: isTime, stopShare: isNumber })),
  tasks: (x) => isList(x, has({ at: isTime, do: isOneOf(TASKS) })), invited: (x) => isList(x, isText), accepted: (x) => isList(x, isText), answers: isTime,
  claims: orMissing((x) => isList(x, has({ id: isText, round: isTime, seated: isYesNo }))),
  file: orNull(has({ story: isText, sketch: isSketch, plannedSketch: orMissing(isSketch), actual: has({ meters: isTime, seconds: isTime }), mine: isText })),
});
const isEntry: Check = (x) => entryFields(x) && isObject(x) && (x.side === 'reviewer') === (x.file !== null);

const isProfile = has({
  id: orMissing(isText), firstName: isText, savedPlaces: (x) => isList(x, isPlace), needs: isNeeds, mode: isRole,
  people: (x) => isList(x, has({ name: isText, phone: isText })),
});

const LINES: Record<MoneyLine['kind'], true> = { added: true, held: true, returned: true, fare_paid: true, fare_earned: true };
const isLines: Check = (x) => isList(x, has({ id: isText, at: isTime, kind: isOneOf(LINES), cents: (c) => Number.isSafeInteger(c) && isTime(c), rideId: orNull(isText) }));
const isMoney: Check = (x) => isLines(x) && freeCents(x as MoneyLine[]) >= 0 && heldCents(x as MoneyLine[]) >= 0;

const partFields: Record<string, Check> = {
  clock: has({ at: isTime, realAt: isTime, speed: (x) => [1, 10, 60].includes(x as number) }),
  serial: isTime,
  nextTrip: isOneOf({ smooth: true, short: true, late: true, no_driver: true }),
  me: orNull(isProfile),
  quotes: (x) => isList(x, has({ needs: orMissing(isNeeds), quote: isQuote, route: isRoute, approach: isRoute, pickup: isPlace, dropoff: isPlace, driver: orNull(isDriver), pickupMinutes: isTime })),
  entries: (x) => isList(x, isEntry),
  desk: has({ at: isSpot, offer: orNull(isEntry), offerEndsAt: orNull(isTime), offerAt: orNull(isTime) }),
  cases: has({ nextAt: orNull(isTime), told: (x) => isList(x, isText), creditCents: isTime }),
  resolved: (x) => isList(x, has({ how: isText, hours: isNumber, bps: isNumber })),
  money: isMoney,
};

const worldFields = has({
  version: (x) => x === 1,
  stamp: has({ revision: isTime, by: isText, life: isText }),
  ...partFields,
  accounts: (x) => isList(x, has({ id: isText, contact: isText, known: isText, address: isText, part: orNull(has(partFields)) })),
  signedIn: orNull(isText),
  code: orNull(has({ contact: has({ kind: isOneOf({ phone: true, email: true }), value: isText }), code: isText, sentAt: isTime, triesLeft: isTime })),
  unclaimed: orNull(has(partFields)),
});

/** What belongs to somebody is in one place: in the world while they are signed in, else in their account. */
const isInPlace = ({ accounts, signedIn }: World): boolean =>
  accounts.every((a) => (a.part === null) === (a.id === signedIn)) && (signedIn === null || accounts.some((a) => a.id === signedIn));

const isWorld = (x: unknown): x is World => worldFields(x) && isInPlace(x as World);
