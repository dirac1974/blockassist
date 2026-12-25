import { RULES, clockMs } from '@blockassist/core';
import type { EpochMs, Problem, Ride, RideState, Role } from '@blockassist/core';
import { metersLeft } from './travel';
import type { Entry, Part } from './world';

// Until RIDE-014 a safety report put the fare on hold, with no end. No hold goes on, and nobody loses the time to ask for
// money back because of it: every clock that stood still starts again when this person opens the app in practice mode.

interface Held { from: RideState; at: EpochMs } // missing in the oldest ones
type Old = Omit<Ride, 'state' | 'problem'> & { state: RideState | 'safety_hold'; problem: Problem | null; held?: Held | null };

export const isHeld = ({ state }: Ride): boolean => (state as Old['state']) === 'safety_hold';

/** For whoever is here now. Until then their holds stay in the saved data as they are. */
export function takeOffHolds({ entries, desk }: Part, now: EpochMs): Pick<Part, 'entries' | 'desk'> {
  return { entries: entries.map((e) => takeOffHold(e, now)), desk: { ...desk, offer: desk.offer && takeOffHold(desk.offer, now) } };
}

/** What a ride is for somebody who comes at `now`. */
export function takeOffHold(entry: Entry, now: EpochMs): Entry {
  const { held, ...ride } = entry.ride as Old;
  if (!isHeld(entry.ride)) return { ...entry, ride: ride as Ride };
  return held?.from === 'in_trip' && ride.endedAt === null ? tripGoesOn(entry, ride as Ride, now) : { ...entry, ride: fromNow(ride as Ride, held ?? null, now) };
}

const CURB = { between: (least: number): number => least };

/** The car did not stop for the report. If the trip is over by now, its end is where it was, but the payment waits from now. */
function tripGoesOn(entry: Entry, held: Ride, now: EpochMs): Entry {
  const ride: Ride = { ...held, state: 'in_trip', problem: null };
  const arrives = entry.tasks.find((task) => task.do === 'end')?.at ?? Infinity;
  const endedAt = Math.min(arrives, ride.stateDeadlineAt!);
  if (endedAt > now) return { ...entry, ride };
  const endedBy = arrives === endedAt ? 'person' : 'timeout';
  const endedMetersFromDropoff = endedBy === 'person' ? metersLeft({ ...entry, ride }, endedAt, CURB) : null;
  return { ...entry, leg: null, tasks: [], ride: { ...ride, state: 'ended', endedAt, endedBy, endedMetersFromDropoff, stateDeadlineAt: now + payoutAfter(endedBy) } };
}

const payoutAfter = (endedBy: 'person' | 'timeout'): number => clockMs(endedBy === 'person' ? 'payoutAfterEndedByPerson' : 'payoutAfterEndedByTimeout');

function fromNow(ride: Ride, held: Held | null, now: EpochMs): Ride {
  const problem = ride.problem!; // the report itself was kept there
  const at = held?.at ?? problem.reportedAt;
  // Nobody got in. The clock calls the ride off at once, by the ordinary rule, and the whole fare goes back.
  if (ride.startedAt === null) return { ...ride, state: ride.arrivedAt === null ? 'on_the_way' : 'arrived', problem: null, stateDeadlineAt: now };
  if (problem.askedCents !== null) return goOnWith(ride, problem, at, now);
  const endedBy = ride.endedBy ?? 'timeout';
  const stateDeadlineAt = now + payoutAfter(endedBy);
  return { ...ride, state: 'ended', endedAt: ride.endedAt ?? at, endedBy, problem: wordsBefore(problem, stateDeadlineAt), stateDeadlineAt };
}

/** The report took the place of what the problem was about and of who had it. Those are gone; words and amounts are not. */
const unknownKind = { kind: 'something_else', panel: null } as const;

/** The two had asked for money already. The time since then is left out, so every wait is as long as it still was. */
function goOnWith(ride: Ride, problem: Problem, heldAt: EpochMs, now: EpochMs): Ride {
  const reportedAt = problem.deadlineAt - clockMs('disputeDeadline');
  const gone = heldAt - reportedAt;
  // Neighbors who were drawn have been let go. If their draw is past, the next one is now.
  const from = now - Math.min(gone, RULES.panel.firstDrawAfter * 1000);
  const later = <T extends EpochMs | null>(at: T): T => (at === null ? at : Math.min(now, at + from - reportedAt)) as T;
  const spoke = (role: Role) => problem.statementAt[role] === reportedAt || problem.offers.some((o) => o.by === role && o.at === reportedAt);
  return {
    ...ride, state: 'agreeing', stateDeadlineAt: from + clockMs('agreeWindow'),
    problem: {
      ...problem, ...unknownKind, reportedAt: from, reportedBy: spoke('driver') ? 'driver' : 'rider', deadlineAt: now + problem.deadlineAt - heldAt,
      statementAt: { rider: later(problem.statementAt.rider), driver: later(problem.statementAt.driver) },
      offers: problem.offers.map((o) => ({ ...o, at: later(o.at) })),
    },
  };
}

/** Words without an amount, such as about something left in the car. */
function wordsBefore(problem: Problem, deadlineAt: EpochMs): Problem | null {
  const { statement, statementAt } = problem;
  const [first] = (['rider', 'driver'] as const).filter((role) => statement[role] !== null).sort((a, b) => (statementAt[a] ?? 0) - (statementAt[b] ?? 0));
  return first ? { ...problem, ...unknownKind, reportedBy: first, reportedAt: statementAt[first] ?? problem.reportedAt, deadlineAt } : null;
}
