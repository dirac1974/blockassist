import { RULES, canDraw, drawPanel, keyOf, listsOf, reasonsToMiss, refundFor, seatPanel } from '@blockassist/core';
import type { Bps, PoolMember, Ride, VoteChoice } from '@blockassist/core';
import { NEIGHBORS } from './cast';
import type { Sim } from './sim';
import { STORIES } from './cases.data';
import type { Claim, Entry } from './world';

const pool = (sim: Sim): readonly PoolMember[] => sim.script.pool ?? NEIGHBORS;

/** False if there are too few people on the lists. Then no problem can go to neighbors. */
export const neighborsCanDecide = (sim: Sim): boolean => canDraw(listsOf(pool(sim)));

/** The round whose panel is or was at work until just now, or null when no other one will come. */
function roundAtWork({ problem }: Ride): number | null {
  const { phase, round } = problem!.panel!;
  return phase === 'failed' ? null : phase === 'waiting' ? round - 1 : round;
}

/** The neighbors as they are now. As on-chain, a yes counts only while its problem is not settled. */
function poolNow(sim: Sim): PoolMember[] {
  const unsettled = sim.world().entries.filter((e) => e.ride.state === 'panel');
  const count = (id: string, counts: (claim: Claim, ride: Ride) => boolean) =>
    unsettled.reduce((n, e) => n + (e.claims ?? []).filter((c) => c.id === id && counts(c, e.ride)).length, 0);
  return pool(sim).map((member) => ({
    ...member,
    openSeats: member.openSeats + count(member.id, (c, ride) => c.round === roundAtWork(ride)),
    seatsLast30Days: member.seatsLast30Days + count(member.id, () => true),
  }));
}

/**
 * Draws ten neighbors and finds out who of them says yes. False if the lists are too short.
 * The random numbers are this phone's own. That is enough for practice, where nobody gains from choosing.
 */
export function drawNeighbors(sim: Sim, entry: Entry): boolean {
  const { id, rider, driver, problem } = entry.ride;
  const { round } = problem!.panel!;
  const now = poolNow(sim);
  const draw = drawPanel({
    randomness: sim.chance.bytes(), ride: keyOf(id), disputedAt: problem!.reportedAt, round, lists: listsOf(now),
    barred: [rider.id, driver!.id, ...entry.invited], // the rider is also the one who pays
  });
  if (!draw.ok) return false;
  const able = new Set(now.filter((m) => reasonsToMiss(m).length === 0).map((m) => m.id));
  const asked = draw.invites.map((i) => i.reviewerId);
  const yes = asked.filter((who) => able.has(who) && (sim.script.neighborSaysYes ?? sim.chance.happens(0.85)));
  entry.accepted = seatPanel(draw, yes);
  entry.invited = [...entry.invited, ...asked];
  entry.claims = [...(entry.claims ?? []), ...yes.map((who) => ({ id: who, round, seated: false }))];
  return true;
}

/** Once the seats are given out, a yes without a seat no longer counts for anything. */
export function releaseClaims(entry: Entry): void {
  const { phase, round, seats } = entry.ride.problem!.panel!;
  if (phase === 'seating') return;
  entry.claims = (entry.claims ?? [])
    .map((c) => (phase === 'voting' && c.round === round ? { ...c, seated: seats.some((s) => s.reviewerId === c.id) } : c))
    .filter((c) => c.seated);
}

/** The answer closest to what the facts of this ride support. */
function leaning(entry: Entry): Bps {
  const story = STORIES.find((s) => s.id === entry.file?.story);
  return story ? story.leans : supportedShare(entry.ride);
}

export function supportedShare(ride: Ride): Bps {
  const fare = ride.quote.totalCents;
  const suggested = ride.problem?.suggestion?.refundCents ?? 0;
  const choices = RULES.panel.choicesBps;
  return choices.find((bps) => refundFor(fare, bps) >= suggested) ?? choices.at(-1)!;
}

/** Most neighbors answer what the facts support or one step beside it, and a few see it quite differently. */
export function neighborVote(sim: Sim, entry: Entry, index: number): VoteChoice | null {
  if (sim.script.neighborVotes) return sim.script.neighborVotes(index);
  const choices = RULES.panel.choicesBps;
  const middle = choices.indexOf(leaning(entry));
  const roll = sim.chance.between(1, 100);
  if (roll <= 5) return 'cannot_tell';
  if (roll <= 12) return sim.chance.pick(choices) as VoteChoice;
  const step = roll <= 65 ? 0 : sim.chance.happens(0.5) ? 1 : -1;
  return choices[Math.min(choices.length - 1, Math.max(0, middle + step))] as VoteChoice;
}
