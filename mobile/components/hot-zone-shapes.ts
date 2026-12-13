// Pure translation from services/hot-zones (the single source of truth for
// zone geometry) to the shape react-native-maps' <Polygon> consumes.

import { HOT_ZONES, HotZone, ZoneId } from '../services/hot-zones';

export interface HotZoneShape {
  id: ZoneId;
  name: string;
  demandMultiplier: number;
  coordinates: Array<{ latitude: number; longitude: number }>;
  color: string;
}

const ZONE_COLORS: Record<ZoneId, string> = {
  strip: '#FF3B30',
  downtown: '#007AFF',
  fremont: '#AF52DE',
  airport: '#34C759',
  allegiant: '#FF9500',
  'convention-center': '#5AC8FA',
};

export function toMapShapes(zones: HotZone[] = HOT_ZONES): HotZoneShape[] {
  return zones.map((z) => ({
    id: z.id,
    name: z.name,
    demandMultiplier: z.demandMultiplier,
    coordinates: z.polygon.map((p) => ({ latitude: p.lat, longitude: p.lng })),
    color: ZONE_COLORS[z.id],
  }));
}

const PLACEHOLDER_KEY = /^REPLACE_|^$/;

/**
 * react-native-maps on Android uses Google Maps and crashes without a real API
 * key; iOS uses Apple Maps by default and needs none. Returns false when the
 * map would crash, so the screen can show a list instead.
 */
export function canRenderMap(platform: string, androidMapsKey: string | undefined | null): boolean {
  if (platform !== 'android') return true;
  return typeof androidMapsKey === 'string' && !PLACEHOLDER_KEY.test(androidMapsKey.trim());
}
