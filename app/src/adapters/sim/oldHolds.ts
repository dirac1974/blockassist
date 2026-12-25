import { RULES, clockMs } from '@blockassist/core';
import type { EpochMs, Problem, Ride, RideState, Role } from '@blockassist/core';

// Until RIDE-014 a safety report put the fare on hold, with no end. No hold goes on, and nobody loses the time to ask for
// money back because of it: every clock that stood still starts again from now.

interface Held { from: RideState; at: EpochMs } // missing in the oldest ones
type Old = Omit<Ride, 'state' | 'problem'> & { state: RideState | 'safety_hold'; problem: Problem | null; held?: Held | null };

export function takeOffHold(saved: Ride, now: EpochMs): Ride {
  const { held, ...rest } = saved as Old;
  const ride = rest as Ride;
  if (rest.state !== 'safety_hold') return ride;
  const problem = ride.problem!; // the report itself was kept there
  const at = held?.at ?? problem.reportedAt;
  // Nobody got in. The clock calls the ride off at once, by the ordinary rule, and the whole fare goes back.
  if (ride.startedAt === null) return { ...ride, state: ride.arrivedAt === null ? 'on_the_way' : 'arrived', problem: null, stateDeadlineAt: now };
  if (held?.from === 'in_trip' && ride.endedAt === null) return { ...ride, state: 'in_trip', problem: null };
  if (problem.askedCents !== null) return goOnWith(ride, problem, at, now);
  const endedBy = ride.endedBy ?? 'timeout';
  const stateDeadlineAt = now + clockMs(endedBy === 'person' ? 'payoutAfterEndedByPerson' : 'payoutAfterEndedByTimeout');
  return { ...ride, state: 'ended', endedAt: ride.endedAt ?? at, endedBy, problem: wordsBefore(problem, stateDeadlineAt), stateDeadlineAt };
}

/** The report took the place of what the problem was about and of who had it. Those are gone; words and amounts are not. */
const unknownKind = { kind: 'something_else', panel: null } as const;

/** The two had asked for money already. The time since then is left out, so every wait is as long as it still was. */
function goOnWith(ride: Ride, problem: Problem, heldAt: EpochMs, now: EpochMs): Ride {
  const reportedAt = problem.deadlineAt - clockMs('disputeDeadline');
  const gone = heldAt - reportedAt;
  const agreeing = gone < clockMs('agreeWindow');
  // Neighbors who were drawn have been let go. If their draw is past, the next one is now.
  const from = now - Math.min(gone, RULES.panel.firstDrawAfter * 1000);
  const later = <T extends EpochMs | null>(at: T): T => (at === null ? at : Math.min(now, at + from - reportedAt)) as T;
  const spoke = (role: Role) => problem.statementAt[role] === reportedAt || problem.offers.some((o) => o.by === role && o.at === reportedAt);
  return {
    ...ride, state: 'agreeing', stateDeadlineAt: agreeing ? from + clockMs('agreeWindow') : now,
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
