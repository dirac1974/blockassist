import { RULES } from '@blockassist/core';
import type { Sent } from '../../../../town/protocol';
import type { Lang } from '../../i18n/dictionary';
import { RideError, type ReviewDesk } from '../../ports';
import { communityTotals } from '../sim/community';
import type { Alone, Ballots } from './ballots';
import { UNANSWERED } from '../sim/cases';
import { MOST, isOpen, myPanel, nextMove, nextTime, reviewCase, takesPlace, type Move } from './cases';
import { fromBase64, type Address } from './chain/bytes';
import { VOTES, claimSeat, commitVote, openVote, panelAddress, sealOf, type ChainPanel } from './chain/jury';
import type { Instruction } from './chain/message';
import { NotGenuine } from './chain/accounts';
import { JURY } from './chain/programs';
import type { TownEngine } from './engine';
import { TownError, type Link } from './link';
import { chainRide } from './view';
import type { Ballot, Case } from './world';

// The person as a neighbor. One tap says yes and gives the answer. Vote and salt are saved on this phone first; it then
// asks for a seat, seals the vote when the seats are given out, and opens it when the program allows that, by itself, as
// long as the app is open. What is sent when follows only from the panel's account, so nothing is sent twice.

const CLOSED_SHOWN = 10;
const PASSED_KEPT = 50;
const ASK_AGAIN = 60_000; // on the clock on the wall
const TOO_MANY_SEATS = 6019;
const STILL_VOTING = 6005;

export type Neighbor = ReturnType<typeof createNeighbor>;

export function createNeighbor(engine: TownEngine, link: Link, ballots: Ballots, alone: Alone, randomBytes: (length: number) => Uint8Array, language: () => Lang) {
  const { world } = engine;
  const now = (): number => engine.chainNow() / 1000;
  const find = (id: string): Case | undefined => world().cases.find((c) => c.id === id);
  const shown = (): Case[] => world().cases.filter((c) => !c.left && (c.ballot !== null || isOpen(c, engine.me(), now())));
  let askAt = 0; // chain time when new cases can be drawn
  let askNotBefore = 0; // the same on the clock on the wall
  let asked = '';

  /** The answer counts from here on, for the screens too. */
  function note(one: Case, ballot: Ballot): void {
    if (one.ballot?.salt === ballot.salt && one.ballot.vote === ballot.vote) return;
    engine.change(() => {
      const current = find(one.id);
      if (!current) return;
      if (!current.ballot) world().creditCents += RULES.panel.reviewerCreditCents;
      current.ballot = ballot;
    });
  }

  const instructionFor = (move: Move, panel: ChainPanel, { vote, salt }: Ballot, me: Address, payer: Address): Instruction => {
    switch (move) {
      case 'claim': return claimSeat(payer, me, panel);
      case 'seal': return commitVote(me, panel, sealOf(panelAddress(panel), panel.round, me, vote, fromBase64(salt)));
      case 'open': return openVote(me, panel, panel.reviewers.indexOf(me), vote, fromBase64(salt));
    }
  };

  /** One thing after another in this tab, so that a skip and the news do not both send the same. */
  let last: Promise<unknown> = Promise.resolve();
  function inTurn<T>(doIt: () => Promise<T>): Promise<T> {
    const mine = last.then(doIt);
    last = mine.catch(() => {});
    return mine;
  }

  /** Sends whatever is to be sent now. The answer comes from the phone's own safe every time, never from this tab's memory. */
  async function goOn(id: string): Promise<void> {
    let taken: Move | null = null;
    for (let i = 0; i < 4; i += 1) {
      const me = engine.me();
      const one = find(id);
      const panel = one && myPanel(one);
      const ride = one && chainRide(one);
      if (!panel || !ride) return;
      const ballot = await ballots.read(panelAddress(panel), me);
      if (!ballot) return;
      const move = nextMove(panel, ride, ballot, me, now());
      if (!move || move === taken) return; // what the program has taken is not sent again, even if the account could not be read since
      if (move === 'open' && engine.told() < panel.sealBy) { // by this phone's own count only
        await engine.refresh([id]);
        if (engine.told() < panel.sealBy) return;
        continue;
      }
      const answer = await engine.once((payer) => instructionFor(move, panel, ballot, me, payer));
      if (move === 'open' && answer.sent === 'refused' && answer.program === JURY && answer.error === STILL_VOTING) {
        engine.change(() => { find(id)!.tooEarly = true; }); // stays, so that the vote is not sent again after a while
        throw new NotGenuine('A vote was asked for before its time');
      }
      await engine.refresh([id]);
      if (answer.sent === 'done') taken = move;
      if (answer.sent !== 'refused') continue;
      const after = find(id);
      if (after && nextMove(myPanel(after)!, chainRide(after)!, ballot, me, now()) === move) throw new RideError(refusal(answer)); // else another tab was first
    }
  }

  /** Everything this phone owes to cases that were answered. Quiet about a town that is gone: that is on the screen already. */
  const work = (): Promise<void> => inTurn(async () => {
    const me = engine.me();
    for (const { id } of [...world().cases]) {
      const one = find(id);
      const panel = one && myPanel(one);
      const ride = one && chainRide(one);
      if (!panel || !ride) continue;
      if (ride.settledAt !== null) {
        if (one.ballot && !one.closed && engine.told() >= panel.openBy) await engine.refresh([id]);
        if (one.ballot && find(id)?.closed) await ballots.drop(panelAddress(panel), me); // it has been opened, or is of no use any more
        continue;
      }
      const ballot = await ballots.read(panelAddress(panel), me);
      if (ballot && panel.claimed[panel.invited.indexOf(me)]) note(one, ballot); // given in another tab, or just before this one was closed
      if (find(id)?.ballot) await goOn(id).catch(ignoreRefusals);
    }
    tidy();
    if (roomFor() !== null) await alone('case', seek);
  });

  /** Lets go of what was never answered and of what was decided long ago. There may still be news of a case for a while. */
  function tidy(): void {
    const { cases } = world();
    const closed = cases.filter((c) => c.ballot && c.closed).slice(0, -CLOSED_SHOWN);
    const passed = cases.filter((c) => c.left).slice(0, -PASSED_KEPT);
    const missed = cases.filter((c) => c.file && c.account !== null && !c.ballot && !c.left && !isOpen(c, engine.me(), now()));
    if (closed.length + passed.length + missed.length === 0) return;
    engine.change(() => {
      for (const c of missed) c.left = true;
      world().cases = world().cases.filter((c) => !closed.includes(c) && !passed.includes(c));
      world().givenUp = [...world().givenUp, ...closed.map((c) => c.id)]; // or a tab that has slept would bring them back
    });
  }

  /** The cases that are open, in one line, if there is room for one more and something is new since the last time. */
  function roomFor(): string | null {
    const { me, town, cases } = world();
    const open = cases.filter((c) => !c.left && c.announced.settled === null && (!c.ballot || takesPlace(c, engine.me(), now())));
    if (!me?.onboarded || !town?.neighborsCanDecide || open.length >= MOST || open.filter((c) => !c.ballot).length >= UNANSWERED) return null;
    const state = open.map((c) => `${c.id}${c.ballot !== null}`).join();
    return state === asked && (engine.realNow() < askNotBefore || engine.chainNow() < askAt) ? null : state;
  }

  /** The person has something to decide whenever the program allows it, but only a few at a time, as in practice without a chain. */
  async function seek(): Promise<void> {
    await engine.hearNow(); // of a case that was found just before: in another tab, or by this one before it was closed
    const open = roomFor();
    if (open === null) return;
    asked = open;
    askNotBefore = engine.realNow() + ASK_AGAIN;
    askAt = 0;
    try {
      const { ride, nextAt } = await link.ask('findCase', { town: engine.townOf().number });
      if (ride) asked = ''; // the invitation comes with the news; then there may be room for one more
      else if (nextAt !== null) {
        askAt = nextAt;
        askNotBefore = 0;
      }
    } catch (error) {
      if (!(error instanceof TownError) || error.code === 'silent' || error.code === 'no_town') throw error;
    }
  }

  const review: ReviewDesk = {
    cases() {
      const eyes = { offset: engine.offset(), lang: language(), now: engine.chainNow() };
      const all = shown().reverse().flatMap((c) => reviewCase(c, eyes, engine.me()) ?? []);
      const closed = all.filter((c) => c.result).slice(0, CLOSED_SHOWN);
      const waiting = all.filter((c) => !c.result);
      return [...waiting.filter((c) => c.myVote === null), ...waiting.filter((c) => c.myVote !== null), ...closed];
    },
    /** The reason stays out of it: there is nowhere to send it before the votes are open, and nobody asks for it after. */
    vote: (caseId, choice) => alone('vote', async () => {
      const me = engine.me();
      if (!find(caseId) || find(caseId)!.left) throw new RideError('not_found');
      if (find(caseId)!.ballot) throw new RideError('already_voted');
      await engine.before(() => engine.refresh([caseId]));
      const one = find(caseId)!;
      if (!isOpen(one, me, now())) throw new RideError('not_allowed_now');
      const key = panelAddress(myPanel(one)!);
      const saidYes = (): boolean => { const panel = myPanel(find(caseId)!)!; return panel.claimed[panel.invited.indexOf(me)] === true; };
      const before = await ballots.read(key, me);
      if (before && saidYes()) { // another tab was first, or this one was closed just after saying yes
        note(one, before);
        throw new RideError('already_voted');
      }
      const mine = VOTES.indexOf(choice);
      const ballot = await ballots.keep(key, me, mine, randomBytes(32));
      const sent = await engine.before(() => inTurn(() => goOn(caseId))).then(() => null, (error: unknown) => error);
      if (sent) await engine.refresh([caseId]).catch(() => {}); // it may have arrived, and only the answer was lost
      if (!saidYes()) {
        // Nothing of the vote has been sent: it is sealed only by somebody who has a seat.
        await ballots.drop(key, me);
        throw sent ?? new RideError('not_allowed_now'); // the time to say yes ran out just now
      }
      note(find(caseId)!, ballot);
      if (ballot.vote !== mine) throw new RideError('already_voted');
    }),
    async recuse(caseId) {
      const one = find(caseId);
      if (!one || one.left) throw new RideError('not_found');
      if (one.ballot) throw new RideError('already_voted');
      engine.change(() => { find(caseId)!.left = true; }); // sends nothing: whoever does not say yes gets no seat
    },
    credits: () => world().creditCents,
    community: () => communityTotals([]),
  };

  return {
    review,
    work,
    /** The case that needs this phone first, and when (in milliseconds), so that no skip passes over it. */
    next(): { id: string; at: number } | null {
      const due = world().cases.flatMap((c) => { const at = nextTime(c, engine.me(), now()); return at === null ? [] : [{ id: c.id, at: at * 1000 }]; });
      return due.reduce<{ id: string; at: number } | null>((first, x) => (first && first.at <= x.at ? first : x), null);
    },
    seekNow(): void { asked = ''; askAt = 0; askNotBefore = 0; },
  };
}

const refusal = ({ error }: Extract<Sent, { sent: 'refused' }>): string => (error === TOO_MANY_SEATS ? 'too_many_cases' : 'not_allowed_now');
const ignoreRefusals = (error: unknown): void => { if (!(error instanceof RideError)) throw error; };
