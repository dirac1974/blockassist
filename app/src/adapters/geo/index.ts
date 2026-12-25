import * as Location from 'expo-location';
import type { Locator, Places, Router } from '../../ports';
import { createLocator } from './locator';
import { createPlaces } from './places';
import { getJson, REMOTE_GEO } from './remote';
import { createRouter } from './router';

export { inServiceArea, LAS_VEGAS } from './area';
export { bearing, distanceMeters, lengthMeters, positionAlong, shortestTurn } from './geometry';
export { PRACTICE_HOME } from './places.data';
export { sketchRoute, sketchRoutes } from './sketch';

export function createGeo(): { places: Places; router: Router; locator: Locator } {
  const net = { getJson, remote: REMOTE_GEO };
  return { places: createPlaces(net), router: createRouter(net), locator: createLocator(Location) };
}
