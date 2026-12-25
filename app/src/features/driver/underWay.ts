import type { Ride } from '@blockassist/core';

export const underWay = (ride: Ride): boolean => ['on_the_way', 'arrived', 'in_trip'].includes(ride.state);

/** This phone has erased who the rider is, although the ride goes on. Every rider has an id. */
export const isErased = (ride: Ride): boolean => ride.rider.id === '';
