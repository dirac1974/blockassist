import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { INVITES_PER_LIST, drawFifthSeat, drawFromList, drawSeed, seatOrder, type SeedInput } from './draw';
import { RULES } from './rules';
import type { Bps, PoolMember, Role, VoteChoice } from './types';

const rules = RULES.panel;

/** Everybody who may be drawn: sorted, each person once per list. Somebody who rides and drives is on both. */
export interface PanelLists { riders: readonly string[]; drivers: readonly string[] }

export type NotListed = 'identity_not_checked' | 'account_too_new' | 'too_few_rides';

/** Why somebody is not on the lists. Empty means they are. The on-chain program cannot check this. */
export function reasonsNotListed(member: PoolMember): NotListed[] {
  const checks: [boolean, NotListed][] = [
    [!member.identityChecked, 'identity_not_checked'],
    [member.accountAgeDays < rules.minAccountAgeDays, 'account_too_new'],
    [member.completedRides < rules.minCompletedRides, 'too_few_rides'],
  ];
  return checks.flatMap(([applies, reason]) => (applies ? [reason] : []));
}

export function listsOf(pool: readonly PoolMember[]): PanelLists {
  const listed = pool.filter((m) => reasonsNotListed(m).length === 0);
  const idsOf = (role: Role) => [...new Set(listed.filter((m) => m.roles.includes(role)).map((m) => m.id))].sort();
  return { riders: idsOf('rider'), drivers: idsOf('driver') };
}

/** With fewer people than this no panel can be drawn, and the fallback decides. */
export const canDraw = ({ riders, drivers }: PanelLists): boolean => riders.length >= rules.minList && drivers.length >= rules.minList;

export type CannotSayYes = 'staff' | 'resting' | 'too_many_open_seats' | 'too_many_unsettled_seats';

/** Why somebody who was drawn cannot say yes. The draw does not look at this, so their place is lost. */
export function reasonsToMiss(member: PoolMember): CannotSayYes[] {
  const checks: [boolean, CannotSayYes][] = [
    [member.staff, 'staff'],
    [member.resting, 'resting'],
    [member.openSeats >= rules.maxOpenSeats, 'too_many_open_seats'],
    [member.seatsLast30Days >= rules.maxSeatsPer30Days, 'too_many_unsettled_seats'],
  ];
  return checks.flatMap(([applies, reason]) => (applies ? [reason] : []));
}

export interface Invite { reviewerId: string; side: Role; place: number } // riders 0 to 4, drivers 5 to 9, as drawn

export type Draw =
  | { ok: true; invites: Invite[]; fifthSeat: Role }
  | { ok: false; reason: 'lists_too_short' };

export interface DrawInput extends SeedInput {
  lists: PanelLists;
  barred: readonly string[]; // the rider, the driver and whoever paid; for a redraw also everybody asked in the first round
}

/** Stands in for the address of an account wherever there are only ids. */
export const keyOf = (id: string): Uint8Array => sha256(utf8ToBytes(id));

const inOrder = (list: readonly string[]): boolean => list.every((id, i) => i === 0 || list[i - 1]! < id);

/** Who is asked: five riders and five drivers. Anybody with the same input gets the same ten people. */
export function drawPanel({ lists, barred, ...seedInput }: DrawInput): Draw {
  const { riders, drivers } = lists;
  if (!inOrder(riders) || !inOrder(drivers)) throw new Error('A list must be sorted, with each person once');
  if (!canDraw(lists)) return { ok: false, reason: 'lists_too_short' };
  const seed = drawSeed(seedInput);
  const passedOver = new Set(barred);
  const from = (list: readonly string[], side: Role): Invite[] =>
    drawFromList(seed, side, list.length, (i) => passedOver.has(list[i]!))
      .map((index, i) => ({ reviewerId: list[index]!, side, place: i + (side === 'rider' ? 0 : INVITES_PER_LIST) }));
  const invitedRiders = from(riders, 'rider');
  for (const { reviewerId } of invitedRiders) passedOver.add(reviewerId); // on both lists, but asked once
  return { ok: true, invites: [...invitedRiders, ...from(drivers, 'driver')], fifthSeat: drawFifthSeat(seed, riders.length, drivers.length) };
}

/** Who gets the seats, by seat, once the time to say yes is over. */
export function seatPanel({ invites, fifthSeat }: Extract<Draw, { ok: true }>, saidYes: Iterable<string>): string[] {
  const yes = new Set(saidYes);
  const atPlace = (place: number) => invites.find((i) => i.place === place)?.reviewerId;
  const claimed = Array.from({ length: 2 * INVITES_PER_LIST }, (_, place) => yes.has(atPlace(place) ?? ''));
  return seatOrder(claimed, fifthSeat).map((place) => atPlace(place)!);
}

export type Tally = { ok: true; bps: Bps; counted: number } | { ok: false; reason: 'below_quorum'; counted: number };

/** The middle answer. "I can't tell" is left out and does not count towards the quorum. */
export function tally(votes: readonly VoteChoice[]): Tally {
  const sorted = votes.filter((v) => v !== 'cannot_tell').sort((a, b) => a - b);
  const counted = sorted.length;
  if (counted < rules.quorum) return { ok: false, reason: 'below_quorum', counted };
  const upper = Math.floor(counted / 2);
  const middle = sorted.slice(counted % 2 === 1 ? upper : upper - 1, upper + 1);
  return { ok: true, bps: Math.floor(middle.reduce<number>((sum, v) => sum + v, 0) / middle.length), counted };
}
