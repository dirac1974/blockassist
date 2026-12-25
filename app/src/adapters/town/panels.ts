import { INVITES_PER_LIST, RULES, clockMs, drawFifthSeat, drawFromList, drawSeed, refundFor, seatOrder, tally, type Panel, type PanelSeat, type Role, type VoteChoice } from '@blockassist/core';
import { sha256 } from '@noble/hashes/sha2.js';
import { NotGenuine, type ChainRide } from './chain/accounts';
import { addressBytes, equalBytes, fromBase64, type Address } from './chain/bytes';
import { VOTES, decodePanel, type ChainPanel, type ChainPool } from './chain/jury';
import { JURY } from './chain/programs';
import type { Announced, Drawn } from './world';

// The neighbors of one ride. Who is asked is worked out here once more, from drand's public number and the lists on the
// chain, before the app shows or signs anything. That says nobody picked the ten for this ride; not who is on the lists,
// nor that drand published the number: the program has checked its signature, this app has not.

/** The draw gives other people than those in the panel, or cannot be repeated. */
export class WrongDraw extends NotGenuine {}

const DRAND = { genesis: 1_727_521_075, period: 3 }; // the network the program uses
const PUBLIC_BEFORE_BOOKING = 72 * 3600;
const seconds = (name: Parameters<typeof clockMs>[0]): number => clockMs(name) / 1000;

/** The first public number that comes out at this time or later. */
export const beaconAt = (time: number): number => Math.ceil(Math.max(0, time - DRAND.genesis) / DRAND.period) + 1;
const timeOf = (beacon: number): number => DRAND.genesis + (beacon - 1) * DRAND.period;

export interface Lists { posted: number; used: ChainPool; next: ChainPool | null } // `posted`: how many there have been

const must = (fine: boolean, what: string): void => { if (!fine) throw new WrongDraw(what); };

/** Repeats the draw. Throws unless exactly these ten were drawn, from the right lists, with the only number allowed. */
export function repeatDraw(panel: ChainPanel, first: ChainPanel | null, ride: ChainRide, signature: Uint8Array, lists: Lists): void {
  const { disputedAt, round } = panel;
  must(signature.length === 64, 'No number to repeat the draw with');
  must(disputedAt === ride.disputedAt && round === (first ? 1 : 0), 'The panel of something else');
  must(panel.beacon === (first ? first.redrawBeacon : beaconAt(disputedAt + RULES.panel.firstDrawAfter)), 'Another number than the one fixed by the report');
  must(panel.sealBy === panel.claimBy + seconds('panelVoting') && panel.openBy === panel.sealBy + seconds('panelOpening'), 'Other times');
  must(panel.claimBy >= (first ? first.openBy + RULES.panel.redrawAfter : disputedAt + RULES.panel.firstDrawAfter) + seconds('panelSeating'), 'Drawn before its time');
  must(panel.redrawBeacon === (first ? null : beaconAt(panel.openBy + RULES.panel.redrawAfter)), 'Another number for the second draw');

  const { posted, used, next } = lists;
  const { riders, drivers } = used;
  const inTime = (pool: ChainPool): boolean => pool.postedAt !== null && pool.postedAt + PUBLIC_BEFORE_BOOKING <= ride.bookedAt;
  must(used.epoch === panel.pool && inTime(used), 'Lists that were not public in time');
  must(posted > used.epoch && (posted === used.epoch + 1 || (next?.epoch === used.epoch + 1 && !inTime(next))), 'There were newer lists');
  must(Math.min(riders.length, drivers.length) >= RULES.panel.minList, 'Lists that are too short');

  const seed = drawSeed({ randomness: sha256(signature), ride: addressBytes(panel.ride), disputedAt: disputedAt * 1000, round });
  const passedOver = new Set<Address | null>([ride.rider, ride.driver, ride.payer, ...(first?.invited ?? [])]);
  const draw = (side: Role, list: readonly Address[]): (Address | null)[] => {
    const drawn = drawFromList(seed, side, list.length, (i) => passedOver.has(list[i]!)).map((i) => list[i]!);
    for (const who of drawn) passedOver.add(who); // on both lists, but asked once
    return Array.from({ length: INVITES_PER_LIST }, (_, i) => drawn[i] ?? null);
  };
  const ten = [...draw('rider', riders), ...draw('driver', drivers)];
  must(ten.every((who, place) => who === panel.invited[place]), 'Other neighbors than the draw gives');
  must(drawFifthSeat(seed, riders.length, drivers.length) === panel.fifthSeat, 'The fifth seat goes to the other side');
}

/** The same panel later: what was drawn stays, and what is sealed or opened is not changed any more. */
export function checkLater(before: ChainPanel, now: ChainPanel): void {
  const drawn = ({ payer, pool, beacon, redrawBeacon, invited, fifthSeat, claimBy, sealBy, openBy }: ChainPanel): string =>
    JSON.stringify([payer, pool, beacon, redrawBeacon, invited, fifthSeat, claimBy, sealBy, openBy]);
  const fine = drawn(before) === drawn(now)
    && before.claimed.every((yes, i) => !yes || now.claimed[i])
    && before.reviewers.every((who, i) => who === null || who === now.reviewers[i])
    && before.sealed.every((seal, i) => seal === null || (now.sealed[i] !== null && equalBytes(seal, now.sealed[i]!)))
    && before.votes.every((vote, i) => vote === null || vote === now.votes[i]);
  if (!fine) throw new NotGenuine('A panel has changed its past');
}

/** Whatever is in a panel follows from what was there before. */
export function checkPanel(panel: ChainPanel, address: Address, round: number): void {
  const seated = seatOrder(panel.claimed, panel.fifthSeat).map((place) => panel.invited[place]);
  const fine = panel.ride === address && panel.round === round
    && panel.claimed.every((yes, i) => !yes || panel.invited[i] !== null)
    && (panel.reviewers.every((who) => who === null) || (seated.length >= RULES.panel.quorum && panel.reviewers.every((who, i) => who === (seated[i] ?? null))))
    && panel.sealed.every((seal, i) => seal === null || panel.reviewers[i] !== null)
    && panel.votes.every((vote, i) => vote === null || panel.sealed[i] !== null);
  if (!fine) throw new NotGenuine('A panel that cannot be');
}

export const panelsOf = ({ panels }: Drawn): ChainPanel[] => panels.map((data) => decodePanel({ owner: JURY, data: fromBase64(data) }));

export const seatsIn = ({ reviewers }: ChainPanel): number => reviewers.filter((who) => who !== null).length;
/** From here on, and not before, the program takes opened votes. `now` in seconds. This phone waits longer with its own: see nextMove. */
export const mayOpen = (panel: ChainPanel, now: number): boolean =>
  seatsIn(panel) > 0 && (now >= panel.sealBy || panel.reviewers.every((who, i) => who === null || panel.sealed[i] !== null));

/** How a round stands: people are asked, those with a seat vote, or it cannot decide any more. `now` in seconds. */
export function roundOf(panel: ChainPanel, now: number): 'seating' | 'voting' | 'failed' {
  const { quorum } = RULES.panel;
  if (seatsIn(panel) === 0) return now < panel.claimBy || panel.claimed.filter(Boolean).length >= quorum ? 'seating' : 'failed';
  const opening = mayOpen(panel, now);
  const canCount = panel.votes.filter((vote, i) => {
    if (panel.reviewers[i] === null) return false;
    if (vote !== null) return VOTES[vote] !== 'cannot_tell';
    return !opening || (panel.sealed[i] !== null && now < panel.openBy);
  });
  return canCount.length >= quorum ? 'voting' : 'failed';
}

/**
 * For the screens. Times in milliseconds of the chain; `now` in milliseconds as well. If nobody could be drawn, or nobody
 * else after a first group, it is round 0 that failed: two groups that could not decide are something else.
 */
export function panelView(ride: ChainRide, drawn: Drawn, now: number, me: Address): Panel {
  const disputedAt = ride.disputedAt!;
  const end = disputedAt + seconds('disputeDeadline');
  const panels = panelsOf(drawn);
  const last = panels.at(-1);
  const noOthers = last?.round === 0 && (drawn.noDraw !== null || roundOf(last, ride.settledAt ?? now / 1000) === 'failed');
  const view = (round: number, phase: Panel['phase'], endsAt: number, seats: PanelSeat[] = []): Panel =>
    ({ round, phase, phaseEndsAt: Math.min(endsAt, end) * 1000, seats, ...(noOthers && round === 0 ? { noOthers } : {}) });
  if (ride.settledAt !== null) return view(last?.round ?? 0, 'closed', ride.settledAt, last && seats(last, me));
  if (drawn.noDraw) return view(0, 'failed', end);
  if (!last) return view(0, 'waiting', disputedAt + RULES.panel.firstDrawAfter);
  const stands = roundOf(last, now / 1000);
  if (stands === 'seating') return view(last.round, 'seating', last.claimBy, seats(last, me));
  if (stands === 'voting') return view(last.round, 'voting', last.openBy, seats(last, me));
  return last.round === 0 ? view(1, 'waiting', timeOf(last.redrawBeacon!)) : view(1, 'failed', end);
}

/** Without who they are. While neighbors are asked: how many have said yes, up to the five that are needed. */
function seats(panel: ChainPanel, me: Address): PanelSeat[] {
  const seated = seatsIn(panel);
  const count = seated || Math.min(RULES.panel.seats, panel.claimed.filter(Boolean).length);
  return Array.from({ length: count }, (_, i) => ({
    reviewerId: `seat-${i + 1}`, simulated: panel.reviewers[i] !== me, acceptedAt: seated ? panel.claimBy * 1000 : null, vote: null, reason: null,
  }));
}

const inOrder = (vote: VoteChoice): number => (vote === 'cannot_tell' ? Infinity : vote);
/** The answers of the last group, from least to most, once they are all in. They say nothing about who gave them. */
export const votesOf = (drawn: Drawn): VoteChoice[] =>
  (panelsOf(drawn).at(-1)?.votes ?? []).flatMap((v) => (v === null ? [] : [VOTES[v]!])).sort((a, b) => inOrder(a) - inOrder(b));

/** The share the neighbors decided on, or null if too few could tell. */
export function decided(drawn: Drawn): number | null {
  const result = tally(votesOf(drawn));
  return result.ok ? result.bps : null;
}

/** How a ride with neighbors ended follows from their votes, or from the fixed rule. */
export function checkDecision(chain: ChainRide, { settled }: Announced, panels: Drawn['panels']): void {
  if (!settled) return;
  const { fareCents, disputedAt, settledAt } = chain;
  if (settled.how === 'panel') {
    const bps = decided({ panels, numbers: {}, noDraw: null });
    if (bps === null || refundFor(fareCents, bps) !== settled.riderCents) throw new NotGenuine('Not what the neighbors decided');
  }
  if (settled.how === 'fallback' && settledAt! < disputedAt! + seconds('disputeDeadline')) throw new NotGenuine('Too early for the fixed rule');
}
