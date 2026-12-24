import { sha256 } from '@noble/hashes/sha2.js';
import type { Clock, Drive, DriverFound, Hello, NewsItem, Request, Town, Trip } from '../../../../town/protocol';
import { PROBLEMS, has, isList, isNeeds, isPlace, isRoute, isText, isYesNo, orNull, person } from '../sim/readWorld';
import { isOver } from './announced';
import { CHAIN_STATES, NotGenuine, type ChainRide } from './chain/accounts';
import { addressBytes, addressOf, equalBytes, fromBase64, utf8, type Address } from './chain/bytes';
import { JURY, RIDES, rideAddress } from './chain/programs';
import { termsHash } from './terms';

// Everything the town says is checked here before the app shows it or signs because of it. NotGenuine means: go no further.

/** Networks other people use. Never reached, because only one hash is accepted for a town; a second lock. */
const PUBLIC_NETWORKS: readonly Address[] = [
  '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d', // mainnet
  'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG', // devnet
  '4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpTk2NsNY', // testnet
];

const must = (fine: boolean, what: string): void => { if (!fine) throw new NotGenuine(what); };
export const isAddress = (text: unknown): text is Address => {
  try { return typeof text === 'string' && addressBytes(text).length === 32; } catch { return false; }
};
const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;
const isPart = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= 1;

export const genesisOf = (town: number): Address => addressOf(sha256(utf8(`blockassist town v1/${town}`)));

export function checkHello({ protocol, rides, jury }: Hello): void {
  must(protocol === 1, 'Another version of the town');
  must(rides === RIDES && jury === JURY, 'Other programs');
}

export function checkTown({ number, genesis, mint, payer, screenOffset, clock }: Town, me: Address): void {
  must(Number.isSafeInteger(number) && number > 0, 'Not a number for a town');
  must(genesis === genesisOf(number) && !PUBLIC_NETWORKS.includes(genesis), 'Another network');
  must(isAddress(mint) && isAddress(payer) && new Set([mint, payer, me, RIDES, JURY]).size === 5, 'Keys that cannot be right');
  must(Number.isSafeInteger(screenOffset), 'No offset for the clock');
  checkClock(clock);
}

export function checkClock({ now, rate, until, speed }: Clock): void {
  must(isTime(now) && isTime(rate) && (until === null || isTime(until)) && [1, 10, 60].includes(speed), 'Not a clock');
}

export function checkDrive(drive: Drive): void {
  must(typeof drive === 'object' && drive !== null, 'Not a drive');
  const { startAt, driveMs, holdShare, holdMs, stopShare } = drive;
  must(isTime(startAt) && isTime(driveMs) && isPart(holdShare) && isPart(stopShare) && holdMs >= 0 && Number.isFinite(holdMs), 'Not a drive');
}

const isAmount = (value: unknown): boolean => Number.isSafeInteger(value) && (value as number) >= 0;
const isWords = has({ en: isText, es: isText });
const isWay = (value: unknown): boolean => isRoute(value) && (value as { points: unknown[] }).points.length >= 2;
const isCar = has({ colorName: isWords, colorHex: isText, make: isText, model: isText, plate: isText, wheelchairReady: isYesNo });
const isFound = has({ driver: isAddress, person: has({ ...person, car: isCar }), approach: isWay, pickupMinutes: isAmount });
const isTerms = has({
  fareCents: isAmount, driver: isAddress, rider: isAddress, pickup: isPlace, dropoff: isPlace, meters: isAmount, seconds: isAmount, needs: isNeeds, pickupMinutes: isAmount,
});
const isRequest = has({ ride: isAddress, rideId: isText, rider: has(person), terms: isTerms, salt: isText, route: isWay, approach: isWay });

/** A driver the person can be shown, and to whom a fare can be promised. */
export function checkFound(found: DriverFound, me: Address): void {
  must(isFound(found), 'Not a driver');
  must(found.driver !== me, 'The person as their own driver');
}

/** One piece of news in its shape, before anything of it is saved. What a request says is checked by itself. */
export function checkNews(item: NewsItem): void {
  must(has({ n: isAmount, at: isTime, ride: isText, what: isText })(item), 'Not news');
  const fine = ((): boolean => {
    switch (item.what) {
      case 'drives': checkDrive(item.drive); return true;
      case 'digits': return isText(item.digits) && item.digits.length < 40;
      case 'digits_checked': return isYesNo(item.right);
      case 'problem': return isText(item.kind) && Object.hasOwn(PROBLEMS, item.kind) && orNull(isAmount)(item.askedCents) && orNull(isWords)(item.words);
      case 'words': return isWords(item.words);
      case 'drawn': return (item.round === 0 || item.round === 1) && isText(item.signature);
      case 'no_draw': return isText(item.why);
      case 'invited': return item.round === 0 || item.round === 1;
      case 'stopped': return orNull((x) => isTime(x) || x === 0)(item.metersFromDropoff);
      case 'request': return typeof item.request === 'object' && item.request !== null; // what it says is looked at by itself
      default: return true; // what this app does not know it leaves alone
    }
  })();
  must(fine, 'News that cannot be shown');
}

/**
 * The account says exactly what both people agreed on. Called with everything that is read about a ride, every time.
 * `known`: the hash as it was proved before, for a driver whose phone has forgotten the terms.
 */
export function checkRide(ride: ChainRide, { ride: address, terms, salt }: Pick<Trip, 'ride' | 'terms' | 'salt'>, mint: Address, known?: Uint8Array): void {
  must(rideAddress(ride.rider, ride.rideId) === address, 'The ride of another address');
  must(ride.rider === terms.rider && ride.driver === terms.driver, 'Other people');
  must(ride.mint === mint, 'Other money');
  must(ride.fareCents === terms.fareCents, 'Another fare');
  must(equalBytes(ride.termsHash, known ?? termsHash(fromBase64(salt), terms)), 'Other terms');
}

export function checkRequestShape(request: Request): void {
  must(isRequest(request), 'Not a request');
}

/** Somebody asks this person to drive. What the words say must be what is booked, for this person, with the fare held. */
export function checkRequest(request: Request, ride: ChainRide, heldCents: number, me: Address, mint: Address): void {
  checkRequestShape(request);
  const { terms, route, rideId } = request;
  checkRide(ride, request, mint);
  must(ride.driver === me && ride.rider !== me, 'Not for this person');
  must(ride.state === 'booked', 'Not asked any more');
  must(equalBytes(ride.rideId, fromBase64(rideId)), 'Another number');
  must(heldCents === ride.fareCents, 'The fare is not held');
  must(route.meters === terms.meters && route.seconds === terms.seconds && route.points.length >= 2, 'Another way');
}

const STEPS = ['bookedAt', 'acceptedAt', 'arrivedAt', 'startedAt', 'endedAt', 'disputedAt', 'settledAt'] as const;
const OFFERS = ['riderOfferCents', 'driverOfferCents', 'highestDriverOfferCents'] as const;
/** A ride only goes on: what has happened stays, at the same time. An older answer that comes late is no news. */
export function goesOnFrom(before: ChainRide, now: ChainRide): boolean {
  return CHAIN_STATES.indexOf(now.state) >= CHAIN_STATES.indexOf(before.state) && (!isOver(before) || now.state === before.state)
    && STEPS.every((step) => before[step] === null || before[step] === now[step]) && OFFERS.every((offer) => before[offer] === null || now[offer] !== null)
    && (now.highestDriverOfferCents ?? 0) >= (before.highestDriverOfferCents ?? 0);
}
