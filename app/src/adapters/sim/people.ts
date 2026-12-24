import { RULES, pinMatches, refundFor, signWordFor, suggestRefund } from '@blockassist/core';
import type { Cents, Ride, Role } from '@blockassist/core';
import { drawNeighbors, neighborVote, neighborsCanDecide, releaseClaims, supportedShare } from './panels';
import type { Sim } from './sim';
import { legEnd, metersLeft, pickupLeg, tripLeg } from './travel';
import { answerWords, complaintWords } from './words';
import type { Entry, Task } from './world';

const otherSide = (entry: Entry): Role => (entry.side === 'rider' ? 'driver' : 'rider');
const MOST_ANSWERS = 3;

/** Called each time a ride reaches a new stage: what will the simulated people do in it? */
export function plan(sim: Sim, entry: Entry): void {
  const { ride, side } = entry;
  const at = (time: number, what: Task['do']) => entry.tasks.push({ at: time, do: what });
  switch (ride.state) {
    case 'searching':
      if (side === 'rider' && entry.driver) sim.later(entry, 'accept', 3, 6);
      return;
    case 'on_the_way':
      entry.leg = pickupLeg(entry, sim.time(), sim.chance);
      if (side === 'rider') at(legEnd(entry.leg), 'arrive');
      return;
    case 'arrived':
      entry.leg = null;
      if (side === 'rider') {
        sim.later(entry, 'type_number', 8, 12); // time to find the number and read it out
        at(ride.arrivedAt! + RULES.clocks.driverMayLeaveAfter * 1000, 'leave');
      } else if (side === 'driver') sim.later(entry, 'read_number', 2, 4);
      return;
    case 'in_trip':
      entry.leg = tripLeg(entry, sim.time());
      if (side === 'rider') at(legEnd(entry.leg), 'end');
      return;
    case 'ended':
      entry.leg = null;
      if (side === 'driver') planRiderAfterwards(sim, entry);
      return;
    case 'agreeing':
      if (side !== 'reviewer' && ride.problem!.reportedBy === side) sim.later(entry, 'answer', 8, 16);
      return;
    case 'panel':
      planPanel(sim, entry);
      return;
    default:
      entry.leg = null;
      if (entry.file?.mine === 'invited') entry.file.mine = 'gone'; // it was decided without this person
  }
}

function planRiderAfterwards(sim: Sim, entry: Entry): void {
  if (suggestRefund(entry.ride)) return sim.later(entry, 'complain', 8, 15);
  const says = sim.script.riderAfterwards ?? (sim.chance.happens(0.75) ? 'all_good' : 'silent');
  if (says === 'all_good') sim.later(entry, 'all_good', 8, 20);
}

function planPanel(sim: Sim, entry: Entry): void {
  const panel = entry.ride.problem!.panel!;
  releaseClaims(entry);
  if (entry.file) entry.file.mine = 'gone'; // after the group this person was in, others are asked
  switch (panel.phase) {
    case 'waiting':
      if (!neighborsCanDecide(sim)) sim.later(entry, 'no_draw', 0, 0);
      return;
    case 'seating':
      if (drawNeighbors(sim, entry)) sim.later(entry, 'seat', 12, 25);
      else sim.later(entry, 'no_draw', 0, 0);
      return;
    case 'voting':
      askForVotes(sim, entry);
  }
}

/** Everybody simulated who has a seat and has not answered yet does so within a minute. */
export function askForVotes(sim: Sim, entry: Entry): void {
  entry.tasks = entry.tasks.filter((t) => t.do !== 'vote');
  for (const s of entry.ride.problem!.panel!.seats) if (s.simulated && s.vote === null) sim.later(entry, 'vote', 12, 60, s.reviewerId);
}

export function carryOut(sim: Sim, entry: Entry, task: Task): void {
  const { ride } = entry;
  const by = otherSide(entry);
  switch (task.do) {
    case 'accept': return accept(sim, entry);
    case 'arrive': return sim.perform(entry, { type: 'driver_arrives', by: 'driver' });
    case 'type_number': return typeNumber(sim, entry);
    case 'read_number': entry.numberRead = true; return;
    case 'leave': return sim.perform(entry, { type: 'cancel', by: 'driver' });
    case 'give_up': return sim.perform(entry, { type: 'cancel', by: 'rider' });
    case 'end': return sim.perform(entry, { type: 'end', by: 'driver', metersFromDropoff: metersLeft(entry, sim.time(), sim.chance) });
    case 'all_good': return sim.perform(entry, { type: 'all_good', by: 'rider' });
    case 'complain': return complain(sim, entry);
    case 'answer': return answer(sim, entry, by);
    case 'answer_note':
      return say(sim, entry, by);
    case 'no_draw': return sim.perform(entry, { type: 'no_draw' });
    case 'seat': return sim.perform(entry, { type: 'panel_seated', seats: entry.accepted.slice(0, RULES.panel.seats).map((reviewerId) => ({ reviewerId, simulated: true })) });
    case 'vote': {
      const seats = ride.problem!.panel!.seats;
      const choice = neighborVote(sim, entry, seats.findIndex((s) => s.reviewerId === task.neighbor));
      if (choice !== null) sim.perform(entry, { type: 'vote', reviewerId: task.neighbor!, choice, reason: null });
    }
  }
}

function accept(sim: Sim, entry: Entry): void {
  sim.perform(entry, {
    type: 'driver_accepts', by: 'driver', driver: entry.driver!, signWord: signWordFor(entry.ride.id),
    promisedPickupAt: sim.time() + entry.pickupMinutes * 60_000,
  });
}

function typeNumber(sim: Sim, entry: Entry): void {
  const tries = entry.ride.pinAttempts;
  const typed = sim.script.typesNumber?.(entry.number, tries) ?? entry.number;
  sim.perform(entry, { type: 'pin_tried', by: 'driver', matches: pinMatches(typed, entry.number) });
  if (entry.ride.state === 'arrived' && tries + 1 < RULES.start.maxPinAttempts) sim.later(entry, 'type_number', 4, 7);
}

/** The person holding the phone drove, and something went wrong that the rider noticed. */
function complain(sim: Sim, entry: Entry): void {
  const suggestion = suggestRefund(entry.ride)!;
  const fare = entry.ride.quote.totalCents;
  const asked = Math.min(fare, roundUp(suggestion.refundCents * (sim.chance.happens(0.5) ? 1 : 1.3)));
  const rule = suggestion.ruleId === 'ended_short' ? 'ended_short' : 'very_late';
  sim.perform(entry, {
    type: 'report', by: 'rider', kind: rule === 'ended_short' ? 'wrong_place' : 'very_late',
    askedCents: asked, statement: complaintWords(rule, sim.lang()),
  });
  // Offered as well as asked, so the driver can say yes with one tap.
  sim.perform(entry, { type: 'offer', by: 'rider', refundCents: asked });
}

const HALF_DOLLAR = 50;
const roundUp = (cents: number): Cents => Math.ceil(cents / HALF_DOLLAR) * HALF_DOLLAR;

/** The person holding the phone said or offered something: the other side will think about it. */
export function heard(sim: Sim, entry: Entry, action: string): void {
  // A lost item, or something the person only wants known: no money is asked for, so words are the whole answer.
  if (action === 'report' && entry.ride.state === 'ended') return sim.later(entry, 'answer_note', 8, 16);
  if (action !== 'offer' || entry.ride.state !== 'agreeing' || entry.answers >= MOST_ANSWERS) return;
  entry.tasks = entry.tasks.filter((t) => t.do !== 'answer');
  sim.later(entry, 'answer', 6, 14);
}

function say(sim: Sim, entry: Entry, by: Role): void {
  const { ride } = entry;
  const text = answerWords(by, ride.problem!.kind, suggestRefund(ride)?.ruleId ?? null, sim.lang());
  sim.perform(entry, { type: 'statement', by, text });
}

const lastOffer = (ride: Ride, by: Role): Cents | null => ride.problem!.offers.filter((o) => o.by === by).at(-1)?.refundCents ?? null;

type Reply = { say: 'yes' } | { say: 'nothing' } | { say: 'counter'; refundCents: Cents };

/**
 * Money first, then a few words the first time. The simulated side knows only what both phones know: the facts of the
 * ride, what was asked and what was offered.
 */
function answer(sim: Sim, entry: Entry, by: Role): void {
  const { ride } = entry;
  const theirs = lastOffer(ride, entry.side as Role);
  const wanted = theirs ?? ride.problem!.askedCents ?? 0;
  if (entry.answers === 0 && sim.script.answers !== 'silent') say(sim, entry, by);
  entry.answers += 1;
  const fair = refundFor(ride.quote.totalCents, supportedShare(ride));
  const reply = by === 'driver' ? driverReply(sim, ride, wanted, fair) : riderReply(sim, ride, wanted, fair);
  if (reply.say === 'nothing') return;
  const amount = reply.say === 'yes' ? wanted : reply.refundCents;
  if (reply.say === 'yes' && theirs !== null) sim.perform(entry, { type: 'accept_offer', by, refundCents: theirs });
  else sim.perform(entry, { type: 'offer', by, refundCents: amount });
}

function driverReply(sim: Sim, ride: Ride, wanted: Cents, fair: Cents): Reply {
  const { chance, script } = sim;
  const before = lastOffer(ride, 'driver') ?? 0;
  const reasonable = wanted <= Math.max(fair, before);
  const roll = chance.between(1, 100);
  const mood = script.answers ?? (roll <= (reasonable ? 80 : 10) ? 'agree' : roll <= (reasonable ? 90 : 60) ? 'counter' : 'silent');
  if (mood === 'agree') return { say: 'yes' };
  if (mood === 'silent') return { say: 'nothing' };
  const low = Math.max(before, Math.min(fair, wanted / 2));
  const refundCents = roundUp(low + (wanted - low) * (chance.between(10, 50) / 100));
  return refundCents >= wanted ? { say: 'yes' } : { say: 'counter', refundCents };
}

function riderReply(sim: Sim, ride: Ride, offered: Cents, fair: Cents): Reply {
  const { chance, script } = sim;
  if (script.answers === 'silent') return { say: 'nothing' };
  const hoped = lastOffer(ride, 'rider') ?? ride.problem!.askedCents ?? fair;
  const enough = offered >= hoped || offered >= fair * 0.9;
  if (script.answers === 'agree' || (script.answers !== 'counter' && enough)) return { say: 'yes' };
  if (script.answers !== 'counter' && chance.happens(0.35)) return { say: 'nothing' };
  const refundCents = Math.min(hoped, roundUp((offered + hoped) / 2));
  return refundCents <= offered ? { say: 'yes' } : { say: 'counter', refundCents };
}
