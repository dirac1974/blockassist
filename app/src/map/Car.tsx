import { View } from 'react-native';
import Svg, { Ellipse, Path, Rect } from 'react-native-svg';
import type { XY } from './camera';

const WIDTH = 30;
const HEIGHT = 58;

// A car from above, pointing north before it is turned. The ink edge keeps any paint colour visible.
export function Car({ at, bearing, color, edge, ring }: { at: XY; bearing: number; color: string; edge: string; ring: string }) {
  return (
    <View
      testID="map-car"
      style={{ position: 'absolute', left: at.x - WIDTH / 2, top: at.y - HEIGHT / 2, width: WIDTH, height: HEIGHT, transform: [{ rotate: `${bearing}deg` }], pointerEvents: 'none' }}
    >
      <Svg width={WIDTH} height={HEIGHT} viewBox="0 0 30 58">
        <Path d="M3 14C3 5 8 1.500 15 1.500S27 5 27 14V46C27 53 23 56.500 15 56.500S3 53 3 46Z" fill={ring} stroke={ring} strokeWidth={3} />
        <Ellipse cx={2.6} cy={21} rx={2.2} ry={1.6} fill={edge} />
        <Ellipse cx={27.4} cy={21} rx={2.2} ry={1.6} fill={edge} />
        <Path d="M4.500 14.500C4.500 6.500 9 3 15 3S25.500 6.500 25.500 14.500V45.500C25.500 52 22 55 15 55S4.500 52 4.500 45.500Z" fill={color} stroke={edge} strokeWidth={2} />
        <Path d="M7 21C9.500 18.300 20.500 18.300 23 21L21.300 27.500H8.700Z" fill={edge} />
        <Path d="M8.800 43H21.200L22.600 47.500C20 49.200 10 49.200 7.400 47.500Z" fill={edge} />
        <Path d="M7 24.500V44M23 24.500V44" stroke={edge} strokeWidth={1.6} fill="none" />
        <Rect x={6.600} y={5.800} width={5} height={2.600} rx={1.300} fill="#FFF3C9" stroke={edge} strokeWidth={0.800} transform="rotate(-24 9 7)" />
        <Rect x={18.400} y={5.800} width={5} height={2.600} rx={1.300} fill="#FFF3C9" stroke={edge} strokeWidth={0.800} transform="rotate(24 21 7)" />
      </Svg>
    </View>
  );
}
