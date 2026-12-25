import type { Ride, RideEvent, RideState, Role } from '@blockassist/core';
import { ids, sdk, UNITS_PER_CENT, type PublicKey, type TransactionInstruction } from './solana';

type RideAccount = ReturnType<typeof sdk.decodeRide>;
const units = (cents: number): bigint => BigInt(cents) * UNITS_PER_CENT;
const seconds = (ms: number | null | undefined): bigint => BigInt((ms ?? 0) / 1000);

export interface OnChain { ride: PublicKey; fareCents: number; termsHash: Uint8Array }

/** What a played person, or the clock, has to send so that the program does what has just happened. null: nothing on-chain. */
export function sends(event: RideEvent, before: Ride, after: Ride, on: OnChain, signer: PublicKey): TransactionInstruction | null {
  const by = { signer, ride: on.ride };
  switch (event.type) {
    case 'driver_accepts': return sdk.acceptRideIx(ids, { driver: signer, ride: on.ride, fare: units(on.fareCents), termsHash: on.termsHash });
    case 'driver_arrives': return sdk.markArrivedIx(ids, by);
    case 'pin_tried': return event.matches ? sdk.startTripIx(ids, by) : null; // signed by the rider
    case 'end': return sdk.endTripIx(ids, by);
    case 'cancel': return sdk.cancelRideIx(ids, by);
    case 'all_good': return sdk.confirmRideIx(ids, by);
    case 'report': return after.state === 'agreeing' ? sdk.openRideDisputeIx(ids, { ...by, asked: units(event.askedCents!) }) : null;
    case 'offer': return sdk.makeOfferIx(ids, { ...by, refund: units(event.refundCents) });
    case 'accept_offer': return sdk.acceptOfferIx(ids, { ...by, refund: units(event.refundCents) });
    case 'concede': return sdk.concedeRideIx(ids, by);
    case 'ask_panel': return sdk.askPanelIx(ids, by);
    case 'tick': return clockSends(before, after, by);
    default: return null;
  }
}

function clockSends(before: Ride, after: Ride, by: { signer: PublicKey; ride: PublicKey }): TransactionInstruction | null {
  switch (before.state) {
    case 'searching': case 'on_the_way': case 'arrived': return sdk.expireRideIx(ids, by);
    case 'in_trip': return sdk.endTripIx(ids, by);
    case 'ended': return sdk.finalizeRideIx(ids, by);
    case 'agreeing': return sdk.askPanelIx(ids, by);
    case 'panel': return after.settlement ? sdk.expireRideDisputeIx(ids, by) : null;
    default: return null;
  }
}

/** Who has to sign an event that is not the clock's. */
export function signerOf(event: RideEvent): Role | null {
  if (event.type === 'pin_tried') return 'rider';
  return 'by' in event ? event.by : null;
}

const STATES: Partial<Record<RideState, RideAccount['status']>> = {
  searching: sdk.RideStatus.Booked, on_the_way: sdk.RideStatus.OnTheWay, arrived: sdk.RideStatus.Arrived, in_trip: sdk.RideStatus.InTrip,
  ended: sdk.RideStatus.Ended, agreeing: sdk.RideStatus.Agreeing, panel: sdk.RideStatus.Panel, settled: sdk.RideStatus.Settled, cancelled: sdk.RideStatus.Cancelled,
};

/** Where the town's own record and the account do not say the same. Always empty, or one of the two is wrong. */
export function differences(ride: Ride, account: RideAccount): string[] {
  const { problem, settlement } = ride;
  const disputed = problem !== null && problem.askedCents !== null;
  const latest = (role: Role): bigint | null => {
    const offer = problem?.offers.filter((o) => o.by === role).at(-1);
    return offer ? units(offer.refundCents) : null;
  };
  const pairs: Record<string, [unknown, unknown]> = {
    status: [STATES[ride.state], account.status],
    fare: [units(ride.quote.totalCents), account.fare],
    bookedAt: [seconds(ride.bookedAt), account.bookedAt],
    acceptedAt: [seconds(ride.acceptedAt), account.acceptedAt],
    arrivedAt: [seconds(ride.arrivedAt), account.arrivedAt],
    startedAt: [seconds(ride.startedAt), account.startedAt],
    endedAt: [seconds(ride.endedAt), account.endedAt],
    endedByTimeout: [ride.endedBy === 'timeout', account.endedByTimeout],
    disputedAt: [seconds(disputed ? problem.reportedAt : 0), account.disputedAt],
    settledAt: [seconds(settlement?.at), account.settledAt],
    riderOffer: [latest('rider'), account.riderOffer],
    driverOffer: [latest('driver'), account.driverOffer],
    due: [0n, account.riderDue + account.driverDue], // paid out in the same moment
  };
  return Object.entries(pairs).filter(([, [ours, chain]]) => ours !== chain).map(([name, [ours, chain]]) => `${name}: ${String(ours)} here, ${String(chain)} on-chain`);
}
