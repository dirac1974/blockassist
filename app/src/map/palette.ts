import { dark, light } from '../ui/tokens';

export interface MapColors {
  land: string; park: string; water: string; airport: string; runway: string; building: string;
  road: string; roadEdge: string; freewayEdge: string;
  label: string; landmark: string; halo: string;
  route: string; routeEdge: string;
  pole: string; carEdge: string;
}

export const MAP_COLORS: Record<'light' | 'dark', MapColors> = {
  light: {
    land: light.land, park: '#D3E4D8', water: '#C3D8DE', airport: '#D9E3DF', runway: '#C9D5D0', building: '#D8E3DE',
    road: light.road, roadEdge: light.roadEdge, freewayEdge: '#A9BBB3',
    label: light.ink, landmark: light.soft, halo: '#FFFFFF',
    route: light.route, routeEdge: '#FFFFFF',
    pole: light.ink, carEdge: light.ink,
  },
  dark: {
    land: dark.land, park: '#152A20', water: '#132B33', airport: '#182521', runway: '#24342E', building: '#17251F',
    road: dark.road, roadEdge: '#0C1613', freewayEdge: '#51695F',
    label: dark.ink, landmark: dark.soft, halo: dark.land,
    route: dark.route, routeEdge: '#0B1512',
    pole: dark.ink, carEdge: light.ink,
  },
};
