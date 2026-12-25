import { useMemo, useSyncExternalStore } from 'react';
import type { Car, Ride, Role, RouteInfo } from '@blockassist/core';
import { useLanguage } from '../i18n';
import type { Account, DriverDesk, Money, MoneyLine, PracticeControls, PracticeTrip, ReviewCase, ReviewDesk, RideNetwork, SafetyNote, Services, SignIn } from '../ports';
import { useServices } from './ServicesProvider';
import { createReader, tickerOf, type Reader } from './store';

/** Draws again only when what `read` returns has changed in content. `key` holds everything else `read` depends on. */
function useRead<T>(read: (services: Services) => T, key: string, ticking = false): T {
  const services = useServices();
  // `read` is new on every render; `key` stands for it.
  const reader = useMemo<Reader<T>>(() => createReader(subscriber(services, ticking), () => read(services)), [services, key, ticking]);
  return useSyncExternalStore(reader.subscribe, reader.getSnapshot, reader.getSnapshot);
}

const subscriber = (services: Services, ticking: boolean) => (cb: () => void) => {
  const { network, account, signIn, money } = services;
  const sources = new Set([network.subscribe, account.subscribe, signIn.subscribe, money.subscribe]); // one and the same in practice
  const offs = [...[...sources].map((subscribe) => subscribe(cb)), ...(ticking ? [tickerOf(services).subscribe(cb)] : [])];
  return () => offs.forEach((off) => off());
};

/** The ride that is going on: from the search until the drop-off. After that it is null; use `useRide(id)`. */
export const useActiveRide = (role: Role): Ride | null => useRead((s) => s.network.activeRide(role), role);
export const useRide = (id: string): Ride | null => useRead((s) => s.network.ride(id), id);
export const useMyRides = (role: Role): Ride[] => useRead((s) => s.network.myRides(role), role);
/** Where the car is, about once a second while it moves. */
export const useDriverPosition = (id: string): ReturnType<RideNetwork['driverPosition']> => useRead((s) => s.network.driverPosition(id), id, true);
/** The four digits for the rider to read out, only while the driver is at the pickup. */
export const useRiderPin = (id: string): string | null => useRead((s) => s.network.riderPin(id), id);

/** False: a problem on a ride booked now would go to a fixed rule, not to neighbors. */
export const useNeighborsCanDecide = (): boolean => useRead((s) => s.network.neighborsCanDecide(), '');

/** Who is signed in on this phone, with the contact shortened. */
export const useSession = (): ReturnType<SignIn['session']> => useRead((s) => s.signIn.session(), '');
/** The code that is waited for, until it is used or too old. */
export const usePending = (): ReturnType<SignIn['pending']> => useRead((s) => s.signIn.pending(), '');
export const useMoney = (): { free: number; held: number; lines: MoneyLine[]; accountNumber: ReturnType<Money['accountNumber']>; newKey: boolean } =>
  useRead(({ money }) => ({ free: money.free(), held: money.held(), lines: money.lines(), accountNumber: money.accountNumber(), newKey: money.newKey() }), '');

/** What this person noted about their rides. Shown on the page with the notes only. */
export const useNotes = (): SafetyNote[] => useRead((s) => s.notes.list(), '');

export const useMe = (): ReturnType<Account['me']> => useRead((s) => s.account.me(), '');
/** True while this phone fails to keep the latest changes. */
export const useNotSaved = (): boolean => useRead((s) => s.account.notSaved(), '');

export const useDriverOnline = (): boolean => useRead((s) => s.driver.online(), '');
export const useOffer = (): ReturnType<DriverDesk['currentOffer']> => useRead((s) => s.driver.currentOffer(), '');
/** The driver's last ride once it is over, until `driver.markSeen`. */
export const useLastDrive = (): Ride | null => useRead((s) => s.driver.lastRide(), '');
export const useWayToPickup = (id: string): RouteInfo | null => useRead((s) => s.driver.wayToPickup(id), id);
/** The car this person drives. */
export function useMyCar(): Car | null {
  const { lang } = useLanguage();
  return useRead((s) => s.driver.car(), lang);
}
export const useEarnings = (): ReturnType<DriverDesk['earnings']> => useRead((s) => s.driver.earnings(), '');

export function useReviewCases(): ReviewCase[] {
  const { lang } = useLanguage();
  return useRead((s) => s.review.cases(), lang);
}
export const useReviewCredits = (): number => useRead((s) => s.review.credits(), '');
export const useCommunity = (): ReturnType<ReviewDesk['community']> => useRead((s) => s.review.community(), '');

/** The time in the app, once a second and with every change. In practice mode it can run faster than the clock on the wall. */
export function useNow(): number {
  const ticker = tickerOf(useServices());
  return useSyncExternalStore(ticker.subscribe, ticker.getSnapshot, ticker.getSnapshot);
}

type Speed = ReturnType<PracticeControls['speed']>;

/** Null outside practice mode. */
export function usePracticeSpeed(): { speed: Speed; setSpeed: (x: Speed) => void } | null {
  const { practice } = useServices();
  const speed = useRead((s) => s.practice?.speed() ?? null, '');
  return practice && speed ? { speed, setSpeed: practice.setSpeed } : null;
}

export function useNextTrip(): { nextTrip: PracticeTrip; setNextTrip: (x: PracticeTrip) => void } | null {
  const { practice } = useServices();
  const nextTrip = useRead((s) => s.practice?.nextTrip() ?? null, '');
  return practice && nextTrip ? { nextTrip, setNextTrip: practice.setNextTrip } : null;
}

/** What the simulated rider reads out to you, the driver. */
export const useRiderSays = (id: string): string | null => useRead((s) => s.practice?.riderSays(id) ?? null, id);
