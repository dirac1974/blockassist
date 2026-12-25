import { expect, it } from 'vitest';
import type { Place, Ride } from '@blockassist/core';
import { translator } from '../../i18n/dictionary';
import { account } from '../../i18n/account';
import { asHome, asSaved } from './savedPlaces';
import { carFacts, streetOf, tellThem } from './tellThem';

const t = translator(account, 'en');
const place = (kind: Place['kind'], name: string, detail: string, id = 'x'): Place => ({ id, kind, name, detail, at: [-115.2, 36.1] });
const searched = place('address', '12 Elm St', 'Henderson');
const pin = place('pin', 'Spot on the map', 'No address found here');

it('tells 911 the street address, and the name only if there is none', () => {
  const said: [Place, string][] = [
    [place('home', 'Home', 'Practice address: Oakey Blvd and Decatur Blvd', 'practice-home'), 'Oakey Blvd and Decatur Blvd'],
    [asHome(searched, t), '12 Elm St, Henderson'],
    [asHome(pin, t), 'Home'],
    [searched, '12 Elm St, Henderson'],
    [asSaved(searched, 'My sister', 'saved-1'), '12 Elm St, Henderson'],
    [asSaved(searched, '12 Elm St', 'saved-2'), '12 Elm St, Henderson'],
    [asSaved(pin, 'Bingo', 'saved-3'), 'Bingo'],
    [pin, 'Spot on the map'],
    [place('medical', 'Valley Hospital', '620 Shadow Ln'), '620 Shadow Ln'],
    [place('airport', 'Airport, Terminal 1', 'Harry Reid International Airport'), 'Airport, Terminal 1'],
  ];
  for (const [to, words] of said) expect(streetOf(to, t)).toBe(words);
});

it('has nothing to tell until there is a driver', () => {
  const driver = { firstName: 'Denise', car: { colorName: 'Red', make: 'Honda', model: 'CR-V', plate: 'DEMO 35' } } as Ride['driver'];
  expect(tellThem({ driver: null, dropoff: searched } as Ride, t)).toBeNull();
  expect(tellThem({ driver, dropoff: searched } as Ride, t)).toBe('Tell them: red Honda CR-V, plate DEMO 35, driver Denise, going to 12 Elm St, Henderson.');
  expect(tellThem({ driver, dropoff: place('address', '', '', '') } as Ride, t)).toBeNull(); // erased from this phone
});

it('still has the car to tell after the ride, without saying that it goes on', () => {
  const driver = { firstName: 'Denise', car: { colorName: 'Red', make: 'Honda', model: 'CR-V', plate: 'DEMO 35' } } as Ride['driver'];
  expect(carFacts({ driver, dropoff: searched } as Ride, t)).toBe('Tell them: red Honda CR-V, plate DEMO 35, driver Denise. The ride was to 12 Elm St, Henderson.');
  expect(carFacts({ driver: null, dropoff: searched } as Ride, t)).toBeNull();
});
