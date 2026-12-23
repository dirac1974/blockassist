import { useEffect, useState, type ComponentType } from 'react';
import { REMOTE_GEO } from '../adapters/geo/remote';
import { MapShell } from './MapShell';
import type { TileMapProps } from './TileMap.web';
import type { RideMapProps } from './types';

export type { RideMapProps } from './types';

// MapLibre is large, so it is its own file and never delays the first screen. If it cannot be
// downloaded, the drawn map simply stays.
let loading: Promise<ComponentType<TileMapProps> | null> | null = null;
let Loaded: ComponentType<TileMapProps> | null = null;
const loadTiles = () => (loading ??= import('./TileMap.web').then((m) => (Loaded = m.default)).catch(() => { loading = null; return null; }));

export function RideMap(props: RideMapProps) {
  const [Tiles, setTiles] = useState(() => Loaded);
  useEffect(() => {
    if (!REMOTE_GEO || Tiles) return;
    let here = true;
    void loadTiles().then((T) => { if (here && T) setTiles(() => T); });
    return () => { here = false; };
  }, [Tiles]);
  return <MapShell {...props} Tiles={REMOTE_GEO && Tiles ? Tiles : undefined} />;
}
