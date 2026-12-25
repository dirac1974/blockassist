import { clockMs } from '@blockassist/core';
import { NOBODY, NOT_KEPT, howFar, keepsWords, onlyArea, passedSince, withoutWay } from '../sim/forget';
import { NO_NEEDS } from '../sim/world';
import { isOver } from './announced';
import type { ChainRide, ChainState } from './chain/accounts';
import { chainRide } from './view';
import { endRequest, type Entry, type Part } from './world';

// The same rule as in practice mode: see sim/forget.ts. Here the terms go too, and above all their salt: with it, anybody
// who has a guess about the address could check it against the hash that stays on the chain for ever.

const SECOND = 1000;

// How long a ride can still go on after this phone last knew it in this state, with every clock of ride-rules.json that can
// still run, because the rider's phone or the town may have moved it on meanwhile. The chain never runs slower than the clock
// on the wall, so after that long on the wall it is over whatever anybody did.
const STILL: Partial<Record<ChainState, number>> = {
  in_trip: clockMs('tripTimeout'),
  arrived: clockMs('noProgressTimeout') + clockMs('tripTimeout'),
  on_the_way: 2 * clockMs('noProgressTimeout') + clockMs('tripTimeout'),
  booked: clockMs('acceptTimeout') + 2 * clockMs('noProgressTimeout') + clockMs('tripTimeout'),
};
const stillGoing = ({ state }: ChainRide): number => STILL[state] ?? 0;
/** And until nothing about its fare can be decided any more. A problem can be reported until the last moment before the payment. */
const stillOpen = (chain: ChainRide): number =>
  stillGoing(chain) + (chain.disputedAt === null ? Math.max(clockMs('payoutAfterEndedByPerson'), clockMs('payoutAfterEndedByTimeout')) : 0) + clockMs('disputeDeadline');

/** Under way on the chain, and somebody waits for the car or sits in it. */
export const isUnderWay = (chain: ChainRide): boolean => ['on_the_way', 'arrived', 'in_trip'].includes(chain.state);

/** `time`: chain time. `wall`: the clock on the wall. `lost`: no town to ask, so only that clock can tell. */
interface When { time: number; wall: number; lost: boolean }

function stands(entry: Entry, { time, wall, lost }: When): 'going' | 'over' | 'closed' {
  const chain = chainRide(entry);
  if (!chain) return 'going';
  if (isOver(chain)) return 'closed';
  const alone = passedSince(entry.readAt!, entry, wall);
  if (chain.state === 'booked') {
    // Without a yes the request lapses. A yes that has left this phone may have arrived, whatever the town says and whatever
    // time it says it is: that ride is given up only when the chain says so, or when it would be long over.
    if (entry.intent !== null || entry.saidYes) return alone >= stillGoing(chain) ? 'closed' : 'going';
    return time >= chain.bookedAt * SECOND + clockMs('acceptTimeout') || (lost && alone >= clockMs('acceptTimeout')) ? 'closed' : 'going';
  }
  const going = isUnderWay(chain) && !(lost && alone >= stillGoing(chain));
  if (going) return 'going';
  return lost && alone >= stillOpen(chain) ? 'closed' : 'over';
}

/** Whether nobody has to answer this request any more. A yes counts once the chain has it: until then it can still fail. */
export const isAnswered = ({ entries, givenUp }: Pick<Part, 'entries' | 'givenUp'>, id: string): boolean => givenUp.includes(id) || entries.some((e) => {
  const chain = e.id === id && chainRide(e);
  return chain && (chain.acceptedAt !== null || isOver(chain));
});

export function forgetRider(entry: Entry, closed: boolean): void {
  const { terms, route, approach, quote, report, said } = entry;
  const place = onlyArea(terms.pickup);
  Object.assign(entry, {
    forgotten: true, salt: '', rider: NOBODY, heard: null, drive: null,
    terms: { ...howFar(terms, closed), pickup: place, dropoff: place, needs: NO_NEEDS },
    route: withoutWay(route, closed), approach: { ...approach, points: [], meters: 0, seconds: 0 },
    quote: { ...howFar(quote, closed), lines: [] },
    said: keepsWords(report?.kind, closed) ? said : said.map((s) => (s.by === 'rider' && s.words ? { ...s, words: { en: NOT_KEPT, es: NOT_KEPT } } : s)),
  } satisfies Partial<Entry>);
}

/** After every change, once a minute, and when the app is opened. Returns whether anything went. */
export function forgetRiders(part: Part, when: When): boolean {
  const { wall } = when;
  const drives = part.entries.filter((e) => e.side === 'driver');
  const before = JSON.stringify([drives, part.request]);
  for (const entry of drives) {
    entry.readAt ??= wall;
    const how = stands(entry, when);
    if (how !== 'going') forgetRider(entry, how === 'closed');
  }
  const { request } = part;
  if (request) {
    request.heardAt = Math.min(request.heardAt ?? wall, wall);
    // The engine drops it when chain time is up. While the town does not answer, chain time stands still here.
    if (isAnswered(part, request.id) || wall - request.heardAt >= clockMs('acceptTimeout')) endRequest(part);
  }
  return JSON.stringify([drives, part.request]) !== before;
}

/** The same for somebody who is signed out. Nobody can answer a request then. */
export function forgetAway(part: Part, wall: number): boolean {
  const asked = part.request !== null;
  endRequest(part);
  return forgetRiders(part, { time: part.time, wall, lost: true }) || asked;
}

/** Whether time alone can still make this part forget something. */
export const willForget = ({ entries, request }: Part): boolean => request !== null || entries.some((e) => {
  const chain = e.side === 'driver' && chainRide(e);
  return chain && !isOver(chain);
});
