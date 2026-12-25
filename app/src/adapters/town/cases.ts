import { RULES, type VoteChoice } from '@blockassist/core';
import type { CaseFile } from '../../../../town/protocol';
import type { ReviewCase } from '../../ports';
import { NotGenuine, type ChainRide } from './chain/accounts';
import { equalBytes, fromBase64, type Address } from './chain/bytes';
import { VOTES, panelAddress, sealOf, type ChainPanel } from './chain/jury';
import { rideAddress } from './chain/programs';
import { panelView, panelsOf, roundOf, seatsIn, votesOf } from './panels';
import { ENDS, chainRide, type Eyes } from './view';
import type { Ballot, Case } from './world';

// A ride of two other people, for a neighbor who was drawn. Fare, offers, seats, votes and deadlines come from the chain;
// what the two wrote and what their phones measured come through the town, and the page says so.

const KINDS: readonly string[] = ['wrong_place', 'very_late', 'wrong_route', 'wrong_charge', 'no_show', 'car_condition', 'behaviour', 'damage_or_mess', 'something_else'];

const isNumber = (x: unknown): boolean => typeof x === 'number' && Number.isFinite(x) && x >= 0;
const isWords = (x: { en: unknown; es: unknown } | null): boolean => x !== null && typeof x === 'object' && typeof x.en === 'string' && typeof x.es === 'string';
const isPoint = (p: { x: unknown; y: unknown }): boolean => [p.x, p.y].every((at) => isNumber(at) && (at as number) <= 1);

/** In its shape, and nothing in it that the page could not show. */
export function checkFile(file: CaseFile): void {
  const fine = KINDS.includes(file.kind) && isWords(file.when)
    && [file.planned, file.actual].every((way) => isNumber(way.miles) && isNumber(way.minutes))
    && (file.pickupLateMinutes === null || isNumber(file.pickupLateMinutes)) && Number.isSafeInteger(file.askedCents)
    && [...file.sketch, ...file.plannedSketch].every(isPoint)
    && [file.statements.rider, file.statements.driver].every((said) => said === null || isWords(said));
  if (!fine) throw new NotGenuine('A case that cannot be shown');
}

/** The chain knows this ride, it is not the person's own, and the complaint is about the money it says. Nobody is asked who was not drawn, and the vote opened for them is the one they gave. */
export function checkCase(one: Case, mint: Address, me: Address): void {
  const { id, file, announced, account } = one;
  const ride = chainRide({ account })!;
  const panel = myPanel(one);
  const opened = panel?.votes[panel.reviewers.indexOf(me)] ?? null;
  if (one.ballot && opened !== null && opened !== one.ballot.vote) throw new NotGenuine('Another vote than the one on this phone');
  const fine = rideAddress(ride.rider, ride.rideId) === id && ride.mint === mint && ride.disputedAt !== null
    && ride.rider !== me && ride.driver !== me && (!file || (announced.disputed?.askedCents === file.askedCents && panel?.invited.includes(me) === true));
  if (!fine) throw new NotGenuine('Not a case for this person');
}

/** The person's own panel: the one they were drawn in, not one that came after it. */
export const myPanel = (one: Case): ChainPanel | null => panelsOf(one)[one.round] ?? null;

export type Move = 'claim' | 'seal' | 'open';

/**
 * What this phone has to send now for an answer that was given, or null. A vote is opened only when the time for sealing is
 * over. The program would take it as soon as all are sealed, but then false seals in an account would be enough to get it early.
 */
export function nextMove(panel: ChainPanel, ride: ChainRide, ballot: Ballot, me: Address, now: number): Move | null {
  if (ride.state !== 'panel') return null;
  const place = panel.invited.indexOf(me);
  if (place < 0) throw new NotGenuine('This person was not drawn');
  if (seatsIn(panel) === 0) return !panel.claimed[place] && now < panel.claimBy ? 'claim' : null;
  const seat = panel.reviewers.indexOf(me);
  if (seat < 0) return null;
  const seal = panel.sealed[seat]!;
  if (!seal) return now < panel.sealBy ? 'seal' : null;
  if (!equalBytes(seal, sealOf(panelAddress(panel), panel.round, me, ballot.vote, fromBase64(ballot.salt)))) throw new NotGenuine('Another vote than the one on this phone');
  return panel.votes[seat] === null && now >= panel.sealBy && now < panel.openBy ? 'open' : null;
}

/** When this phone will have something to send again, in seconds, or null if its part is over. */
export function nextTime(one: Case, me: Address, now: number): number | null {
  const [panel, ride] = [myPanel(one), chainRide(one)];
  if (!panel || !one.ballot || ride?.state !== 'panel') return null;
  if (seatsIn(panel) === 0) return panel.claimed[panel.invited.indexOf(me)] && now < panel.claimBy ? panel.claimBy : null;
  const seat = panel.reviewers.indexOf(me);
  if (seat < 0 || panel.votes[seat] !== null) return null;
  const until = panel.sealed[seat] && now >= panel.sealBy ? panel.openBy : panel.sealBy;
  return now < until ? until : null;
}

/** How the person stands in this case. 'seated' to the end only if their vote is among those that are shown as the result: these are always the last group's. */
export function seatOf(one: Case, me: Address, now: number): ReviewCase['seat'] {
  const panel = myPanel(one)!;
  const over = chainRide(one)!.state !== 'panel';
  if (['agreement', 'concession'].includes(one.announced.settled?.how ?? '')) return 'not_needed'; // the two were faster than the neighbors
  if (seatsIn(panel) === 0) return !over && roundOf(panel, now) === 'seating' ? 'waiting' : 'not_needed';
  const seat = panel.reviewers.indexOf(me);
  if (seat < 0) return 'not_needed';
  if (!panel.sealed[seat]) return over || now >= panel.sealBy ? 'missed' : 'seated';
  if (panel.votes[seat] === null) return now >= panel.openBy || chainRide(one)!.state === 'settled' ? 'missed' : 'seated';
  return one.panels.length - 1 > one.round || roundOf(panel, now) === 'failed' ? 'group_undecided' : 'seated';
}

/** Can the person still say yes, or do they hold a seat they have not used? */
export function isOpen(one: Case, me: Address, now: number): boolean {
  const [panel, ride] = [myPanel(one), chainRide(one)];
  if (!panel || !one.file || one.left || one.ballot || ride?.state !== 'panel') return false;
  const seat = panel.reviewers.indexOf(me);
  return seatsIn(panel) === 0 ? now < panel.claimBy || (panel.claimed[panel.invited.indexOf(me)] === true && roundOf(panel, now) === 'seating') : seat >= 0 && !panel.sealed[seat] && now < panel.sealBy;
}

/** Does an answer still take one of the places a person has? Not without a seat, nor after the panel's last deadline, as in the program. */
export const takesPlace = (one: Case, me: Address, now: number): boolean => seatOf(one, me, now) !== 'not_needed' && now < myPanel(one)!.openBy;

/** Null while there is nothing that can be shown. */
export function reviewCase(one: Case, { offset, lang, now }: Eyes, me: Address): ReviewCase | null {
  const [panel, ride] = [myPanel(one), chainRide(one)];
  if (!panel || !ride || !one.file) return null;
  const { kind, when, planned, actual, pickupLateMinutes, sketch, plannedSketch, statements, askedCents } = one.file;
  const seconds = now / 1000;
  const over = ride.settledAt !== null;
  const seat = seatOf(one, me, seconds);
  const closesAt = !over && seatsIn(panel) === 0 && seconds < panel.claimBy ? panel.claimBy * 1000 : panelView(ride, one, now, me).phaseEndsAt;
  const settled = one.announced.settled;
  return {
    id: one.id, kind, fareCents: ride.fareCents, when: when[lang], planned, actual, pickupLateMinutes, sketch, plannedSketch,
    statements: { rider: statements.rider?.[lang] ?? null, driver: statements.driver?.[lang] ?? null },
    askedCents, offeredCents: ride.driverOfferCents, closesAt: closesAt + offset, seat, phoneMustSend: nextTime(one, me, seconds) !== null,
    myVote: one.ballot && (VOTES[one.ballot.vote] as VoteChoice),
    result: over && settled ? { how: ENDS[settled.how] as NonNullable<ReviewCase['result']>['how'], gaveIn: settled.how === 'concession' ? settled.by : null, refundCents: settled.riderCents, votes: votesOf(one) } : null,
  };
}

/** The program's limit. */
export const MOST = RULES.panel.maxOpenSeats;
