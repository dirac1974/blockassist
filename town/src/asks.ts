import type { LngLat, Needs, Place, RouteInfo } from '@blockassist/core';
import type { Call, Calls, Tapped } from '../protocol';
import { PublicKey } from './solana';

// Everything that comes in over the network is read here, field by field, before the town sees it.

type Read<T> = (value: unknown) => T;
class Unreadable extends Error {}
const no = (): never => { throw new Unreadable(); };

const TEXT = 2000;
const MOST_POINTS = 20_000;
const DAY = 24 * 3600;

const text = (most = TEXT): Read<string> => (v) => (typeof v === 'string' && v.length <= most ? v : no());
const whole = (low: number, high: number): Read<number> => (v) => (Number.isSafeInteger(v) && (v as number) >= low && (v as number) <= high ? (v as number) : no());
const flag: Read<boolean> = (v) => (typeof v === 'boolean' ? v : no());
const oneOf = <const T extends string | number>(...all: T[]): Read<T> => (v) => (all.includes(v as T) ? (v as T) : no());
const orNull = <T>(read: Read<T>): Read<T | null> => (v) => (v === null ? null : read(v));
const maybe = <T>(read: Read<T>): Read<T | undefined> => (v) => (v === undefined ? undefined : read(v));
const list = <T>(read: Read<T>, most: number): Read<T[]> => (v) => (Array.isArray(v) && v.length <= most ? v.map(read) : no());
/** Only the fields named here come through. */
const fields = <T>(reads: { [K in keyof T]-?: Read<T[K]> }): Read<T> => (v) => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return no();
  const given = v as Record<string, unknown>;
  return Object.fromEntries(Object.entries(reads).map(([name, read]) => [name, (read as Read<unknown>)(Object.hasOwn(given, name) ? given[name] : undefined)])) as T;
};

const key: Read<string> = (v) => {
  try {
    const written = text(44)(v);
    return new PublicKey(written).toBase58() === written ? written : no();
  } catch {
    return no();
  }
};
const base64 = (most: number, exactly?: number): Read<string> => (v) => {
  const written = text(Math.ceil(most / 3) * 4)(v);
  const bytes = Buffer.from(written, 'base64');
  return bytes.toString('base64') === written && (exactly === undefined || bytes.length === exactly) ? written : no();
};

const degrees = (most: number): Read<number> => (v) => (typeof v === 'number' && Math.abs(v) <= most ? v : no());
const at: Read<LngLat> = (v) => (Array.isArray(v) && v.length === 2 ? [degrees(180)(v[0]), degrees(90)(v[1])] : no());
const place: Read<Place> = fields<Place>({
  id: text(), name: text(), detail: text(), at, kind: oneOf('home', 'saved', 'medical', 'shop', 'airport', 'fun', 'food', 'worship', 'address', 'pin'),
});
const route: Read<RouteInfo> = fields<RouteInfo>({
  points: list(at, MOST_POINTS), meters: whole(0, 1_000_000), seconds: whole(0, DAY), source: oneOf('live', 'bundled', 'estimate'),
});
const needs: Read<Needs> = fields<Needs>({ wheelchair: flag, walker: flag, doorHelp: flag, serviceAnimal: flag });
const cents = whole(0, 100_000_00);
const meters = orNull((v) => (typeof v === 'number' && v >= 0 && v <= 1_000_000 ? v : no()));
const digits: Read<string> = (v) => (/^[\d\s-]{1,12}$/.test(text(12)(v)) ? (v as string) : no());

type Tell = Calls['tell']['ask']['tell'];
const TELLS: { [K in Tell['what']]: Read<Extract<Tell, { what: K }>> } = {
  trip: fields({
    what: oneOf('trip'),
    trip: fields({
      ride: key, salt: base64(32, 32), route, approach: route,
      terms: fields({ fareCents: cents, driver: key, rider: key, pickup: place, dropoff: place, meters: whole(0, 1_000_000), seconds: whole(0, DAY), needs, pickupMinutes: whole(0, 24 * 60) }),
    }),
  }),
  digits: fields({ what: oneOf('digits'), digits }),
  wrong_digits: fields({ what: oneOf('wrong_digits') }),
  problem: fields({
    what: oneOf('problem'), askedCents: orNull(cents), words: orNull(text()),
    kind: oneOf('wrong_charge', 'wrong_place', 'wrong_route', 'very_late', 'no_show', 'car_condition', 'behaviour', 'damage_or_mess', 'something_else', 'lost_item'),
  }),
  words: fields({ what: oneOf('words'), text: text() }),
  stopped: fields({ what: oneOf('stopped'), metersFromDropoff: meters }),
  unsafe: fields({ what: oneOf('unsafe') }),
};
const tell: Read<Tell> = (v) => {
  const what = (v as { what?: unknown } | null)?.what;
  return typeof what === 'string' && Object.hasOwn(TELLS, what) ? (TELLS[what as Tell['what']] as Read<Tell>)(v) : no();
};

const town = whole(0, 0xffff_ffff);
const count = whole(0, Number.MAX_SAFE_INTEGER);
const ASKS: { [C in Call]: Read<Calls[C]['ask']> } = {
  hello: fields({}),
  join: fields({ me: key }),
  accounts: fields({ town, keys: list(key, 20) }),
  history: fields({ town, ride: key }),
  blockhash: fields({ town }),
  send: fields({ town, message: base64(1232), signature: base64(64, 64) }),
  findDriver: fields({ town, pickup: place, needs, keep: orNull(key) }),
  online: fields({ town, on: flag, at }),
  decline: fields({ town, ride: key }),
  tell: fields({ town, id: text(100), ride: key, tell }),
  news: fields({ town, after: count, wait: flag }),
  addDollars: fields({ town, cents }),
  practice: fields<Calls['practice']['ask']>({ town, speed: maybe(oneOf(1, 10, 60)), nextTrip: maybe(oneOf('smooth', 'short', 'late', 'no_driver')) }),
  skip: fields<Calls['skip']['ask']>({ town, ride: orNull(key), tapped: maybe(fields<Tapped>({ after: count, at: count })) }),
  findCase: fields({ town }),
  leave: fields({ town }),
};

export type Question = { [C in Call]: { call: C; ask: Calls[C]['ask'] } }[Call];

/** null if it is not a call of protocol.ts in exactly its shape. */
export function readQuestion(body: string): Question | null {
  try {
    const { call, ask } = JSON.parse(body) as { call: Call; ask: unknown };
    return typeof call === 'string' && Object.hasOwn(ASKS, call) ? ({ call, ask: ASKS[call](ask) } as Question) : null;
  } catch {
    return null;
  }
}
