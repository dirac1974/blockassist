import type { Ride } from '@blockassist/core';

const GOING: Ride['state'][] = ['searching', 'on_the_way', 'arrived', 'in_trip'];

export const stillGoing = (ride: Ride): boolean => GOING.includes(ride.state);

const DAY = 86_400_000;
/** The driver alone can end a ride, so for a while Help goes on as if the rider could still be in the car. */
export const justOver = (ride: Ride, now: number): boolean => ride.endedAt !== null && now - ride.endedAt < DAY;
