import type { LngLat } from '@blockassist/core';

// Las Vegas, North Las Vegas, Henderson, Summerlin: west, south, east, north.
export const SERVICE_AREA = [-115.4, 35.94, -114.92, 36.34] as const;
export const LAS_VEGAS: LngLat = [-115.17, 36.13];

export function inServiceArea([lng, lat]: LngLat): boolean {
  return lng >= SERVICE_AREA[0] && lat >= SERVICE_AREA[1] && lng <= SERVICE_AREA[2] && lat <= SERVICE_AREA[3];
}
