import type { LngLat } from '@blockassist/core';
import * as maplibregl from 'maplibre-gl';
import { useEffect, useLayoutEffect, useRef } from 'react';
import type { Camera, Frame } from './camera';
import { middle } from './camera';
import type { MapColors } from './palette';
import { mapStyle, TILES_URL } from './style';
import { isEstimate } from './widths';

// Metro does not bundle the worker file, so it is served from public/ (copied from maplibre-gl/dist;
// it must be the same version as the package). MapLibre fetches it again for every new map, and one that
// fails leaves that map dead for good. So it is fetched once, before the first map, and kept.
export async function loadWorker() {
  const answer = await fetch('/maplibre-gl-worker.mjs');
  if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
  maplibregl.setWorkerUrl(URL.createObjectURL(new Blob([await answer.text()], { type: 'text/javascript' })));
}

const FAILURES = 3;

export interface TileMapProps {
  camera: Camera; frame: Frame; route: readonly LngLat[]; colors: MapColors; roadFont: string;
  onReady: (ready: boolean) => void; // false: show the drawn map again
}

const routeData = (route: readonly LngLat[]) => ({
  type: 'FeatureCollection' as const,
  features: route.length < 2 ? [] : [{
    type: 'Feature' as const,
    properties: { estimate: isEstimate(route) },
    geometry: { type: 'LineString' as const, coordinates: route.map((p) => [p[0], p[1]]) },
  }],
});

// Draws tiles for a camera that MapShell owns. MapLibre handles no input here, so the tile map and the
// drawn map behave the same and signs drawn on top always line up.
export default function TileMap({ camera, frame, route, colors, roadFont, onReady }: TileMapProps) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const loaded = useRef(false);
  const latest = useRef({ camera, frame, route, onReady });
  latest.current = { camera, frame, route, onReady };

  const place = () => {
    const m = map.current;
    if (!m) return;
    const { camera: c, frame: f } = latest.current;
    const mid = middle(f);
    m.jumpTo({ center: [c.center[0], c.center[1]], zoom: c.zoom, padding: { left: 0, top: 0, right: 0, bottom: 0 } });
    const shift: [number, number] = [f.width / 2 - mid.x, f.height / 2 - mid.y];
    if (shift[0] || shift[1]) m.jumpTo({ center: m.unproject([f.width / 2 + shift[0], f.height / 2 + shift[1]]) });
  };

  useEffect(() => {
    if (!box.current) return;
    let m: maplibregl.Map;
    try {
      m = new maplibregl.Map({
        container: box.current, style: mapStyle(colors, roadFont), interactive: false, attributionControl: false,
        center: [latest.current.camera.center[0], latest.current.camera.center[1]], zoom: latest.current.camera.zoom,
        fadeDuration: 0, trackResize: false, renderWorldCopies: false,
      });
    } catch {
      latest.current.onReady(false); // no WebGL
      return;
    }
    map.current = m;
    let failures = 0;
    let shown = false;
    let arrived = false; // at least one street tile. Without it the map is "idle" and empty.
    const show = (on: boolean) => {
      if (shown !== on) latest.current.onReady(on);
      shown = on;
    };
    m.on('error', () => { if (++failures >= FAILURES) show(false); });
    m.on('sourcedata', (e) => {
      if (e.sourceId !== 'tiles' || e.tile?.state !== 'loaded') return;
      arrived = true;
      failures = 0;
    });
    m.on('load', () => {
      loaded.current = true;
      (m.getSource('route') as maplibregl.GeoJSONSource).setData(routeData(latest.current.route));
      place();
    });
    m.on('idle', () => { if (arrived && failures < FAILURES && m.areTilesLoaded()) show(true); });
    m.getCanvas().addEventListener('webglcontextlost', () => show(false));
    const online = () => {
      failures = 0;
      if (arrived) m.refreshTiles('tiles');
      else m.getSource<maplibregl.VectorTileSource>('tiles')?.setUrl(TILES_URL); // the list of tiles may be missing too
    };
    window.addEventListener('online', online);
    place();
    return () => {
      window.removeEventListener('online', online);
      loaded.current = false;
      map.current = null;
      m.remove();
    };
    // A new colour scheme or font builds a new map; everything else is updated below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colors, roadFont]);

  useEffect(() => {
    if (loaded.current) (map.current?.getSource('route') as maplibregl.GeoJSONSource | undefined)?.setData(routeData(route));
  }, [route]);

  const { width, height } = frame;
  useLayoutEffect(() => { map.current?.resize(); place(); }, [width, height]);
  // Drawn in the same frame as the signs on top. Otherwise they swim against the map while it moves.
  useLayoutEffect(() => {
    place();
    if (loaded.current) map.current?.redraw();
  }, [camera, frame]);

  return <div ref={box} aria-hidden style={{ position: 'absolute', inset: 0, overflow: 'hidden' }} />;
}
