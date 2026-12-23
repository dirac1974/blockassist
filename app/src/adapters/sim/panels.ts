import { RULES, drawPanel, refundFor, seatPanel } from '@blockassist/core';
import type { Bps, PoolMember, Ride, VoteChoice } from '@blockassist/core';
import { NEIGHBORS } from './cast';
import type { Sim } from './sim';
import { STORIES } from './cases.data';
import { myId, type Entry } from './world';

const DAY = 86_400_000;
const SEATS = RULES.panel.seats;

/** The neighbors as they are now: how many open cases they have, and how many they took in the last 30 days. */
function poolNow(sim: Sim): PoolMember[] {
  const world = sim.world();
  const open = world.entries.flatMap((e) => (e.ride.state === 'panel' ? e.ride.problem?.panel?.seats ?? [] : []));
  return (sim.script.pool ?? NEIGHBORS).map((member) => ({
    ...member,
    openSeats: member.openSeats + open.filter((s) => s.reviewerId === member.id).length,
    seatsLast30Days: member.seatsLast30Days + (world.seatLog[member.id] ?? []).filter((at) => at > sim.time() - 30 * DAY).length,
  }));
}

/** Asks neighbors for this round. False if the rules say there are too few of them. */
export function invite(sim: Sim, entry: Entry, round: number): boolean {
  const { ride } = entry;
  const draw = drawPanel({
    caseId: ride.id, riderId: ride.rider.id, driverId: ride.driver!.id, round,
    earlier: entry.invited, seed: sim.chance.code(), pool: poolNow(sim),
  });
  if (!draw.ok) {
    entry.accepted = [];
    return false;
  }
  const yes = draw.invites.filter(() => sim.script.neighborSaysYes ?? sim.chance.happens(0.85)).map((i) => i.reviewerId);
  entry.accepted = seatPanel(draw.invites, yes);
  entry.invited = [...entry.invited, ...draw.invites.map((i) => i.reviewerId)];
  return true;
}

/** Seats the neighbors who said yes. With `withMe`, one of the seats is for the person holding the phone. */
export function seat(sim: Sim, entry: Entry, withMe: boolean): void {
  const neighbors = entry.accepted.slice(0, withMe ? SEATS - 1 : SEATS);
  const log = sim.world().seatLog;
  for (const id of neighbors) log[id] = [...(log[id] ?? []).filter((at) => at > sim.time() - 30 * DAY), sim.time()];
  const seats = neighbors.map((reviewerId) => ({ reviewerId, simulated: true }));
  sim.perform(entry, { type: 'panel_seated', seats: withMe ? [{ reviewerId: myId(sim.world()), simulated: false }, ...seats] : seats });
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
