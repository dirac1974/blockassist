import { RULES, clockMs, signWordFor, suggestRefund } from '@blockassist/core';
import type { Panel, Problem, Ride, RideState, Role, Settlement } from '@blockassist/core';
import type { Drive } from '../../../../town/protocol';
import type { Lang } from '../../i18n/dictionary';
import { NotGenuine, decodeRide, type ChainRide } from './chain/accounts';
import { fromBase64 } from './chain/bytes';
import { RIDES } from './chain/programs';
import { decided, panelView, votesOf } from './panels';
import { driverIn, type Announced, type Entry } from './world';

// A ride for the screens. State, times, fare, offers and what is due come from the account; the program's
// announcements say who did it; only words, names and places come from the phones.

/** Null until it is booked. The bytes were checked when they were read; damaged ones throw here. */
export const chainRide = ({ account }: { account: Entry['account'] }): ChainRide | null => (account === null ? null : decodeRide({ owner: RIDES, data: fromBase64(account) }));

const other = (side: Role): Role => (side === 'rider' ? 'driver' : 'rider');
const SECOND = 1000;

export interface Eyes { offset: number; lang: Lang; now: number } // now: chain time. offset: from there to the time on the screen

export function rideView(entry: Entry, eyes: Eyes): Ride | null {
  const chain = chainRide(entry);
  if (!chain) return null;
  const { offset, lang, now } = eyes;
  const time = (seconds: number | null): number | null => (seconds === null ? null : seconds * SECOND + offset);
  const { terms } = entry;
  const stoppedHere = entry.endedHere !== null;
  const panel = chain.disputedAt === null ? null : onScreen(panelView(chain, entry, now, ''), offset);
  const ride: Ride = {
    id: entry.id,
    state: chain.state === 'booked' ? 'searching' : chain.state,
    pickup: terms.pickup, dropoff: terms.dropoff, route: entry.route, quote: entry.quote, needs: terms.needs, rider: entry.rider,
    driver: chain.acceptedAt === null ? null : driverIn(lang, entry.driver),
    signWord: chain.acceptedAt === null ? null : signWordFor(entry.id),
    promisedPickupAt: chain.acceptedAt === null ? null : time(chain.acceptedAt)! + terms.pickupMinutes * 60 * SECOND,
    bookedAt: time(chain.bookedAt)!, acceptedAt: time(chain.acceptedAt), arrivedAt: time(chain.arrivedAt), startedAt: time(chain.startedAt),
    endedAt: stoppedHere ? entry.endedHere! + offset : time(chain.endedAt),
    endedBy: chain.endedAt !== null || stoppedHere ? (chain.endedByTimeout ? 'timeout' : 'person') : null,
    endedMetersFromDropoff: chain.endedAt !== null || stoppedHere ? entry.stoppedAt : null,
    pinAttempts: entry.wrongDigits,
    problem: null, held: null,
    settlement: settlementOf(chain, entry, offset),
    stateDeadlineAt: chain.state === 'panel' ? panel!.phaseEndsAt : deadlineOf(chain, offset),
    cancelledBy: chain.state === 'cancelled' ? entry.announced.settled?.by ?? 'clock' : null,
  };
  const problem = problemOf(chain, entry, ride, panel, eyes);
  return entry.unsafeAt === null ? { ...ride, problem } : heldForSafety({ ...ride, problem }, entry, offset);
}

export const onScreen = (panel: Panel, offset: number): Panel => ({
  ...panel, phaseEndsAt: panel.phaseEndsAt + offset, seats: panel.seats.map((s) => ({ ...s, acceptedAt: plus(s.acceptedAt ?? undefined, offset) })),
});

function deadlineOf(chain: ChainRide, offset: number): number | null {
  const after = (seconds: number | null, wait: number): number => seconds! * SECOND + wait + offset;
  switch (chain.state) {
    case 'booked': return after(chain.bookedAt, clockMs('acceptTimeout'));
    case 'on_the_way': return after(chain.acceptedAt, clockMs('noProgressTimeout'));
    case 'arrived': return after(chain.arrivedAt, clockMs('noProgressTimeout'));
    case 'in_trip': return after(chain.startedAt, clockMs('tripTimeout'));
    case 'ended': return after(chain.endedAt, clockMs(chain.endedByTimeout ? 'payoutAfterEndedByTimeout' : 'payoutAfterEndedByPerson'));
    case 'agreeing': return after(chain.disputedAt, clockMs('agreeWindow'));
    default: return null;
  }
}

export const ENDS: Record<NonNullable<Announced['settled']>['how'], Settlement['how']> = {
  cancel: 'cancelled', rider: 'all_good', clock: 'auto', agreement: 'agreed', concession: 'conceded', panel: 'panel', fallback: 'fallback',
};

function settlementOf(chain: ChainRide, entry: Entry, offset: number): Settlement | null {
  if (chain.state !== 'settled' && chain.state !== 'cancelled') return null;
  const { settled } = entry.announced;
  const at = chain.settledAt! * SECOND + offset;
  if (!settled) throw new NotGenuine('Settled, and nobody said how'); // `announcedIn` has made sure of it
  const whole = { cancel: 10_000, rider: 0, clock: 0, concession: settled.by === 'driver' ? 10_000 : 0 }[settled.how as string];
  return {
    how: ENDS[settled.how], refundBps: whole ?? null, refundCents: settled.riderCents, driverCents: settled.driverCents, at,
    ...(settled.how === 'concession' && settled.by ? { concededBy: settled.by } : {}),
    ...(settled.how === 'panel' ? { refundBps: decided(entry), votes: votesOf(entry) } : {}),
  };
}

function problemOf(chain: ChainRide, entry: Entry, ride: Ride, panel: Panel | null, { offset, lang }: Eyes): Problem | null {
  const { report, announced: { disputed } } = entry;
  const open = chain.disputedAt !== null;
  if (!open && !report) return null;
  if (!open && chain.endedAt === null) return null; // told before the chain has heard of the end
  const said = (side: Role) => entry.said.findLast((s) => s.by === side && s.words !== null);
  const reportedBy = disputed?.by ?? report?.by ?? other(entry.side);
  const askedCents = open ? disputed?.askedCents ?? report?.askedCents ?? null : null;
  if (!open && report!.askedCents !== null) return null; // asked for money, but the program has not taken it: no problem yet
  const reportedAt = open ? chain.disputedAt! * SECOND + offset : report!.at + offset;
  const neighborsCame = chain.state === 'panel' || ['panel', 'fallback'].includes(ride.settlement?.how as string) || entry.panels.length > 0;
  return {
    kind: report?.kind ?? 'something_else', reportedBy, reportedAt, askedCents,
    statement: { rider: said('rider')?.words?.[lang] ?? null, driver: said('driver')?.words?.[lang] ?? null },
    statementAt: { rider: plus(said('rider')?.at, offset), driver: plus(said('driver')?.at, offset) },
    suggestion: open ? suggestRefund(ride) : null,
    offers: entry.announced.offers.map((o) => ({ ...o, at: o.at + offset })),
    panel: open && neighborsCame ? panel : null,
    deadlineAt: open ? reportedAt + clockMs('disputeDeadline') : ride.stateDeadlineAt ?? reportedAt,
  };
}
const plus = (at: number | undefined, offset: number): number | null => (at === undefined ? null : at + offset);

/** Only this app knows of a safety report: the program has no such thing. The town sends nothing for the ride from then on. */
function heldForSafety(ride: Ride, entry: Entry, offset: number): Ride {
  const at = entry.unsafeAt! + offset;
  const from = entry.unsafeFrom as RideState;
  const before = ride.problem;
  const goesOn = from === 'in_trip' && ride.endedAt === null;
  return {
    ...ride, state: 'safety_hold', settlement: null, cancelledBy: null,
    held: { from, at, by: entry.side },
    problem: {
      kind: 'unsafe', reportedBy: entry.side, reportedAt: at, askedCents: before?.askedCents ?? null,
      statement: before?.statement ?? { rider: null, driver: null }, statementAt: before?.statementAt ?? { rider: null, driver: null },
      suggestion: before?.suggestion ?? null, offers: before?.offers ?? [], panel: null, deadlineAt: before?.deadlineAt ?? at + clockMs('disputeDeadline'),
    },
    stateDeadlineAt: goesOn ? ride.stateDeadlineAt : null,
  };
}

/** The way the car is on now. The town tells of a new one a moment after the ride has moved on; until then there is none. */
export function driveNow(entry: Entry): Drive | null {
  const chain = chainRide(entry);
  const since = chain?.startedAt ?? chain?.acceptedAt ?? null;
  return entry.drive && since !== null && entry.drive.startAt >= since * SECOND ? entry.drive : null;
}

export const triesLeft = (entry: Entry): number => Math.max(0, RULES.start.maxPinAttempts - entry.wrongDigits);
