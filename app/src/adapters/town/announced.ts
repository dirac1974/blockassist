import { refundFor, type Role } from '@blockassist/core';
import type { Step } from '../../../../town/protocol';
import { NotGenuine, type ChainRide } from './chain/accounts';
import { fromBase64, type Address } from './chain/bytes';
import { decodeNews } from './chain/events';
import type { Announced } from './world';

export const isOver = ({ state }: ChainRide): boolean => state === 'settled' || state === 'cancelled';

/** Who did what, from the program's own announcements. They must agree with the account, which alone decides about money. */
export function announcedIn(steps: readonly Step[], address: Address, chain: ChainRide): Announced {
  const roleOf = (who: Address): Role | null => (who === chain.rider ? 'rider' : who === chain.driver ? 'driver' : null);
  const sideOf = (who: Address): Role => {
    const side = roleOf(who);
    if (!side) throw new NotGenuine('Somebody who is not on this ride');
    return side;
  };
  const found: Announced = { disputed: null, offers: [], settled: null };
  for (const { at, events } of steps) {
    const news = events.flatMap((e) => decodeNews(fromBase64(e)) ?? []).filter((n) => n.ride === address);
    for (const n of news) {
      if (n.news === 'disputed') found.disputed = { by: sideOf(n.by), askedCents: n.askedCents, at };
      if (n.news === 'offered') found.offers.push({ by: sideOf(n.by), refundCents: n.refundCents, at });
      if (n.news === 'settled') {
        const moved = news.find((m) => m.news === 'moved');
        found.settled = { how: n.by, by: moved?.news === 'moved' ? roleOf(moved.by) : null, riderCents: n.riderCents, driverCents: n.driverCents, at };
      }
    }
  }
  const { settled, offers, disputed } = found;
  const latest = (side: Role): number | null => offers.findLast((o) => o.by === side)?.refundCents ?? null;
  const fits = (settled !== null) === isOver(chain)
    && (disputed !== null) === (chain.disputedAt !== null)
    && latest('rider') === chain.riderOfferCents && latest('driver') === chain.driverOfferCents
    && (!settled || (settled.riderCents + settled.driverCents === chain.fareCents && isRight(settled, chain)
      && [0, settled.riderCents].includes(chain.riderDueCents) && [0, settled.driverCents].includes(chain.driverDueCents)));
  if (!fits) throw new NotGenuine('The announcements do not fit the account');
  return found;
}

const VERDICTS = Array.from({ length: 9 }, (_, i) => i * 1250); // the middle of five answers, or between two of them

/** What the rider gets back follows from how the ride ended. The program divides no fare in any other way. */
function isRight({ how, by, riderCents }: NonNullable<Announced['settled']>, chain: ChainRide): boolean {
  const { fareCents, state, startedAt, disputedAt, riderOfferCents, driverOfferCents, highestDriverOfferCents } = chain;
  if ((how === 'cancel') !== (state === 'cancelled')) return false;
  if (['agreement', 'concession', 'panel', 'fallback'].includes(how) !== (disputedAt !== null)) return false;
  switch (how) {
    case 'cancel': return riderCents === fareCents && startedAt === null;
    case 'rider': case 'clock': return riderCents === 0;
    case 'agreement': return riderCents === riderOfferCents || riderCents === driverOfferCents;
    case 'concession': return by !== null && riderCents === (by === 'driver' ? fareCents : 0);
    case 'panel': return VERDICTS.some((bps) => refundFor(fareCents, bps) === riderCents);
    case 'fallback': return riderCents === (startedAt === null ? fareCents : highestDriverOfferCents ?? 0);
  }
}
