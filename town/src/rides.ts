import { createHash } from 'node:crypto';

// The calls a rider or a driver makes. `ride`: the place of the ride among the accounts of the call.
export const RIDES_CALLS = ([
  ['book_ride', 3], ['accept_ride', 1], ['cancel_ride', 1], ['mark_arrived', 1], ['start_trip', 1], ['end_trip', 1],
  ['confirm', 1], ['open_dispute', 1], ['make_offer', 1], ['accept_offer', 1], ['concede', 1], ['ask_panel', 1],
] as const).map(([name, ride]) => ({ name, ride, mark: createHash('sha256').update(`global:${name}`).digest().subarray(0, 8) }));

export type RidesCall = (typeof RIDES_CALLS)[number]['name'];
