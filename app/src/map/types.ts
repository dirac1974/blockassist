import type { LngLat, Place } from '@blockassist/core';

export interface Padding { top: number; right: number; bottom: number; left: number }
export interface MapCar { at: LngLat; bearing: number; color?: string } // color: the driver's real car, so people can match it

export interface MapWords {
  you: string; // on the pickup sign
  pickHere: string; // on the sign in the middle while choosing a point
  zoomIn: string;
  zoomOut: string;
  wholeRide: string; // brings the ride back into view after the map was moved
  moveHint: string; // added to the label when the map can be moved
}

export const ENGLISH: MapWords = {
  you: 'You',
  pickHere: 'Pick up here',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  wholeRide: 'Show the whole ride',
  moveHint: 'Use the arrow keys to move the map.',
};

export interface RideMapProps {
  accessibilityLabel: string; // say what the map shows in words: "Your driver is 4 minutes away on Flamingo Rd"
  pickup?: Pick<Place, 'at'> | null;
  dropoff?: Pick<Place, 'at' | 'name'> | null;
  route?: readonly LngLat[] | null; // two points mean an estimate and are drawn dashed
  car?: MapCar | null;
  padding?: Partial<Padding>; // what panels cover, so signs and route stay in the open part
  interactive?: boolean; // may be moved and zoomed. Always on while choosing a point.
  onPickPoint?: (at: LngLat) => void; // set: the map moves under a sign fixed in the middle. Called when it rests.
  onPickMove?: () => void; // the map started to move, so an address already on screen is out of date
  scheme?: 'light' | 'dark'; // default: the app's
  words?: Partial<MapWords>;
}
