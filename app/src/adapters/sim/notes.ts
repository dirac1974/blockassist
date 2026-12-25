import type { Ride, Role } from '@blockassist/core';
import { RideError, type SafetyNote, type SafetyNotes } from '../../ports';
import { onlyArea } from './forget';

/**
 * The facts a person may want for the police. They stay in that person's part of the saved data and touch no ride.
 * A driver's note holds nothing that forget.ts erases after the ride: not who rode, and of the places only the area.
 * It says so itself, so nobody counts on it. Null while there is no car.
 */
export function noteOf(ride: Ride, side: Role, at: number, id: string): SafetyNote | null {
  const { driver, pickup, dropoff, startedAt, endedAt } = ride;
  if (!driver) return null;
  const { colorName, make, model, plate } = driver.car;
  const facts = { id, side, at, startedAt, endedAt, car: { colorName, make, model, plate } };
  return side === 'rider'
    ? { ...facts, driver: driver.firstName, pickup, dropoff }
    : { ...facts, driver: null, pickup: onlyArea(pickup), dropoff: null };
}

/** What both adapters keep the notes with. */
interface Keeper {
  notes(): SafetyNote[]; // oldest first, as saved
  change<T>(work: () => T): T;
  ride(id: string): { ride: Ride; side: Role } | null;
  now(): number; // as on the screen
  newId(): string;
  subscribe: SafetyNotes['subscribe'];
}

/** Nothing here asks a server or tells anybody anything. */
export const createNotes = ({ notes, change, ride, now, newId, subscribe }: Keeper): SafetyNotes => ({
  list: () => [...notes()].reverse(),
  async keep(rideId) {
    change(() => {
      const mine = ride(rideId);
      const note = mine && noteOf(mine.ride, mine.side, now(), newId());
      if (!note) throw new RideError('not_found');
      notes().push(note);
    });
  },
  async remove(id) {
    change(() => {
      const at = notes().findIndex((n) => n.id === id);
      if (at >= 0) notes().splice(at, 1);
    });
  },
  subscribe,
});
