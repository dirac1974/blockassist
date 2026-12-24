import { sha256 } from '@noble/hashes/sha2.js';
import type { Clock, Hello, Request, Town, Trip } from '../../../../town/protocol';
import { NotGenuine, type ChainRide } from './chain/accounts';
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

export function checkDrive({ startAt, driveMs, holdShare, holdMs, stopShare }: { startAt: number; driveMs: number; holdShare: number; holdMs: number; stopShare: number }): void {
  must(isTime(startAt) && isTime(driveMs) && isPart(holdShare) && isPart(stopShare) && holdMs >= 0 && Number.isFinite(holdMs), 'Not a drive');
}

/** The account says exactly what both people agreed on. Called with everything that is read about a ride, every time. */
export function checkRide(ride: ChainRide, { ride: address, terms, salt }: Pick<Trip, 'ride' | 'terms' | 'salt'>, mint: Address): void {
  must(rideAddress(ride.rider, ride.rideId) === address, 'The ride of another address');
  must(ride.rider === terms.rider && ride.driver === terms.driver, 'Other people');
  must(ride.mint === mint, 'Other money');
  must(ride.fareCents === terms.fareCents, 'Another fare');
  must(equalBytes(ride.termsHash, termsHash(fromBase64(salt), terms)), 'Other terms');
}

/** Somebody asks this person to drive. What the words say must be what is booked, for this person, with the fare held. */
export function checkRequest(request: Request, ride: ChainRide, heldCents: number, me: Address, mint: Address): void {
  const { terms, route, rideId } = request;
  checkRide(ride, request, mint);
  must(ride.driver === me && ride.rider !== me, 'Not for this person');
  must(ride.state === 'booked', 'Not asked any more');
  must(equalBytes(ride.rideId, fromBase64(rideId)), 'Another number');
  must(heldCents === ride.fareCents, 'The fare is not held');
  must(route.meters === terms.meters && route.seconds === terms.seconds && route.points.length >= 2, 'Another way');
}
