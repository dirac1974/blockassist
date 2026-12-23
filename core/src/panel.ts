import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { RULES } from './rules';
import type { Bps, PoolMember, Role, VoteChoice } from './types';

const rules = RULES.panel;

export interface PanelCase {
  caseId: string;
  riderId: string;
  driverId: string;
  round: number; // 0, then 1 after a redraw
  earlier: readonly string[]; // everyone invited in an earlier round, whether or not they took a seat
}

export type IneligibleReason =
  | 'party' | 'linked' | 'already_on_case'
  | 'staff' | 'resting' | 'account_too_new' | 'too_few_rides' | 'too_few_partners'
  | 'too_many_open_seats' | 'too_many_recent_seats';

type CaseContext = Pick<PanelCase, 'riderId' | 'driverId' | 'earlier'>;

/** Every reason this person may not review this case. Empty means they may. */
export function ineligibleReasons(member: PoolMember, context: CaseContext): IneligibleReason[] {
  const parties = [context.riderId, context.driverId];
  const checks: [boolean, IneligibleReason][] = [
    [parties.includes(member.id), 'party'],
    [parties.some((id) => member.linkedTo.includes(id)), 'linked'],
    [context.earlier.includes(member.id), 'already_on_case'],
    [member.staff, 'staff'],
    [member.resting, 'resting'],
    [member.accountAgeDays < rules.minAccountAgeDays, 'account_too_new'],
    [member.completedRides < rules.minCompletedRides, 'too_few_rides'],
    [member.distinctPartners < rules.minDistinctPartners, 'too_few_partners'],
    [member.openSeats >= rules.maxOpenSeats, 'too_many_open_seats'],
    [member.seatsLast30Days >= rules.maxSeatsPer30Days, 'too_many_recent_seats'],
  ];
  return checks.flatMap(([applies, reason]) => (applies ? [reason] : []));
}

export const eligible = (member: PoolMember, context: CaseContext): boolean =>
  ineligibleReasons(member, context).length === 0;

export interface Invite { reviewerId: string; role: Role; order: number } // order 0 was drawn first

export type Draw =
  | { ok: true; invites: Invite[] }
  | { ok: false; reason: 'pool_too_small'; eligibleCount: number; neededCount: number };

const rankOf = (seed: string, target: PanelCase, id: string): string =>
  bytesToHex(sha256(utf8ToBytes(`${seed}|${target.caseId}|${target.round}|${id}`)));

/**
 * Who is asked to review, in an order anyone can recompute from the seed and the pool. Half the invites go to riders
 * and half to drivers; if one side is too small, the other side fills up.
 */
export function drawPanel(input: PanelCase & { seed: string; pool: readonly PoolMember[] }): Draw {
  const { pool, seed } = input;
  if (new Set(pool.map((m) => m.id)).size !== pool.length) throw new Error('The same person is in the pool twice');

  // A link counts even if only the rider's or driver's own record mentions it.
  const linkedToParty = new Set(pool.filter((m) => m.id === input.riderId || m.id === input.driverId).flatMap((m) => m.linkedTo));
  const able = pool.filter((m) => eligible(m, input) && !linkedToParty.has(m.id));

  const neededCount = rules.minEligiblePerSeat * rules.seats;
  if (able.length < neededCount) return { ok: false, reason: 'pool_too_small', eligibleCount: able.length, neededCount };

  const ranked = able
    .map((m) => ({ reviewerId: m.id, role: m.role, rank: rankOf(seed, input, m.id) }))
    .sort((a, b) => (a.rank < b.rank ? -1 : 1));
  const total = rules.seats * rules.invitesPerSeat;
  const firstOf = (role: Role) => ranked.filter((m) => m.role === role).slice(0, total / 2);
  const chosen = withFill([...firstOf('rider'), ...firstOf('driver')], ranked, total);
  return { ok: true, invites: ranked.filter((m) => chosen.has(m)).map(({ reviewerId, role }, order) => ({ reviewerId, role, order })) };
}

/**
 * Seats for the people who said yes, by draw order. Answering fast never helps: call this once everyone has answered
 * or the seating time is ending, not as answers arrive. Empty seats of one role go to the next people drawn.
 */
export function seatPanel(invites: readonly Invite[], acceptedIds: Iterable<string>): string[] {
  const accepted = new Set(acceptedIds);
  const willing = invites.filter((i) => accepted.has(i.reviewerId)).sort((a, b) => a.order - b.order);
  const firstOf = (role: Role, count: number) => willing.filter((i) => i.role === role).slice(0, count);
  const reserved = [...firstOf('rider', rules.riderSeats), ...firstOf('driver', rules.driverSeats)];
  const seated = withFill(reserved, willing, rules.seats);
  return willing.filter((i) => seated.has(i)).map((i) => i.reviewerId);
}

function withFill<T>(reserved: readonly T[], inOrder: readonly T[], size: number): Set<T> {
  const chosen = new Set(reserved);
  for (const item of inOrder) if (chosen.size < size) chosen.add(item);
  return chosen;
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
