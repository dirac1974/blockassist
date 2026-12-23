import type { LngLat } from '@blockassist/core';
import * as maplibregl from 'maplibre-gl';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Camera, Frame } from './camera';
import { middle } from './camera';
import type { MapColors } from './palette';
import { mapStyle } from './style';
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
  const [build, setBuild] = useState(0);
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
    let broken = false; // something did not arrive
    let shown = false;
    let arrived = false; // at least one street tile. Without it the map is "idle" and empty.
    const show = (on: boolean) => {
      if (shown !== on) latest.current.onReady(on);
      shown = on;
    };
    // Without a connection the tile will not come, and the drawn map has no hole where it would be.
    m.on('error', () => {
      broken = true;
      failures = navigator.onLine ? failures + 1 : FAILURES;
      if (failures >= FAILURES) show(false);
    });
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
    // A new map, because MapLibre 6.23 never finishes a tile that failed once and is refreshed.
    const online = () => { if (broken) { show(false); setBuild((n) => n + 1); } };
    window.addEventListener('online', online);
    place();
    return () => {
      window.removeEventListener('online', online);
      loaded.current = false;
      map.current = null;
      m.remove();
    };
    // A new colour scheme or font, or a connection that is back, builds a new map; everything else is updated below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colors, roadFont, build]);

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
