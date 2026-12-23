import type { ExpressionSpecification, FilterSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl';
import { ROAD_TEXT } from './chooseLabels';
import type { MapColors } from './palette';
import { ROAD_WIDTH, ROUTE_WIDTH } from './widths';

type Stops = readonly (readonly [number, number])[];
type Width = ExpressionSpecification;
const width = (stops: Stops, extra = 0) => ['interpolate', ['linear'], ['zoom'], ...stops.flatMap(([z, w]) => [z, w + extra])] as unknown as Width;

const MINOR: Stops = [[13, 0.5], [14, 1.5], [16, 7], [18, 20]];
const RAMP: Stops = [[11, 0.8], [14, 4], [16, 9], [18, 18]];

const line = ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false] as unknown as ExpressionSpecification;
const cls = (...names: string[]) => ['match', ['get', 'class'], names, true, false] as unknown as ExpressionSpecification;
const all = (...parts: unknown[]) => ['all', ...parts] as unknown as FilterSpecification;
const NOT_RAMP = ['!=', ['get', 'ramp'], 1];

// Road signs say "Flamingo Rd", the tiles say "West Flamingo Road".
const PREFIX = ['North ', 'South ', 'East ', 'West '];
const SUFFIX = [['Road', 'Rd'], ['Avenue', 'Ave'], ['Boulevard', 'Blvd'], ['Street', 'St'], ['Drive', 'Dr'], ['Parkway', 'Pkwy'], ['Lane', 'Ln'], ['Highway', 'Hwy'], ['Court', 'Ct']] as const;
function signName(): ExpressionSpecification {
  const name = ['to-string', ['get', 'name']];
  const bare = ['case', ...PREFIX.flatMap((p) => [['==', ['slice', name, 0, p.length], p], ['slice', name, p.length]]), name];
  const v = ['var', 'bare'];
  const short = ['case', ...SUFFIX.flatMap(([long, s]) => [
    ['all', ['>', ['length', v], long.length + 2], ['==', ['slice', v, ['-', ['length', v], long.length + 1]], ` ${long}`]],
    ['concat', ['slice', v, 0, ['-', ['length', v], long.length]], s],
  ]), v];
  return ['let', 'bare', bare, short] as unknown as ExpressionSpecification;
}

export const TILES_URL = 'https://tiles.openfreemap.org/planet';

// Our own map: quiet land and white roads. No glyph or sprite server is
// named, so MapLibre draws the letters with the app's own fonts and tells no further host anything.
export function mapStyle(colors: MapColors, roadFont: string): StyleSpecification {
  const source = 'tiles';
  const road = (id: string, filter: FilterSpecification, stops: Stops, color: string, extra: number, minzoom: number): LayerSpecification => ({
    id, type: 'line', source, 'source-layer': 'transportation', filter, minzoom,
    layout: { 'line-cap': extra ? 'butt' : 'round', 'line-join': 'round' },
    paint: { 'line-color': color, 'line-width': width(stops, extra) },
  });
  const fill = (id: string, layer: string, color: string, filter?: FilterSpecification): LayerSpecification =>
    ({ id, type: 'fill', source, 'source-layer': layer, ...(filter ? { filter } : {}), paint: { 'fill-color': color } });

  const minor = all(line, cls('minor'));
  const tertiary = all(line, cls('tertiary'), NOT_RAMP);
  const secondary = all(line, cls('secondary'), NOT_RAMP);
  const primary = all(line, cls('primary'), NOT_RAMP);
  const ramp = all(line, ['==', ['get', 'ramp'], 1]);
  const freeway = all(line, cls('motorway', 'trunk'), NOT_RAMP);

  // Main roads and landmarks are written by Labels.tsx, over both maps. Small streets are named only when
  // zoomed in far enough to choose a door.
  const names: LayerSpecification = {
    id: 'street-names', type: 'symbol', source, 'source-layer': 'transportation_name', filter: all(line, cls('minor')), minzoom: 15.5,
    layout: {
      'symbol-placement': 'line', 'symbol-spacing': 520, 'text-field': signName(), 'text-font': [roadFont, 'sans-serif'],
      'text-size': ROAD_TEXT, 'text-max-angle': 25, 'text-padding': 12,
    },
    paint: { 'text-color': colors.label, 'text-halo-color': colors.halo, 'text-halo-width': 2 },
  };

  return {
    version: 8,
    sources: {
      tiles: { type: 'vector', url: TILES_URL },
      route: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    },
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': colors.land } },
      fill('grass', 'landcover', colors.park, all(cls('grass', 'wood'))),
      fill('park', 'park', colors.park, all(['==', ['geometry-type'], 'Polygon'], ['!=', ['get', 'class'], 'protected_area'])),
      fill('airport', 'aeroway', colors.airport, all(['==', ['geometry-type'], 'Polygon'])),
      { id: 'runway', type: 'line', source, 'source-layer': 'aeroway', filter: all(line, cls('runway')), paint: { 'line-color': colors.runway, 'line-width': width([[11, 2], [14, 12], [17, 60]]) } },
      fill('water', 'water', colors.water),
      { ...fill('building', 'building', colors.building), minzoom: 14.5 } as LayerSpecification,

      road('minor-edge', minor, MINOR, colors.roadEdge, 1.5, 13.5),
      road('tertiary-edge', tertiary, ROAD_WIDTH.d, colors.roadEdge, 1.5, 12),
      road('ramp-edge', ramp, RAMP, colors.roadEdge, 2, 12),
      road('secondary-edge', secondary, ROAD_WIDTH.c, colors.roadEdge, 2, 10),
      road('primary-edge', primary, ROAD_WIDTH.b, colors.roadEdge, 2, 9),
      road('minor', minor, MINOR, colors.road, 0, 13),
      road('tertiary', tertiary, ROAD_WIDTH.d, colors.road, 0, 11.5),
      road('ramp', ramp, RAMP, colors.road, 0, 11),
      road('secondary', secondary, ROAD_WIDTH.c, colors.road, 0, 10),
      road('primary', primary, ROAD_WIDTH.b, colors.road, 0, 9),
      road('freeway-edge', freeway, ROAD_WIDTH.a, colors.freewayEdge, 3, 8),
      road('freeway', freeway, ROAD_WIDTH.a, colors.road, 0, 8),

      {
        id: 'route-edge', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': colors.routeEdge, 'line-width': width(ROUTE_WIDTH, 6) },
      },
      {
        id: 'route', type: 'line', source: 'route', filter: ['!=', ['get', 'estimate'], true], layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': colors.route, 'line-width': width(ROUTE_WIDTH) },
      },
      {
        id: 'route-estimate', type: 'line', source: 'route', filter: ['==', ['get', 'estimate'], true], layout: { 'line-cap': 'butt', 'line-join': 'round' },
        paint: { 'line-color': colors.route, 'line-width': width(ROUTE_WIDTH), 'line-dasharray': [2, 1.4] },
      },

      // Small streets are named only when zoomed in far enough to choose a door.
      names,
    ],
  };
}
