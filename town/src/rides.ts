import { createHash } from 'node:crypto';
import { ids } from './solana';

const list = <const N extends string>(program: string, calls: readonly (readonly [name: N, about: number, paysRent?: number])[]) =>
  calls.map(([name, about, paysRent = null]) => ({ program, name, about, paysRent, mark: createHash('sha256').update(`global:${name}`).digest().subarray(0, 8) }));

// The calls a person makes. `about`: the place of the ride, or the panel, among the accounts of the call. `paysRent`: the
// place of the payer, for the two calls that make a new account.
export const CALLS = [
  ...list(String(ids.rides), [
    ['book_ride', 3, 0], ['accept_ride', 1], ['cancel_ride', 1], ['mark_arrived', 1], ['start_trip', 1], ['end_trip', 1],
    ['confirm', 1], ['open_dispute', 1], ['make_offer', 1], ['accept_offer', 1], ['concede', 1], ['ask_panel', 1],
  ]),
  ...list(String(ids.jury), [['claim_seat', 3, 0], ['commit_vote', 2], ['open_vote', 1]]),
];

export type CallName = (typeof CALLS)[number]['name'];
