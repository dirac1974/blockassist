import type { Ride } from '@blockassist/core';

/** Somebody is in the car. A driver who asked for safety help still drives an ordinary trip: the rider can see this screen. */
export const inTheCar = (ride: Ride): boolean =>
  ride.state === 'in_trip' || (ride.state === 'safety_hold' && ride.held?.from === 'in_trip' && ride.endedAt === null);

export const underWay = (ride: Ride): boolean => ride.state === 'on_the_way' || ride.state === 'arrived' || inTheCar(ride);

/** This phone has erased who the rider is, although the ride goes on. Every rider has an id. */
export const isErased = (ride: Ride): boolean => ride.rider.id === '';
