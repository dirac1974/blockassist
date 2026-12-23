import { memo, useMemo } from 'react';
import Svg, { G, Path, Rect } from 'react-native-svg';
import type { LngLat } from '@blockassist/core';
import { middle, type Camera, type Frame } from './camera';
import type { MapColors } from './palette';
import { DRAWN_ZOOM, drawnRoads, toDrawn, type RoadClass } from './roads';
import { isEstimate, ROAD_WIDTH, ROUTE_WIDTH, routeEdgeWidth, widthAt } from './widths';

interface Props { camera: Camera; frame: Frame; route: readonly LngLat[]; colors: MapColors }

const Ground = memo(function Ground({ zoom, scale, colors }: { zoom: number; scale: number; colors: MapColors }) {
  const { paths } = drawnRoads();
  const w = (cls: RoadClass) => widthAt(ROAD_WIDTH[cls], zoom);
  const edge = (cls: RoadClass) => (w(cls) + (cls === 'a' ? 3 : 2)) / scale;
  const line = { fill: 'none', strokeLinejoin: 'round', strokeLinecap: 'round' } as const;
  return (
    <>
      <Path d={paths.airport} fill={colors.airport} />
      <Path d={paths.park} fill={colors.park} />
      <Path d={paths.water} fill={colors.water} />
      <Path d={paths.runway} {...line} strokeLinecap="butt" stroke={colors.runway} strokeWidth={12} />
      <Path d={paths.d} {...line} stroke={colors.roadEdge} strokeWidth={edge('d')} />
      <Path d={paths.c} {...line} stroke={colors.roadEdge} strokeWidth={edge('c')} />
      <Path d={paths.b} {...line} stroke={colors.roadEdge} strokeWidth={edge('b')} />
      <Path d={paths.d} {...line} stroke={colors.road} strokeWidth={w('d') / scale} />
      <Path d={paths.c} {...line} stroke={colors.road} strokeWidth={w('c') / scale} />
      <Path d={paths.b} {...line} stroke={colors.road} strokeWidth={w('b') / scale} />
      <Path d={paths.a} {...line} stroke={colors.freewayEdge} strokeWidth={edge('a')} />
      <Path d={paths.a} {...line} stroke={colors.road} strokeWidth={w('a') / scale} />
    </>
  );
});

// The map that needs no network: it is there first, and it stays when tiles cannot be loaded.
export function DrawnMap({ camera, frame, route, colors }: Props) {
  const { center, zoom } = camera;
  const { width, height } = frame;
  const scale = 2 ** (zoom - DRAWN_ZOOM);
  const m = middle(frame);
  const c = toDrawn(center);
  const left = m.x - c.x * scale;
  const top = m.y - c.y * scale;

  const routePath = useMemo(() => route.map(toDrawn).map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(''), [route]);

  const dash = isEstimate(route) ? [14 / scale, 14 / scale] : undefined;
  const routeLine = { d: routePath, fill: 'none', strokeLinejoin: 'round', strokeLinecap: 'round' } as const;
  return (
    <Svg width={width} height={height} aria-hidden>
      <Rect width={width} height={height} fill={colors.land} />
      <G transform={`translate(${left} ${top}) scale(${scale})`}>
        <Ground zoom={zoom} scale={scale} colors={colors} />
        {route.length > 1 && (
          <>
            <Path {...routeLine} stroke={colors.routeEdge} strokeWidth={routeEdgeWidth(zoom) / scale} />
            <Path {...routeLine} stroke={colors.route} strokeWidth={widthAt(ROUTE_WIDTH, zoom) / scale} strokeDasharray={dash} />
          </>
        )}
      </G>
    </Svg>
  );
}
