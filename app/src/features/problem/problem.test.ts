import { describe, expect, it } from 'vitest';
import { newRide, nextDeadline, quoteFare, step, type Driver, type Place, type Ride, type RideEvent } from '@blockassist/core';
import { forgetRider } from '../../adapters/sim/forget';
import type { Entry } from '../../adapters/sim/world';
import { translator } from '../../i18n/dictionary';
import { problem } from '../../i18n/problem';
import { textLink } from './callLinks';
import { amountsToOffer, canAccept, nameOf, noneDrawn, saidNo, sideOf, turnOf, wants } from './sides';
import { newsOf } from './news';
import { ruleOf, storyOf } from './storyOf';

const MINUTE = 60_000;
const place = (id: string): Place => ({ id, name: id, detail: '', at: [-115.1, 36.1], kind: 'pin' });
const person = (id: string, firstName: string) => ({ id, firstName, photo: null, ridesCompleted: 9, ridesAllGood: 9 });
const driver: Driver = { ...person('d', 'Marisol'), car: { colorName: 'Blue', colorHex: '#00f', make: 'Toyota', model: 'Camry', plate: 'DEMO 1', wheelchairReady: false } };

function play(...events: RideEvent[]): Ride {
  const quote = quoteFare({ id: 'q', meters: 8000, seconds: 900 });
  const route = { points: [], meters: 8000, seconds: 900, source: 'bundled' as const };
  let now = 0;
  let ride = newRide({ id: 'r', pickup: place('a'), dropoff: place('b'), route, quote, needs: { wheelchair: false, walker: false, doorHelp: false, serviceAnimal: false }, rider: person('me', 'Rosa') }, 0);
  const start: RideEvent[] = [
    { type: 'driver_accepts', by: 'driver', driver, signWord: 'HERON', promisedPickupAt: 5 * MINUTE }, { type: 'driver_arrives', by: 'driver' },
    { type: 'pin_tried', by: 'driver', matches: true }, { type: 'end', by: 'driver', metersFromDropoff: 0 },
  ];
  for (const event of [...start, ...events]) {
    now = event.type === 'tick' ? nextDeadline(ride)! : now + MINUTE; // a tick is the next thing the clock does
    const result = step(ride, event, now);
    if (!result.ok) throw new Error(`${event.type}: ${result.error}`);
    ride = result.ride;
  }
  return ride;
}
const tick: RideEvent = { type: 'tick' };
const report: RideEvent = { type: 'report', by: 'rider', kind: 'wrong_route', askedCents: 800, statement: null };
const story = (ride: Ride, role: 'rider' | 'driver') => storyOf(ride, role, translator(problem, 'en') as never, { onItsOwn: () => 'then', inside: () => 'later', then: 'five neighbors decide' }).map((s) => `${s.state}: ${s.title}`);

describe('whose turn it is', () => {
  it('is the side that did not speak last', () => {
    expect(turnOf(play(report).problem!)).toBe('driver');
    expect(turnOf(play(report, { type: 'offer', by: 'driver', refundCents: 200 }).problem!)).toBe('rider');
  });
  it('knows an amount can be accepted only once it is an offer', () => {
    const asked = play(report);
    expect(wants(asked.problem!, 'rider')).toBe(800);
    expect(canAccept(asked.problem!, 'driver')).toBe(false);
    expect(canAccept(play(report, { type: 'offer', by: 'rider', refundCents: 800 }).problem!, 'driver')).toBe(true);
  });
  it('tells the two sides apart, also before there is a driver', () => {
    expect(sideOf(play(), 'me')).toBe('rider');
    expect(sideOf(play(), 'd')).toBe('driver');
    expect(sideOf({ ...play(), driver: null }, 'me')).toBe('rider');
  });
});

describe('after the ride, on the driver’s phone', () => {
  const forgotten = (ride: Ride): Ride => {
    const entry = { side: 'driver', ride, quote: ride.quote, approach: ride.route } as unknown as Entry;
    forgetRider(entry);
    return entry.ride;
  };
  const say = (lang: 'en' | 'es') => translator(problem, lang) as never;

  it('the other person is "your rider", and the rider still reads who drove', () => {
    const ride = forgotten(play(report));
    expect(nameOf(play(report), 'rider', say('en'))).toBe('Rosa');
    expect(nameOf(ride, 'rider', say('en'))).toBe('your rider');
    expect(nameOf(ride, 'rider', say('es'))).toBe('su pasajero');
    expect(nameOf(ride, 'driver', say('en'))).toBe('Marisol');
    expect(story(ride, 'driver').join()).toMatch(/Your rider reported a problem.*Your rider asked for \$8\.00 back/);
  });

  it('words that are no longer kept are neither read out nor taken for silence', () => {
    const wrote: RideEvent = { ...report, statement: 'I live at 12 Oak Street' } as RideEvent;
    const before = play(wrote);
    const after = forgotten(play(wrote, { type: 'concede', by: 'driver' }));
    expect(after.problem!.statement.rider).toBe('');
    expect(newsOf(before, after, 'driver', say('en'), true)).toBe('');
    const mine: RideEvent = { type: 'report', by: 'driver', kind: 'damage_or_mess', askedCents: 0, statement: null };
    const answered = forgotten(play(mine, { type: 'statement', by: 'rider', text: 'It was like that' }, tick, tick, tick, tick, tick, tick));
    expect(answered).toMatchObject({ state: 'settled', problem: { statement: { rider: '' } } });
    expect(story(answered, 'driver').join()).not.toContain('did not answer');
  });
});

describe('amounts to offer', () => {
  const ride = play(report, { type: 'offer', by: 'driver', refundCents: 200 });
  it('gives the rider only more than was offered, in order, with the middle among them', () => {
    const cents = amountsToOffer(ride, 'rider').map((a) => a.cents);
    expect(cents.every((c) => c > 200 && c !== 800)).toBe(true);
    expect(cents).toEqual([...cents].sort((a, b) => a - b));
    expect(amountsToOffer(ride, 'rider').find((a) => a.middle)?.cents).toBe(500);
  });
  it('gives the driver only less than was asked', () => {
    expect(amountsToOffer(ride, 'driver').every((a) => a.cents < 800 && a.cents !== 200)).toBe(true);
  });
});

describe('story', () => {
  it('says once what was asked and offered in the same moment', () => {
    expect(story(play(report, { type: 'offer', by: 'rider', refundCents: 800 }), 'rider')).toEqual([
      'done: You reported a problem', 'done: You asked for $8.00 back', 'now: Marisol’s turn to answer', 'next: If you do not agree, five neighbors decide',
    ]);
  });
  it('reads the other way round for the other side', () => {
    expect(story(play(report, { type: 'offer', by: 'driver', refundCents: 200 }), 'driver')).toEqual([
      'done: Rosa reported a problem', 'done: Rosa asked for $8.00 back', 'done: You offered $2.00 back', 'now: Rosa’s turn to answer', 'next: If you do not agree, five neighbors decide',
    ]);
  });
  it('follows the neighbors to the end', () => {
    const seats = ['n1', 'n2', 'n3'].map((reviewerId) => ({ reviewerId, simulated: true }));
    const drawn = [report, { type: 'ask_panel', by: 'rider' }] as RideEvent[];
    const later = ['next: Then they read both sides and decide', 'next: You both see the decision here'];
    expect(story(play(...drawn), 'rider').slice(-3)).toEqual(['now: Ten neighbors are drawn by lot', ...later]);
    expect(story(play(...drawn, tick), 'rider').slice(-3)).toEqual(['now: Neighbors are being asked', ...later]);
    const asked = [...drawn, tick, { type: 'panel_seated', seats }, tick] as RideEvent[];
    expect(story(play(...asked), 'rider').slice(-3)).toEqual(['done: 3 neighbors agreed to help', 'now: They read both sides and decide', 'next: You both see the decision here']);
    const votes = seats.map(({ reviewerId }): RideEvent => ({ type: 'vote', reviewerId, choice: 0, reason: null }));
    expect(story(play(...asked, ...votes), 'rider').at(-1)).toBe('done: They decided on $0.00 back');
  });
  it('says why the fixed rule settles it, and when', () => {
    const asked = [report, { type: 'offer', by: 'driver', refundCents: 200 }, { type: 'ask_panel', by: 'rider' }] as RideEvent[];
    const nobody = [...asked, tick, tick]; // drawn, and nobody said yes
    expect(story(play(...nobody), 'rider').slice(-4)).toEqual([
      'done: The first group could not decide', 'now: Ten neighbors are drawn by lot', 'next: Then they read both sides and decide', 'next: You both see the decision here',
    ]);
    const twice = play(...nobody, tick, tick);
    expect(story(twice, 'rider').slice(-3)).toEqual(['done: The first group could not decide', 'done: The second group could not decide either', 'now: A fixed rule settles it']);
    expect(story(play(...nobody, tick, tick, tick), 'rider').at(-1)).toBe('done: They could not decide. The fixed rule: $2.00 back');
    const short = play(...asked, { type: 'no_draw' });
    expect(story(short, 'rider').slice(-2)).toEqual(['done: Too few people were on the lists to draw from', 'now: A fixed rule settles it']);
    const t = translator(problem, 'en') as never;
    expect(ruleOf(short, t)).toContain('That was $2.00.');
    expect(ruleOf(play(report, { type: 'ask_panel', by: 'rider' }, { type: 'no_draw' }), t)).toContain('had not offered any');
    expect(ruleOf({ ...short, startedAt: null }, t)).toContain('never started');
    expect(newsOf(play(...asked), short, 'rider', t, false)).toBe('No neighbors could be drawn');
    expect(newsOf(play(...asked), twice, 'rider', t, false)).toBe('Your neighbors could not decide');
    const second = { ...short, problem: { ...short.problem!, panel: { ...short.problem!.panel!, noOthers: true as const } } }; // with the town only: a first group, and no number or no time for another
    expect(newsOf(play(...asked), second, 'rider', t, false)).toBe('No other neighbors could be drawn');
    expect(story(second, 'rider').slice(-3)).toEqual(['done: The first group could not decide', 'done: No other neighbors could be drawn', 'now: A fixed rule settles it']);
    expect([short, second, twice, play(...asked)].map((ride) => noneDrawn(ride.problem!.panel))).toEqual(['None', 'NoOthers', '', '']);
    expect(story({ ...short, state: 'settled', settlement: { how: 'fallback', refundBps: null, refundCents: 200, driverCents: 0, at: 0 }, problem: { ...short.problem!, panel: { ...short.problem!.panel!, phase: 'closed' } } }, 'rider').at(-1)).toBe('done: The fixed rule: $2.00 back');
  });
  it('says who gave in, and that only the person who reported can drop a problem', () => {
    const last = (reportedBy: 'rider' | 'driver', by: 'rider' | 'driver', role: 'rider' | 'driver') =>
      story(play({ type: 'report', by: reportedBy, kind: 'behaviour', askedCents: 800, statement: null }, { type: 'concede', by }), role).at(-1);
    expect(last('rider', 'rider', 'rider')).toBe('done: You dropped the problem');
    expect(last('rider', 'rider', 'driver')).toBe('done: Rosa dropped the problem');
    expect(last('driver', 'rider', 'rider')).toBe('done: You paid the whole fare');
    expect(last('driver', 'rider', 'driver')).toBe('done: Rosa paid the whole fare');
    expect(last('driver', 'driver', 'driver')).toBe('done: You gave the whole fare back');
    expect(last('rider', 'driver', 'rider')).toBe('done: Marisol gave the whole fare back');
  });
});

describe('spoken news', () => {
  const t = translator(problem, 'en') as never;
  const asked = play(report, { type: 'offer', by: 'rider', refundCents: 800 });
  const offered = play(report, { type: 'offer', by: 'rider', refundCents: 800 }, { type: 'offer', by: 'driver', refundCents: 200 });
  const both = play(report, { type: 'offer', by: 'rider', refundCents: 800 }, { type: 'offer', by: 'driver', refundCents: 200 }, { type: 'statement', by: 'driver', text: 'A road was closed.' });
  it('tells an offer and new words; where the heading is read anyway, only the words', () => {
    expect(newsOf(asked, offered, 'rider', t, false)).toBe('Marisol offers $2.00 back');
    expect(newsOf(asked, both, 'rider', t, false)).toBe('Marisol offers $2.00 back. Marisol wrote: A road was closed.');
    expect(newsOf(asked, both, 'rider', t, true)).toBe('Marisol wrote: A road was closed.');
    expect(newsOf(offered, both, 'rider', t, true)).toBe('Marisol wrote: A road was closed.');
  });
  it('says that the other side does not agree when they answer with words only, until you change your amount', () => {
    const ask = { type: 'offer', by: 'rider', refundCents: 800 } as const;
    const words = { type: 'statement', by: 'driver', text: 'A road was closed.' } as const;
    const no = play(report, ask, words);
    expect(newsOf(asked, no, 'rider', t, false)).toBe('Marisol does not agree. Marisol wrote: A road was closed.');
    expect(newsOf(asked, no, 'rider', t, true)).toBe('Marisol wrote: A road was closed.');
    expect(story(no, 'rider').slice(-3)).toEqual(['done: Marisol did not agree', 'now: Your turn: ask the neighbors, or change the amount', 'next: If you do not agree, five neighbors decide']);
    expect(saidNo(play(report, ask, words, { ...ask, refundCents: 500 }).problem!, 'rider')).toBe(false);
    expect(saidNo(no.problem!, 'driver')).toBe(false);
    const driverOffer = { type: 'offer', by: 'driver', refundCents: 200 } as const;
    expect(saidNo(play({ ...report, statement: 'We went the long way.' } as RideEvent, driverOffer).problem!, 'driver')).toBe(false);
    expect(saidNo(play(report, driverOffer, { type: 'statement', by: 'rider', text: 'No.' }).problem!, 'driver')).toBe(true);
  });
  it('says in the story when nobody answered at all', () => {
    expect(story(play(report, { type: 'ask_panel', by: 'rider' }), 'rider')).toContain('done: Marisol did not answer');
  });
  it('says nothing about what you did yourself, or when nothing changed', () => {
    expect(newsOf(asked, both, 'driver', t, false)).toBe('');
    expect(newsOf(both, both, 'rider', t, false)).toBe('');
  });
  it('leaves a new page to its heading where the heading is read anyway', () => {
    const panel = play(report, { type: 'ask_panel', by: 'driver' });
    expect(newsOf(asked, panel, 'rider', t, false)).toBe('Finding five neighbors');
    expect(newsOf(asked, panel, 'rider', t, true)).toBe('');
  });
});

describe('message links', () => {
  it('writes several receivers the way each phone reads them', () => {
    expect(textLink(['(702) 555-0142'], 'Hi there', false)).toBe('sms:7025550142?body=Hi%20there');
    expect(textLink(['7025550142', '+1 702 555 0143'], 'Hi', false)).toBe('sms:7025550142,+17025550143?body=Hi');
    expect(textLink(['7025550142', '7025550143'], 'Hi', true)).toBe('sms:/open?addresses=7025550142,7025550143&body=Hi');
    expect(textLink([], 'Hi', true)).toBe('sms:&body=Hi');
  });
});
