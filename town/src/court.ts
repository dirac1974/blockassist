import { randomBytes } from 'node:crypto';
import { RULES, clockMs, step, type Ride, type RideEvent, type Role, type VoteChoice } from '@blockassist/core';
import { neighborVote } from '../../app/src/adapters/sim/panels';
import type { Script, Sim } from '../../app/src/adapters/sim/sim';
import type { Entry } from '../../app/src/adapters/sim/world';
import { RideError } from '../../app/src/ports';
import type { NoDraw, Told } from '../protocol';
import type { Numbers } from './beacons';
import type { Outcome } from './chain';
import type { Founded } from './found';
import { caseFile, drawTimes } from './stories';
import { ComputeBudgetProgram, ids, sdk, sha256, PublicKey, type Keypair, type TransactionInstruction } from './solana';

// The neighbors. Who is asked, who gets a seat, when votes may be opened and what they decide follows the jury program,
// with drand's public numbers; the ride itself goes on under the same core rules as everywhere. Both have to agree.

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const { panel: rules } = RULES;

/** For tests only: fixes what the played neighbors would otherwise decide by chance. */
export interface NeighborScript {
  saysYes?: (place: number, round: number) => boolean;
  votes?: (seat: number, round: number) => VoteChoice | null; // null: has a seat, but never answers
  opens?: (seat: number, round: number) => boolean;
}

interface Secret { vote: number; salt: Uint8Array }
interface Round {
  round: 0 | 1;
  ref: { ride: PublicKey; disputedAt: bigint; round: number };
  key: string; // of the panel's account
  beacon: bigint;
  signature: Buffer; // drand's, which decided this draw
  invited: (string | null)[]; // by place
  fifthSeat: Role;
  claimed: boolean[];
  reviewers: string[]; // by seat, once they are given out
  sealed: (string | null)[]; // what the chain has of each vote, in hex
  opened: (number | null)[];
  secrets: (Secret | null)[]; // of the played neighbors. The person's is on their phone
  opening: boolean; // votes may be opened
  redrawBeacon: bigint | null;
  claimBy: number;
  sealBy: number;
  openBy: number;
  tasks: Due[];
}
export interface Due {
  at: number;
  run: () => void | Promise<void>;
  ends?: string; // the ride of which this is a limit that nobody is told about
  stops?: boolean; // the person's phone has something to send now, so no more time passes before it has heard of this
}
interface Claim { who: string; ride: string; key: string; round: number; at: number; busyUntil: number }

export interface CourtHost {
  me: string;
  payer: Keypair;
  lists: Founded['lists'];
  numbers: Numbers;
  sim: Sim;
  script: Script & NeighborScript;
  screenOffset: number;
  time(): number;
  keyFor(who: string): Keypair;
  partiesOf(entry: Entry): { ride: PublicKey; rider: PublicKey; driver: PublicKey };
  /** Now, after everything that has happened before. */
  send(ride: string, instructions: TransactionInstruction[]): Promise<Outcome>;
  queue(ride: string, instructions: TransactionInstruction[], ...signers: Keypair[]): void;
  put(entry: Entry, ride: Ride): void;
  tick(entry: Entry): void;
  say(ride: string, told: Told): void;
  changed(keys: string[]): void;
}

export type Court = ReturnType<typeof createCourt>;

const VOTES: readonly VoteChoice[] = [...(rules.choicesBps as VoteChoice[]), 'cannot_tell'];
const WRONG_BEACON = 6011;
const keyOf = (key: string): PublicKey => new PublicKey(key);
const seconds = (ms: number): bigint => BigInt(ms / SECOND);
const some = (n: number | bigint): number => Number(n) * SECOND;

export function createCourt(host: CourtHost) {
  const { me, payer, sim, script, numbers, lists } = host;
  const { chance } = sim;
  const rounds = new Map<string, Round[]>(); // by ride
  let claims: Claim[] = [];
  const tries = new Map<string, number>(); // by ride: how often the number for the draw that is due was asked for
  const by = { signer: payer.publicKey };
  const roundsOf = (entry: Entry): Round[] => rounds.get(entry.ride.id) ?? [];
  const phaseOf = ({ ride }: Entry) => (ride.state === 'panel' ? ride.problem!.panel! : null);
  /** The round at work, or undefined before the first draw, between two rounds and after the end. */
  const current = (entry: Entry): Round | undefined => {
    const panel = phaseOf(entry);
    return panel && (panel.phase === 'seating' || panel.phase === 'voting') ? roundsOf(entry)[panel.round] : undefined;
  };
  const isParty = (entry: Entry): boolean => entry.side !== 'reviewer';
  /** The person takes part, as rider, driver or neighbor: only then do they hear of it. */
  const knows = (entry: Entry): boolean => isParty(entry) || roundsOf(entry).some((r) => r.invited.includes(me));

  function apply(entry: Entry, event: RideEvent, at = host.time()): Ride {
    const result = step(entry.ride, event, at);
    if (!result.ok) throw new RideError(result.error);
    return result.ride;
  }

  function until(ride: Ride, phaseEndsAt: number): Ride {
    const problem = ride.problem!;
    return { ...ride, problem: { ...problem, panel: { ...problem.panel!, phaseEndsAt } }, stateDeadlineAt: phaseEndsAt };
  }

  // --- The draw ---

  const beaconOf = (entry: Entry): bigint => roundsOf(entry).at(-1)?.redrawBeacon ?? sdk.firstDrawBeacon(seconds(entry.ride.problem!.reportedAt));

  /** Draws this round, or says what is missing for it. Nobody chooses anything here: the number is fixed by the time. */
  async function draw(entry: Entry): Promise<NoDraw | 'waiting' | null> {
    const { id, problem } = entry.ride;
    const now = host.time();
    const before = roundsOf(entry);
    const round = before.length as 0 | 1;
    if (now > drawTimes(problem!.reportedAt).last) return 'too_late';
    const number = beaconOf(entry);
    const beacon = await numbers.soon(Number(number));
    if (!beacon) return 'waiting';
    if ('missing' in beacon) return beacon.missing;
    const { signature } = beacon;
    const { ride, rider, driver } = host.partiesOf(entry);
    const ref = { ride, disputedAt: seconds(problem!.reportedAt), round };
    const outcome = await host.send(id, [
      ComputeBudgetProgram.setComputeUnitLimit({ units: sdk.DRAW_COMPUTE_UNITS }),
      sdk.drawPanelIx(ids, { ...ref, payer: payer.publicKey, signature, pool: lists.epoch, nextPool: null }),
    ]);
    if (!outcome.ok) {
      if (outcome.old || outcome.program !== String(ids.jury) || outcome.error !== WRONG_BEACON) throw new Error(`the chain refused a draw: ${outcome.old ? 'old blockhash' : outcome.reason}`);
      numbers.wrong(Number(number));
      return 'offline';
    }
    const drawn = sdk.repeatDraw(sha256, {
      signature, ride, parties: { rider, driver, payer: payer.publicKey }, disputedAt: ref.disputedAt, pool: lists,
      firstRound: before[0] ? before[0].invited.map((k) => (k === null ? null : keyOf(k))) : null,
    });
    const claimBy = now + clockMs('panelSeating');
    const sealBy = claimBy + clockMs('panelVoting');
    const openBy = sealBy + clockMs('panelOpening');
    const r: Round = {
      round, ref, key: sdk.panelPda(ids, ref).toBase58(), beacon: number, signature, invited: drawn.invited.map((k) => k && k.toBase58()), fifthSeat: drawn.fifthSeat,
      claimed: Array<boolean>(10).fill(false), reviewers: [], sealed: Array(5).fill(null), opened: Array(5).fill(null), secrets: Array(5).fill(null),
      opening: false, redrawBeacon: round === 0 ? sdk.beaconAt(seconds(openBy) + sdk.REDRAW_AFTER_SECS) : null, claimBy, sealBy, openBy, tasks: [],
    };
    const known = knows(entry);
    rounds.set(id, [...before, r]);
    host.put(entry, until({ ...entry.ride, problem: { ...problem!, panel: { round, phase: 'seating', seats: [], phaseEndsAt: claimBy } } }, claimBy));
    if (knows(entry)) {
      // Somebody asked in the second round has not heard of the first, which is part of this draw.
      for (const x of known ? [r] : roundsOf(entry)) {
        host.changed([id, x.key]);
        host.say(id, { what: 'drawn', round: x.round, signature: x.signature.toString('base64') });
      }
    }
    r.invited.forEach((who, place) => {
      if (who === null) return;
      if (who === me) host.say(id, { what: 'invited', round, file: caseFile(entry, host.screenOffset) });
      else if (script.saysYes?.(place, round) ?? chance.happens(0.85)) later(r, 10 * MINUTE, 10 * HOUR, claimBy, () => claim(entry, r, place));
    });
    return null;
  }

  function later(r: Round, from: number, to: number, before: number, run: () => void): void {
    r.tasks.push({ at: Math.min(host.time() + chance.between(from / SECOND, to / SECOND) * SECOND, before - SECOND), run });
  }

  /** Nobody can decide any more. The 7-day rule does. */
  function giveUp(entry: Entry, why: NoDraw): void {
    host.put(entry, apply(entry, { type: 'no_draw' }));
    if (knows(entry)) host.say(entry.ride.id, { what: 'no_draw', why });
  }

  async function drawOrGiveUp(entry: Entry): Promise<void> {
    const { id } = entry.ride;
    if (!tries.has(id)) { // what did not come long before the draw does not count
      numbers.ask(Number(beaconOf(entry)));
      tries.set(id, 1);
    }
    let why = await draw(entry);
    if (why && why !== 'waiting' && tries.get(id) === 1) { // asked twice: this decides for good
      numbers.ask(Number(beaconOf(entry)));
      tries.set(id, 2);
      why = await draw(entry);
    }
    if (why === 'waiting') return; // `due` leaves this draw out until the number has arrived or did not come
    tries.delete(id);
    if (why) giveUp(entry, why);
  }

  // --- Seats ---

  /** The program's limits: two seats at once, four in 30 days that are not settled. */
  function mayClaim(who: string): boolean {
    const mine = claims.filter((c) => c.who === who && c.at + 30 * DAY > host.time());
    return mine.length < rules.maxSeatsPer30Days && mine.filter((c) => c.busyUntil > host.time()).length < rules.maxOpenSeats;
  }

  function claimed(entry: Entry, r: Round, who: string): void {
    r.claimed[r.invited.indexOf(who)] = true;
    claims.push({ who, ride: entry.ride.id, key: r.key, round: r.round, at: host.time(), busyUntil: r.openBy });
  }

  function claim(entry: Entry, r: Round, place: number): void {
    const who = r.invited[place]!;
    if (!mayClaim(who)) return;
    const key = host.keyFor(who);
    host.queue(entry.ride.id, [sdk.claimSeatIx(ids, { ...r.ref, payer: payer.publicKey, reviewer: key.publicKey })], key);
    claimed(entry, r, who);
  }

  function release(entry: Entry, which: (c: Claim) => boolean): void {
    const { id } = entry.ride;
    const gone = claims.filter((c) => c.ride === id && which(c));
    claims = claims.filter((c) => !gone.includes(c));
    for (let i = 0; i < gone.length; i += 5) {
      host.queue(id, gone.slice(i, i + 5).map((c) => sdk.releaseClaimIx(ids, { ...by, reviewer: keyOf(c.who), panel: keyOf(c.key), ride: keyOf(id) })));
    }
  }

  function giveSeats(entry: Entry, r: Round): void {
    r.tasks = [];
    const places = sdk.seatOrder(r.claimed, r.fifthSeat);
    if (places.length < rules.quorum) {
      failed(entry, r, apply(entry, { type: 'tick' }));
      return release(entry, (c) => c.round === r.round);
    }
    r.reviewers = places.map((place) => r.invited[place]!);
    host.queue(entry.ride.id, [sdk.seatPanelIx(ids, { ...r.ref, ...by })]);
    entry.ride = apply(entry, { type: 'panel_seated', seats: r.reviewers.map((reviewerId) => ({ reviewerId, simulated: reviewerId !== me })) }, r.claimBy - 1);
    // The core knows no time of its own for opening. Until then nobody's vote is known, here as on the chain.
    host.put(entry, until(apply(entry, { type: 'tick' }), r.openBy));
    release(entry, (c) => c.round === r.round && !r.reviewers.includes(c.who));
    const waitsForMe = r.reviewers.includes(me);
    r.reviewers.forEach((who, seat) => {
      if (who === me) return;
      const choice = script.votes ? script.votes(seat, r.round) : chance.happens(0.06) ? null : neighborVote(sim, entry, seat);
      if (choice === null) return;
      r.secrets[seat] = { vote: VOTES.indexOf(choice), salt: randomBytes(32) };
      later(r, waitsForMe ? 30 * HOUR : HOUR, waitsForMe ? 47 * HOUR : 40 * HOUR, r.sealBy, () => seal(entry, r, seat));
    });
  }

  // --- Votes ---

  function seal(entry: Entry, r: Round, seat: number): void {
    if (r.sealed[seat]) return;
    const key = host.keyFor(r.reviewers[seat]!);
    const { vote, salt } = r.secrets[seat]!;
    const commitment = sha256(sdk.voteCommitmentBytes(ids, { ...r.ref, reviewer: key.publicKey, vote, salt }));
    host.queue(entry.ride.id, [sdk.commitVoteIx(ids, { ...r.ref, reviewer: key.publicKey, commitment })], key);
    sealed(entry, r, seat, commitment);
  }

  function sealed(entry: Entry, r: Round, seat: number, commitment: Buffer): void {
    r.sealed[seat] = commitment.toString('hex');
    if (r.reviewers.every((_, i) => r.sealed[i])) openUp(entry, r);
  }

  /** Every vote is in, or the time for voting is over. Now, and not before, votes can be opened. */
  function openUp(entry: Entry, r: Round): void {
    r.opening = true;
    r.tasks = [];
    for (const [seat, who] of r.reviewers.entries()) {
      if (!r.sealed[seat]) decide(entry, r, { type: 'recuse', reviewerId: who }); // too late to vote
      if (current(entry) !== r) return;
    }
    r.reviewers.forEach((who, seat) => {
      if (who === me || !r.sealed[seat] || !(script.opens?.(seat, r.round) ?? chance.happens(0.98))) return;
      later(r, 10 * SECOND, 60 * SECOND, r.openBy, () => {
        const { vote, salt } = r.secrets[seat]!;
        host.queue(entry.ride.id, [sdk.openVoteIx(ids, { ...r.ref, ...by, seat, vote, salt })]);
        opened(entry, r, seat, vote);
      });
    });
  }

  function opened(entry: Entry, r: Round, seat: number, vote: number): void {
    r.opened[seat] = vote;
    if (current(entry) === r) decide(entry, r, { type: 'vote', reviewerId: r.reviewers[seat]!, choice: VOTES[vote]!, reason: null });
  }

  /** One more thing known about the votes. The core says whether that settles the ride or ends the round. */
  function decide(entry: Entry, r: Round, event: RideEvent): void {
    const after = apply(entry, event);
    if (after.settlement) {
      host.queue(entry.ride.id, [sdk.finalizePanelIx(ids, { ...r.ref, ...by })]);
      host.put(entry, after);
    } else if (after.problem!.panel!.phase !== 'voting') failed(entry, r, after);
    else host.put(entry, after);
  }

  /** This round has not decided. The next one waits for its own number, which was fixed with the first draw. */
  function failed(entry: Entry, r: Round, after: Ride): void {
    r.tasks = [];
    if (r.round >= rules.maxRedraws) return host.put(entry, after);
    // The core counts the second draw from the report. The program counts it from this panel, which may have been drawn later.
    const nextAt = r.openBy + some(sdk.REDRAW_AFTER_SECS);
    const problem = after.problem!;
    host.put(entry, until({ ...after, problem: { ...problem, panel: { round: r.round + 1, phase: 'waiting', seats: [], phaseEndsAt: nextAt } } }, nextAt));
    if (nextAt > drawTimes(problem.reportedAt).last) giveUp(entry, 'too_late');
  }

  /**
   * All have sealed early, so the others open already. The person's phone waits until the time for sealing is over, whatever the
   * seals say, and also if the others' votes have ended this round by then.
   */
  const opensLater = (r: Round): boolean => r.opening && r.opened[r.reviewers.indexOf(me)] === null && host.time() < r.sealBy;

  // --- The town's side ---

  return {
    knows, draw, mayClaim,
    /** They have said yes to a panel that still needs them. */
    isNeeded: (who: string): boolean => claims.some((c) => c.who === who && c.busyUntil > host.time()),
    /** The ride goes to neighbors now. */
    begin(entry: Entry): void {
      if (isParty(entry)) return numbers.ask(Number(beaconOf(entry)));
      // A practice problem waits until somebody asks for its draw, as long as there is time.
      entry.ride = until(entry.ride, drawTimes(entry.ride.problem!.reportedAt).last);
    },
    /** A draw whose time has come, but whose number is still on its way: which number, and how long the draw can wait. */
    late: (entry: Entry): { ride: string; number: number; last: number } | null => {
      const { id, problem } = entry.ride;
      if (!tries.has(id) || current(entry)) return null;
      const number = Number(beaconOf(entry));
      return numbers.isAsking(number) ? { ride: id, number, last: drawTimes(problem!.reportedAt).last } : null;
    },
    numberOf: (entry: Entry): number => Number(beaconOf(entry)),
    /** What comes next, for a ride with neighbors. */
    due(entry: Entry): Due[] {
      const panel = phaseOf(entry);
      if (!panel) return [];
      const toOpen: Due[] = roundsOf(entry).filter(opensLater).map((r) => ({ at: r.sealBy, ends: entry.ride.id, stops: true, run: () => {} }));
      return [...toOpen, ...this.next(entry, panel)];
    },
    next(entry: Entry, panel: NonNullable<ReturnType<typeof phaseOf>>): Due[] {
      const at = panel.phaseEndsAt;
      const r = current(entry);
      const ends = entry.ride.id;
      if (panel.phase === 'failed') return [{ at, run: () => host.tick(entry) }];
      if (!r && tries.has(entry.ride.id) && numbers.isAsking(Number(beaconOf(entry)))) return [];
      if (!r) return [{ at, run: () => (isParty(entry) || panel.round > 0 ? drawOrGiveUp(entry) : giveUp(entry, 'too_late')) }];
      const stops = r.reviewers.includes(me) || r.claimed[r.invited.indexOf(me)] === true;
      const tasks: Due[] = r.tasks.map((t) => ({ at: t.at, run: () => { r.tasks = r.tasks.filter((x) => x !== t); return t.run(); } }));
      if (panel.phase === 'seating') return [...tasks, { at, ends, stops, run: () => giveSeats(entry, r) }];
      return [...tasks, r.opening ? { at: r.openBy, ends, run: () => decide(entry, r, { type: 'tick' }) } : { at: r.sealBy, ends, stops, run: () => openUp(entry, r) }];
    },
    over: (entry: Entry): void => release(entry, () => true),
    forget: (id: string): void => { rounds.delete(id); tries.delete(id); },
    /** Changes with everything a neighbor would want to stop for. */
    news(entry: Entry): string {
      return `${current(entry)?.opening} ${roundsOf(entry).some(opensLater)}`;
    },
    invites: (entry: Entry): boolean => current(entry)?.invited.includes(me) ?? false,

    /** The person's own calls. `find` answers with the panel this is about, if it is one the person was invited to. */
    find(entries: Iterable<Entry>, key: string): Entry | undefined {
      return [...entries].find((e) => roundsOf(e).some((r) => r.key === key && r.invited.includes(me)));
    },
    happened(entry: Entry, call: 'claim_seat' | 'commit_vote' | 'open_vote', key: string, args: Buffer): void {
      const r = roundsOf(entry).find((x) => x.key === key)!;
      if (call === 'claim_seat') return claimed(entry, r, me);
      if (call === 'open_vote') return opened(entry, r, args[0]!, args[1]!);
      const mine = r.reviewers.indexOf(me);
      // The others had left the person time to think. Now they answer too.
      r.tasks = [];
      r.secrets.forEach((s, seat) => { if (s && !r.sealed[seat]) later(r, 12 * SECOND, 60 * SECOND, r.sealBy, () => seal(entry, r, seat)); });
      sealed(entry, r, mine, args.subarray(0, 32));
    },

    /** The accounts of the rounds, and where they differ from what this record says. */
    keysOf: (entry: Entry): string[] => roundsOf(entry).map((r) => r.key),
    differences(entry: Entry, accounts: (Buffer | null)[]): string[] {
      return roundsOf(entry).flatMap((r, i) => {
        const data = accounts[i];
        if (!data) return [`round ${i}: no panel on the chain`];
        const p = sdk.decodePanel(data);
        const five = <T>(list: readonly T[]): (T | null)[] => Array.from({ length: 5 }, (_, seat) => list[seat] ?? null);
        const pairs: Record<string, [unknown, unknown]> = {
          from: [[lists.epoch, r.beacon].join(), [p.pool, p.beacon].join()],
          invited: [r.invited.join(), p.invited.map((k) => k && k.toBase58()).join()],
          fifthSeat: [r.fifthSeat, p.fifthSeat],
          claimed: [r.claimed.join(), p.claimed.join()],
          reviewers: [five(r.reviewers).join(), p.reviewers.map((k) => k && k.toBase58()).join()],
          sealed: [r.sealed.join(), p.commitments.map((c) => c && Buffer.from(c).toString('hex')).join()],
          opened: [r.opened.join(), p.votes.join()],
          times: [[r.claimBy, r.sealBy, r.openBy].join(), [p.claimDeadline, p.commitDeadline, p.openingDeadline].map(some).join()],
          redraw: [r.redrawBeacon, p.redrawBeacon],
        };
        return Object.entries(pairs).filter(([, [ours, chain]]) => ours !== chain).map(([name, [ours, chain]]) => `round ${i} ${name}: ${String(ours)} here, ${String(chain)} on-chain`);
      });
    },
  };
}
