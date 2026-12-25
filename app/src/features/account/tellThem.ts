import type { Place, Ride } from '@blockassist/core';
import { describeSpot, inWords, isPinnedHome, isPracticeHome, type Words } from './savedPlaces';

const STREET = /^\d+\s+\S|\b(St|Ave|Blvd|Dr|Ln|Rd|Pkwy|Hwy|Way|Ct|Cir|Pl|Ter|Trl)\b/;

/** The street address, because 911 cannot find "Home" or "My sister". The name only if no address is known. */
export function streetOf(place: Place, t: Words): string {
  if (isPracticeHome(place)) return t('places.practiceStreet');
  if (place.kind === 'home') return isPinnedHome(place) ? inWords(place, t).name : place.detail;
  if (place.kind === 'pin') return describeSpot(place, t).name;
  if (STREET.test(place.detail)) return place.detail;
  // An address that was searched for is itself the name, with only the city below it.
  return STREET.test(place.name) ? [place.name, place.detail].filter(Boolean).join(', ') : place.name;
}

/** What 911 asks for first, to read out. Null until there is a driver, and if this phone has erased where the ride goes. */
export const tellThem = (ride: Ride, t: Words): string | null => facts('help.tell', ride, t);
/** The same when the app says that the ride has ended. */
export const carFacts = (ride: Ride, t: Words): string | null => facts('help.tellAfter', ride, t);

function facts(words: 'help.tell' | 'help.tellAfter', { driver, dropoff }: Ride, t: Words): string | null {
  if (!driver || !(dropoff.name || dropoff.detail)) return null;
  const { car, firstName } = driver;
  return t(words, { color: car.colorName.toLowerCase(), make: car.make, model: car.model, plate: car.plate, name: firstName, place: streetOf(dropoff, t) });
}
