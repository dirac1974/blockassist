import { useEffect, useState, type ComponentType } from 'react';
import { REMOTE_GEO } from '../adapters/geo/remote';
import { MapShell } from './MapShell';
import type { TileMapProps } from './TileMap.web';
import type { RideMapProps } from './types';

export type { RideMapProps } from './types';

// MapLibre is large, so it is its own file and never delays the first screen. Until it is here, and
// for a map opened without a connection, the drawn map is shown; the tiles follow when there is one.
let loading: Promise<ComponentType<TileMapProps> | null> | null = null;
let Loaded: ComponentType<TileMapProps> | null = null;
const loadTiles = () => (loading ??= import('./TileMap.web')
  .then(async (m) => {
    if (!navigator.onLine) throw new Error('No connection');
    await m.loadWorker();
    return (Loaded = m.default);
  })
  .catch(() => { loading = null; return null; }));

export function RideMap(props: RideMapProps) {
  const [Tiles, setTiles] = useState(() => (navigator.onLine ? Loaded : null));
  useEffect(() => {
    if (!REMOTE_GEO || Tiles) return;
    let here = true;
    const load = () => { if (navigator.onLine) void loadTiles().then((T) => { if (here && T) setTiles(() => T); }); };
    load();
    window.addEventListener('online', load);
    return () => { here = false; window.removeEventListener('online', load); };
  }, [Tiles]);
  return <MapShell {...props} Tiles={REMOTE_GEO && Tiles ? Tiles : undefined} />;
}
