import { afterEach, describe, expect, it } from 'vitest';
import type { Call, Calls, Clock, NewsItem } from '../../../town/protocol';
import type { TownServices } from '../../src/adapters/town';
import { decodeRide, type ChainRide } from '../../src/adapters/town/chain/accounts';
import { Reader, addressBytes, fromBase64, toBase64, u64 } from '../../src/adapters/town/chain/bytes';
import { toUnits } from '../../src/adapters/town/chain/rides';
import { JURY } from '../../src/adapters/town/chain/programs';
import { genesisOf } from '../../src/adapters/town/genuine';
import { VOTES } from '../../src/adapters/town/chain/jury';
import type { Alone } from '../../src/adapters/town/ballots';
import { createLink, type Fetch } from '../../src/adapters/town/link';
import type { Ballot } from '../../src/adapters/town/world';
import type { ReviewCase } from '../../src/ports';
import idl from '../../../contracts/idl/jury.json';
import { memoryStorage, sharedStorage } from '../sim/helpers';
import { eventData, rideData } from './fakeTown';
import { begun, openPhone, skipUntil, until } from './phone';

/** A neighbor's vote against the real programs, with something between the phone and the town that listens, lies or loses answers. */
const url = process.env.TOWN_URL ?? 'http://127.0.0.1:1/town';
const wait = (ms: number) => new Promise<void>((done) => { setTimeout(done, ms); });

type Between = (call: Call, answer: unknown, ask: unknown) => unknown;
const LOST = Symbol('lost');
const NO_TOWN = Symbol('no town');

/** The one call of the jury program in a message, as anybody can read it. */
function juryCall(message: string): { name: string; args: Uint8Array } | null {
  const r = new Reader(fromBase64(message));
  r.take(3);
  const keys = Array.from({ length: r.u8() }, () => r.address());
  r.address();
  expect(r.u8()).toBe(1);
  if (keys[r.u8()] !== JURY) return null;
  r.take(r.u8());
  const data = r.take(r.u8());
  const name = idl.instructions.find((i) => toBase64(Uint8Array.from(i.discriminator)) === toBase64(data.slice(0, 8)))!.name;
  return { name, args: data.slice(8) };
}

/** `instead`: an answer that the town never gave, because it was not asked. */
function listener(between: Between = (_call, answer) => answer, instead: (call: Call, ask: unknown) => object | null = () => null) {
  const heard: { call: Call; body: string; jury: ReturnType<typeof juryCall> }[] = [];
  const listen: Fetch = async (to, init) => {
    const { call, ask } = JSON.parse(init.body) as { call: Call; ask: never };
    heard.push({ call, body: init.body, jury: call === 'send' ? juryCall((ask as Calls['send']['ask']).message) : null });
    const made = instead(call, ask);
    if (made) return { json: async () => ({ ok: made }) };
    const reply = await (await fetch(to, init)).json() as { ok?: unknown };
    const ok = 'ok' in reply ? between(call, reply.ok, ask) : undefined;
    if (ok === LOST) throw new TypeError('Failed to fetch');
    if (ok === NO_TOWN) return { json: async () => ({ error: { code: 'no_town' } }) };
    return { json: async () => ('ok' in reply ? { ok } : reply) };
  };
  const sent = (name: string) => heard.filter((h) => h.jury?.name === name).map((h) => h.jury!.args);
  return { link: createLink(url, listen), heard, sent };
}

describe.skipIf(!process.env.TOWN_URL)('a neighbor on the real programs', { timeout: 180_000 }, () => {
  const open: TownServices[] = [];
  const keep = (s: TownServices): TownServices => { open.push(s); return s; };
  const close = () => { for (const s of open.splice(0)) s.stop(); };
  afterEach(close);
  const find = (s: TownServices, id: string): ReviewCase | undefined => s.review.cases().find((c) => c.id === id);
  const ballots = (storage: ReturnType<typeof memoryStorage>): Ballot[] =>
    [...storage.data].flatMap(([key, text]) => (/vote|ballot/.test(key) ? [JSON.parse(text) as Ballot] : []));

  async function invited(s: TownServices): Promise<string> {
    const first = () => s.review.cases().find((c) => c.myVote === null && !c.result)?.id;
    for (let i = 0; i < 8; i += 1) {
      const id = await until(first, 2500).catch(() => null);
      if (id) return id;
      s.practice!.skipToNextDeadline(null);
    }
    throw new Error('never drawn');
  }
  const onward = async (s: TownServices, id: string, done: (c: ReviewCase) => boolean) => skipUntil(s, id, () => { const c = find(s, id); return !!c && done(c); });
  /** At the end: the vote was opened. Whether the group could decide is up to the others. */
  const OPENED = /^(seated|group_undecided)$/;
  /** New people, until one of them has said yes and got one of the five seats. */
  async function seated(vote: 2500 | 7500, between?: Between, instead?: Parameters<typeof listener>[1]) {
    for (let person = 0; person < 40; person += 1) {
      close();
      const storage = memoryStorage();
      const ears = listener(between, instead);
      const s = keep(await begun({ link: ears.link, storage }));
      const id = await invited(s);
      await s.review.vote(id, vote, 'a reason that nobody gets');
      await onward(s, id, (c) => c.seat !== 'waiting');
      if (find(s, id)!.seat === 'seated') return { s, id, storage, ...ears };
    }
    throw new Error('never one of the five');
  }

  it('has the answer on the phone before it says yes', async () => {
    const storage = memoryStorage();
    const kept: number[] = [];
    const { link } = listener((call, answer, ask) => {
      if (call === 'send' && juryCall((ask as Calls['send']['ask']).message)?.name === 'claim_seat') kept.push(ballots(storage).length);
      return answer;
    });
    const s = keep(await begun({ link, storage }));
    await s.review.vote(await invited(s), 7500, null);
    expect(kept).toEqual([1]);
  });

  it('goes on deciding while earlier answers wait for the others, with two cases to answer and six open at most', async () => {
    let [open, toAnswer] = [0, 0];
    for (let person = 0; person < 6 && (person < 3 || open < 3); person += 1) {
      close();
      const s = keep(await begun({ link: listener().link }));
      s.network.subscribe(() => {
        const now = s.review.cases().filter((c) => !c.result);
        open = Math.max(open, now.filter((c) => c.seat !== 'not_needed').length); // whoever got no seat is free again
        toAnswer = Math.max(toAnswer, now.filter((c) => c.myVote === null).length);
      });
      for (let i = 0; i < 5; i += 1) await s.review.vote(await invited(s), 5000, null);
    }
    expect(open).toBeGreaterThanOrEqual(3); // with two at once there never were
    expect(open).toBeLessThanOrEqual(6);
    expect(toAnswer).toBeLessThanOrEqual(2); // also while an invitation is on its way
  });

  /** Never a third case on any phone. Two must be there only where the draws found two: they are up to chance, and may choose nobody here twice. */
  function expectTwo(phones: { found: number; most: number }[]): void {
    for (const { most } of phones) expect(most).toBeLessThanOrEqual(2);
    for (const { found, most } of phones) if (found >= 2) expect(most, `drawn ${found} times`).toBe(2);
  }

  it('asks for no third case when the app was closed while one was looked for', async () => {
    expectTwo(await Promise.all(Array.from({ length: 6 }, async () => {
      const storage = memoryStorage();
      let [found, most] = [0, 0];
      const { link } = listener((call, answer) => { if (call === 'findCase' && (answer as Calls['findCase']['answer']).ride) found += 1; return answer; });
      const s = keep(await begun({ link, storage }));
      await until(() => found === 2, 8000).catch(() => {}); // the second one is not on this phone yet
      s.stop();
      const again = keep(await openPhone({ link: listener().link, storage }));
      again.network.subscribe(() => { most = Math.max(most, again.review.cases().filter((c) => !c.result).length); });
      await wait(6000);
      return { found, most };
    })));
  });

  it('says that somebody has all the cases they may have, keeps nothing of the answer, and takes it later', async () => {
    let full = true;
    const storage = memoryStorage();
    const error = idl.errors.find((e) => e.name === 'TooManySeats')!.code;
    const { link } = listener(undefined, (call, ask) => (full && call === 'send' && juryCall((ask as Calls['send']['ask']).message)?.name === 'claim_seat'
      ? { sent: 'refused', program: JURY, error } : null));
    const s = keep(await begun({ link, storage }));
    const id = await invited(s);
    await expect(s.review.vote(id, 7500, null)).rejects.toMatchObject({ code: 'too_many_cases' });
    expect(ballots(storage)).toEqual([]);
    expect(find(s, id)!.myVote).toBeNull();
    full = false;
    await s.review.vote(id, 2500, null);
    expect(find(s, id)!.myVote).toBe(2500);
  });

  it('has two cases to answer at most, although more could be drawn', async () => {
    expectTwo(await Promise.all(Array.from({ length: 8 }, async () => {
      let [found, most] = [0, 0];
      const { link } = listener((call, answer) => { if (call === 'findCase' && (answer as Calls['findCase']['answer']).ride) found += 1; return answer; });
      const s = keep(await begun({ link }));
      s.network.subscribe(() => { most = Math.max(most, s.review.cases().filter((c) => !c.result).length); });
      await wait(6000);
      return { found, most };
    })));
  });

  it('sends nothing of the answer before votes may be opened', async () => {
    const { s: one, id, storage: phone, heard, sent } = await seated(7500);
    const [{ salt, vote }] = ballots(phone) as [Ballot];
    expect(VOTES[vote]).toBe(7500);
    await onward(one, id, (c) => c.result !== null);
    const opened = heard.findIndex((h) => h.jury?.name === 'open_vote');
    const before = heard.slice(0, opened < 0 ? undefined : opened);
    const hex = Buffer.from(salt, 'base64').toString('hex');
    for (const { body } of before) {
      const bytes = (body.match(/[A-Za-z0-9+/]{40,}={0,2}/g) ?? []).map((text) => Buffer.from(text, 'base64').toString('hex')).join(' ');
      expect(body.includes(salt) || body.includes(hex) || bytes.includes(hex)).toBe(false);
    }
    expect(sent('claim_seat').map((a) => a.length)).toEqual([0]);
    expect(sent('commit_vote').map((a) => a.length)).toEqual([32]);
    expect(sent('open_vote').map((a) => [a[1], toBase64(a.slice(2))])).toEqual([[vote, salt]]);
    expect(heard.some((h) => h.body.includes('a reason'))).toBe(false);
  });

  it('opens the same answer after the app was closed and opened again', async () => {
    const { s, id, storage, sent } = await seated(2500);
    const [{ salt }] = ballots(storage) as [Ballot];
    await s.saved();
    close();
    const ears = listener();
    const again = keep(await openPhone({ link: ears.link, storage }));
    await until(() => find(again, id));
    expect(find(again, id)).toMatchObject({ myVote: 2500, seat: 'seated' });
    await onward(again, id, (c) => c.result !== null);
    // The first may still have been on its way when the app was closed; then the second one is the same, and is refused.
    expect(sent('commit_vote').length).toBeLessThanOrEqual(1);
    expect(new Set([...sent('commit_vote'), ...ears.sent('commit_vote')].map(toBase64)).size).toBe(1);
    expect(ears.sent('open_vote').map((a) => toBase64(a.slice(2)))).toEqual([salt]);
    expect(find(again, id)!.seat).toMatch(OPENED);
  });

  it('leaves nothing of an answer that did not count, and takes the next one', async () => {
    let full = true;
    const storage = memoryStorage();
    const { link } = listener(undefined, (call, ask) => (full && call === 'send' && juryCall((ask as Calls['send']['ask']).message)?.name === 'claim_seat'
      ? { sent: 'refused', program: JURY, error: 6099 } : null));
    const s = keep(await begun({ link, storage }));
    const id = await invited(s);
    await expect(s.review.vote(id, 7500, null)).rejects.toMatchObject({ code: 'not_allowed_now' });
    expect(ballots(storage)).toEqual([]);
    expect(find(s, id)!.myVote).toBeNull();
    full = false;
    await s.review.vote(id, 2500, null);
    expect(ballots(storage).map(({ vote }) => VOTES[vote])).toEqual([2500]);
  });

  it('a skip goes on when the answer that this phone owed has got its time by itself', async () => {
    const skips: unknown[] = [];
    let listening = false;
    const { s, id } = await seated(7500, undefined, (call, ask) => {
      if (!listening || call !== 'skip') return null;
      skips.push((ask as Calls['skip']['ask']).ride);
      return skips.length === 1 ? { skipped: 'over' } : null;
    });
    listening = true;
    for (let i = 0; i < 20 && skips.length === 0; i += 1) { // a new question on the page makes a tap void
      s.practice!.skipToNextDeadline(null);
      await wait(500);
    }
    await until(() => skips.length > 1, 5000);
    expect(skips[0]).toBe(id);
  });

  it('keeps the answer when a town that seemed to be gone is there after all, and drops it only for another town', async () => {
    let gone = false;
    let another = false;
    const { s, id, storage, sent } = await seated(7500, (call, answer) => {
      if (another && call === 'join') return { ...(answer as Calls['join']['answer']), number: 5, genesis: genesisOf(5) };
      return gone && call !== 'hello' ? NO_TOWN : answer;
    });
    const before = ballots(storage);
    expect(before).toHaveLength(1);
    storage.data.set('blockassist-town.world.vote.panel.somebody', JSON.stringify(before[0])); // of another person on this phone
    gone = true;
    await until(() => s.town.trouble() === 'restarted');
    s.town.startAgain();
    await wait(300);
    expect(ballots(storage)).toHaveLength(2);
    gone = false;
    await until(() => s.town.trouble() === null);
    expect(find(s, id)).toMatchObject({ myVote: 7500, seat: 'seated' });
    await onward(s, id, () => sent('commit_vote').length > 0);
    expect(ballots(storage)).toHaveLength(2);
    another = true;
    gone = true;
    await until(() => s.town.trouble() === 'restarted');
    s.town.startAgain();
    await until(() => ballots(storage).length === 1);
    expect(find(s, id)).toBeUndefined();
    expect(storage.data.has('blockassist-town.world.vote.panel.somebody')).toBe(true);
  });

  it('says so if the app was closed while the answer had to be opened', async () => {
    const { s, id, storage } = await seated(2500);
    const { number } = (JSON.parse(storage.data.get('blockassist-town.world')!) as { town: { number: number } }).town;
    await s.saved();
    close();
    const { link } = listener();
    for (let i = 0; i < 40; i += 1) await link.ask('skip', { town: number, ride: id }).catch(() => {});
    const again = keep(await openPhone({ link, storage }));
    await until(() => find(again, id)?.result);
    expect(find(again, id)).toMatchObject({ myVote: 2500, seat: 'missed' });
    expect(again.town.trouble()).toBeNull();
  });

  /** As browsers do it for all tabs of a page: one line for each name. */
  const lock = (): Alone => {
    const lines = new Map<string, Promise<unknown>>();
    return (name, work) => {
      const mine = (lines.get(name) ?? Promise.resolve()).then(work);
      lines.set(name, mine.catch(() => {}));
      return mine;
    };
  };
  it.each<[string, Alone | undefined]>([['that take turns', lock()], ['in a browser without locks', undefined]])('sends one answer from two tabs %s and choose differently at the same moment', async (_name, alone) => {
    const shared = sharedStorage();
    const [a, b] = [listener(), listener()];
    const one = keep(await begun({ link: a.link, alone, ...shared.tab() }));
    const id = await invited(one);
    await one.saved();
    const two = keep(await openPhone({ link: b.link, alone, ...shared.tab() }));
    await until(() => find(two, id));
    const ends = await Promise.allSettled([one.review.vote(id, 2500, null), two.review.vote(id, 7500, null)]);
    if (alone) expect(ends.filter((e) => e.status === 'fulfilled').length).toBe(1);
    await until(() => find(one, id)?.myVote != null && find(one, id)!.myVote === find(two, id)?.myVote);
    await onward(one, id, (c) => c.result !== null);
    const seals = new Set([...a.sent('commit_vote'), ...b.sent('commit_vote')].map(toBase64));
    const votes = new Set([...a.sent('open_vote'), ...b.sent('open_vote')].map(toBase64));
    expect(seals.size).toBeLessThanOrEqual(1);
    expect(votes.size).toBeLessThanOrEqual(1);
  });

  it('gets through although the answer to every first message is lost', async () => {
    const lost = new Set<string>();
    const { s, id, sent } = await seated(7500, (call, answer, ask) => {
      const name = call === 'send' ? juryCall((ask as Calls['send']['ask']).message)?.name : undefined;
      if (!name || lost.has(name)) return answer;
      lost.add(name);
      return LOST;
    });
    await onward(s, id, (c) => c.result !== null);
    expect(find(s, id)!.seat).toMatch(OPENED);
    expect(new Set(sent('commit_vote').map(toBase64)).size).toBe(1);
    expect([...lost].sort()).toContain('commit_vote');
  });

  const toldOtherwise = (change: (item: NewsItem) => object) => {
    const at = { lying: true };
    const between: Between = (call, answer) => (call === 'news' && at.lying
      ? { ...(answer as Calls['news']['answer']), items: (answer as Calls['news']['answer']).items.map((i) => ({ ...i, ...change(i) })) } : answer);
    return { at, between };
  };

  it('asks nothing and signs nothing when the draw does not give the same ten people, and says so', async () => {
    const other = toBase64(new Uint8Array(64).fill(7));
    const { at, between } = toldOtherwise((i) => (i.what === 'drawn' ? { signature: other } : {}));
    const { link, sent } = listener(between);
    const s = keep(await begun({ link }));
    for (let i = 0; i < 6 && s.town.trouble() !== 'draw'; i += 1) {
      s.practice!.skipToNextDeadline(null);
      await until(() => s.town.trouble() === 'draw', 2500).catch(() => {});
    }
    expect(s.town.trouble()).toBe('draw');
    expect(s.review.cases()).toEqual([]);
    await wait(300);
    expect(sent('claim_seat')).toEqual([]);
    at.lying = false;
  });

  /** Where things are in the account of a panel. */
  const SEALED = 596, VOTE = 756, OPEN_BY = 777, NOT_OPENED = 255;
  const isPanel = (data: Uint8Array) => toBase64(data.slice(0, 8)) === toBase64(Uint8Array.from(idl.accounts.find((a) => a.name === 'Panel')!.discriminator));
  /** What the accounts say about panels, changed on the way. */
  const panelsTold = (change: (data: Uint8Array) => Uint8Array | null) => {
    const at = { lying: false };
    const between: Between = (call, answer) => {
      if (call !== 'accounts' || !at.lying) return answer;
      const told = answer as Calls['accounts']['answer'];
      return { ...told, accounts: told.accounts.map((a) => {
        const data = a && a.owner === JURY ? fromBase64(a.data) : null;
        if (!data || !isPanel(data)) return a;
        const next = change(Uint8Array.from(data));
        return next && { ...a, data: toBase64(next) };
      }) };
    };
    return { at, between };
  };
  const emptySeat = (data: Uint8Array) => [0, 1, 2, 3, 4].find((i) => data.slice(SEALED + 32 * i, SEALED + 32 * (i + 1)).every((b) => b === 0));

  it.each<[string, (data: Uint8Array) => Uint8Array | null]>([
    ['is gone', () => null],
    ['has another end', (data) => { data[OPEN_BY]! ^= 1; return data; }],
    ['has a vote from somebody who has sealed none', (data) => { const seat = emptySeat(data); if (seat !== undefined) data[VOTE + seat] = 1; return data; }],
  ])('says so when a panel it knows %s', async (_what, change) => {
    const { at, between } = panelsTold(change);
    const { s, id } = await seated(7500, between);
    expect(s.town.trouble()).toBeNull();
    at.lying = true;
    s.practice!.setSpeed(1); // the app looks at everything again, and nobody goes on: it must not take the decision to notice
    await until(() => s.town.trouble() === 'wrong', 3000);
    expect(find(s, id)).toMatchObject({ seat: 'seated', result: null });
  });

  it('says so when a decision comes without the votes for it', async () => {
    const { at, between } = panelsTold((data) => data.fill(NOT_OPENED, VOTE, VOTE + 5));
    at.lying = true;
    const { s, id } = await seated(7500, between);
    for (let i = 0; i < 20 && s.town.trouble() !== 'wrong' && !find(s, id)?.result; i += 1) {
      s.practice!.skipToNextDeadline(id);
      await until(() => s.town.trouble() === 'wrong' || find(s, id)?.result, 3000).catch(() => {});
    }
    expect(s.town.trouble()).toBe('wrong');
    expect(find(s, id)!.result).toBeNull();
  });

  /** Somebody whose answer is sealed. Whatever is heard goes through `change` from then on, once `at.lying` is set. */
  async function answerSealed(change: Between) {
    const at = { lying: false };
    const found = await seated(7500, (call, answer, ask) => (at.lying ? change(call, answer, ask) : answer));
    found.s.practice!.setSpeed(1); // so that the time for opening does not come by itself
    await until(() => found.sent('commit_vote').length > 0, 25_000); // with the next news
    await wait(300);
    expect(found.sent('open_vote')).toEqual([]);
    return { at, ...found };
  }

  it('is told once that the driver gave in, and then the truth again: it says that something is wrong and keeps the answer', async () => {
    let id = '';
    let truth: ChainRide | null = null;
    const found = await answerSealed((call, answer, ask) => {
      if (call === 'accounts') {
        const told = answer as Calls['accounts']['answer'];
        return { ...told, accounts: told.accounts.map((a, i) => {
          if (!a || (ask as Calls['accounts']['ask']).keys[i] !== id) return a;
          truth = decodeRide({ owner: a.owner, data: fromBase64(a.data) });
          return { ...a, data: toBase64(rideData({ ...truth, state: 'settled', settledAt: Math.floor(told.clock.now / 1000) })) };
        }) };
      }
      if (call !== 'history' || (ask as Calls['history']['ask']).ride !== id) return answer;
      const events = [eventData('RideMoved', id, Uint8Array.of(7, 8), addressBytes(truth!.driver), u64(1n)), eventData('RideSettled', id, Uint8Array.of(6), u64(toUnits(truth!.fareCents)), u64(0n))];
      return [...(answer as Calls['history']['answer']), { at: 1, signature: 'x', events }];
    });
    const { s, storage, at, sent } = found;
    id = found.id;
    at.lying = true;
    s.practice!.setSpeed(1); // the app looks at everything again
    await until(() => find(s, id)?.result, 5000);
    expect(find(s, id)!.result).toMatchObject({ how: 'conceded', gaveIn: 'driver' });
    await wait(500);
    expect(ballots(storage)).toHaveLength(1);
    at.lying = false;
    s.practice!.setSpeed(10); // the others seal their answers, so there is news soon
    await until(() => s.town.trouble() === 'wrong', 25_000);
    expect(ballots(storage)).toHaveLength(1);
    expect(sent('open_vote')).toEqual([]);
  });

  it('is given a false time: the program refuses the vote, and from then on nothing more is sent', async () => {
    const { s, at, sent, storage } = await answerSealed((call, answer) => {
      const told = answer as { clock?: Clock };
      return told.clock ? { ...told, clock: { ...told.clock, now: told.clock.now + 49 * 3_600_000, until: null } } : answer;
    });
    at.lying = true;
    s.practice!.setSpeed(1);
    await until(() => s.town.trouble() === 'wrong', 25_000);
    expect(sent('open_vote')).toHaveLength(1);
    await wait(3000); // it asks the town again and again, and trusts it no more
    expect(sent('open_vote')).toHaveLength(1);
    expect(s.town.trouble()).toBe('wrong');
    at.lying = false;
    await wait(3000);
    expect(s.town.trouble()).toBe('wrong');
    expect(sent('open_vote')).toHaveLength(1);
    expect(ballots(storage)).toHaveLength(1);
  });

  it('is told that all have sealed their answers: it still opens nothing before the time for that is over', async () => {
    const { s, id, at, sent } = await answerSealed((call, answer) => {
      if (call !== 'accounts') return answer;
      const told = answer as Calls['accounts']['answer'];
      return { ...told, accounts: told.accounts.map((a) => {
        const data = a && a.owner === JURY ? Uint8Array.from(fromBase64(a.data)) : null;
        if (!data || !isPanel(data)) return a;
        for (let seat = emptySeat(data); seat !== undefined; seat = emptySeat(data)) data.fill(9, SEALED + 32 * seat, SEALED + 32 * (seat + 1));
        return { ...a, data: toBase64(data) };
      }) };
    });
    at.lying = true;
    s.practice!.setSpeed(1);
    await wait(3000);
    expect(sent('open_vote')).toEqual([]);
    expect(find(s, id)).toMatchObject({ seat: 'seated', phoneMustSend: true, result: null });
  });

  it('shows nothing of a draw whose number nobody tells, and says so after half a minute', async () => {
    let ahead = 0;
    let missing = 0;
    const { link, sent } = listener((call, answer) => {
      if (call !== 'news') return answer;
      const news = answer as Calls['news']['answer'];
      missing += news.items.filter((i) => i.what === 'invited').length;
      return { ...news, items: news.items.filter((i) => i.what !== 'drawn') };
    });
    const s = keep(await begun({ link, realNow: () => Date.now() + ahead }));
    for (let i = 0; i < 40 && missing === 0; i += 1) {
      s.practice!.skipToNextDeadline(null);
      await until(() => missing > 0, 2500).catch(() => {});
    }
    await wait(1500);
    expect(s.review.cases()).toEqual([]);
    expect(s.town.trouble()).toBeNull();
    ahead = 31_000;
    await until(() => s.town.trouble() === 'draw', 40_000); // it looks again with the next news
    expect(sent('claim_seat')).toEqual([]);
  });

  it('says so when it is asked about a ride that is not on the chain', async () => {
    const items: NewsItem[] = [];
    const first = keep(await begun({ link: listener((call, answer) => { if (call === 'news') items.push(...(answer as Calls['news']['answer']).items); return answer; }).link }));
    const id = await invited(first);
    const theirs = items.filter((i) => i.ride === id && (i.what === 'drawn' || i.what === 'invited'));
    expect(theirs).toHaveLength(2);
    let told = false;
    const { link, sent } = listener((call, answer) => {
      const news = answer as Calls['news']['answer'];
      if (call !== 'news' || told) return answer;
      told = true;
      return { ...news, n: news.n + 2, items: [...news.items, ...theirs.map((i, at) => ({ ...i, n: news.n + 1 + at }))] };
    });
    const s = keep(await begun({ link }));
    await until(() => told, 30_000); // a town with nothing to say holds the first question for 20 seconds
    await until(() => s.town.trouble() === 'wrong', 3000);
    expect(find(s, id)).toBeUndefined();
    expect(sent('claim_seat')).toEqual([]);
  });

  it('shows no case that asks for another amount than the chain says', async () => {
    const { between } = toldOtherwise((i) => (i.what === 'invited' ? { file: { ...i.file, askedCents: i.file.askedCents + 100 } } : {}));
    const { link, sent } = listener(between);
    const s = keep(await begun({ link }));
    for (let i = 0; i < 6 && s.town.trouble() !== 'wrong'; i += 1) {
      s.practice!.skipToNextDeadline(null);
      await until(() => s.town.trouble() === 'wrong', 2500).catch(() => {});
    }
    expect(s.town.trouble()).toBe('wrong');
    expect(s.review.cases()).toEqual([]);
    expect(sent('claim_seat')).toEqual([]);
  });
});
