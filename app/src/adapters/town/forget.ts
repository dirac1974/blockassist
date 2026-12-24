import { clockMs } from '@blockassist/core';
import { NOBODY, NOT_KEPT, howFar, keepsWords, onlyArea, withoutWay } from '../sim/forget';
import { NO_NEEDS } from '../sim/world';
import { isOver } from './announced';
import { chainRide } from './view';
import type { Entry, Part } from './world';

// The same rule as in practice mode: see sim/forget.ts. Here the terms go too, and above all their salt: with it, anybody
// who has a guess about the address could check it against the hash that stays on the chain for ever.

const SECOND = 1000;
const UNDER_WAY = ['on_the_way', 'arrived', 'in_trip'];

/** `now`: chain time. A ride nobody has said yes to in time is over as well, also if the program has not closed it yet. */
function lapsed(entry: Entry, now: number): boolean {
  const chain = chainRide(entry);
  return chain?.state === 'booked' && entry.intent === null && now >= chain.bookedAt * SECOND + clockMs('acceptTimeout');
}

function stands(entry: Entry, now: number): 'going' | 'over' | 'closed' {
  const chain = chainRide(entry);
  if (!chain) return 'going';
  if (entry.unsafeAt !== null) return entry.unsafeFrom !== 'in_trip' || entry.endedHere !== null || chain.endedAt !== null ? 'closed' : 'going';
  if (chain.state === 'booked') return lapsed(entry, now) ? 'closed' : 'going';
  return UNDER_WAY.includes(chain.state) ? 'going' : isOver(chain) ? 'closed' : 'over';
}

function forgetRider(entry: Entry, closed: boolean): void {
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

/** After every change and when the app is opened. `now`: chain time; `wall`: the clock on the wall. */
export function forgetRiders(part: Part, now: number, wall: number): void {
  for (const entry of part.entries) {
    if (entry.side !== 'driver') continue;
    const how = stands(entry, now);
    if (how !== 'going') forgetRider(entry, how === 'closed');
  }
  const { request } = part;
  if (!request) return;
  request.heardAt ??= wall;
  // The engine drops it when chain time is up. While the town does not answer, chain time stands still here, but the
  // chain never runs slower than the clock on the wall.
  if (wall - request.heardAt >= clockMs('acceptTimeout')) part.request = null;
}
