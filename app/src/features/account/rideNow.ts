import type { Ride } from '@blockassist/core';

const GOING: Ride['state'][] = ['searching', 'on_the_way', 'arrived', 'in_trip'];

/** A safety report during a trip only stops the money: until the trip has ended, the person may still be sitting in the car. */
export const inTheCar = (ride: Ride): boolean =>
  ride.state === 'in_trip' || (ride.state === 'safety_hold' && ride.held?.from === 'in_trip' && ride.endedAt === null);

export const stillGoing = (ride: Ride): boolean => GOING.includes(ride.state) || inTheCar(ride);
