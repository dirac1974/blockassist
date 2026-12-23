import { describe, expect, it } from 'vitest';
import { newRide, quoteFare, step, type Driver, type Place, type Ride, type RideEvent } from '@blockassist/core';
import { translator } from '../../i18n/dictionary';
import { problem } from '../../i18n/problem';
import { textLink } from './callLinks';
import { amountsToOffer, canAccept, sideOf, turnOf, wants } from './sides';
import { storyOf } from './storyOf';

const MINUTE = 60_000;
const place = (id: string): Place => ({ id, name: id, detail: '', at: [-115.1, 36.1], kind: 'pin' });
const person = (id: string, firstName: string) => ({ id, firstName, photo: null, ridesCompleted: 9, ridesAllGood: 9 });
const driver: Driver = { ...person('d', 'Marisol'), car: { colorName: 'Blue', colorHex: '#00f', make: 'Toyota', model: 'Camry', plate: 'DEMO 1', wheelchairReady: false } };

function play(...events: RideEvent[]): Ride {
  const quote = quoteFare({ id: 'q', meters: 8000, seconds: 900 });
  const route = { points: [], meters: 8000, seconds: 900, source: 'bundled' as const };
  let ride = newRide({ id: 'r', pickup: place('a'), dropoff: place('b'), route, quote, needs: { wheelchair: false, walker: false, doorHelp: false, serviceAnimal: false }, rider: person('me', 'Rosa') }, 0);
  const start: RideEvent[] = [
    { type: 'driver_accepts', by: 'driver', driver, signWord: 'HERON', promisedPickupAt: 5 * MINUTE }, { type: 'driver_arrives', by: 'driver' },
    { type: 'pin_tried', by: 'driver', matches: true }, { type: 'end', by: 'driver', metersFromDropoff: 0 },
  ];
  [...start, ...events].forEach((event, i) => {
    const result = step(ride, event, (i + 1) * MINUTE);
    if (!result.ok) throw new Error(`${event.type}: ${result.error}`);
    ride = result.ride;
  });
  return ride;
}
const report: RideEvent = { type: 'report', by: 'rider', kind: 'wrong_route', askedCents: 800, statement: null };
const story = (ride: Ride, role: 'rider' | 'driver') => storyOf(ride, role, translator(problem, 'en') as never, { onItsOwn: () => 'then', inside: () => 'later' }).map((s) => `${s.state}: ${s.title}`);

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
    const asked = [report, { type: 'ask_panel', by: 'rider' }, { type: 'panel_seated', seats }] as RideEvent[];
    expect(story(play(...asked), 'rider').slice(-3)).toEqual(['done: 3 neighbors said yes', 'now: They read both sides and decide', 'next: You both see the decision here']);
    const votes = seats.map(({ reviewerId }): RideEvent => ({ type: 'vote', reviewerId, choice: 0, reason: null }));
    expect(story(play(...asked, ...votes), 'rider').at(-1)).toBe('done: They decided on $0.00 back');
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
