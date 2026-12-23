import { View } from 'react-native';
import Svg, { G, Path, Rect } from 'react-native-svg';
import { useTheme } from './theme';

const MINOR = 'M-60 150H1300M-60 330H1300M-60 610H1300M-60 780H1300M-60 1060H1300M90 -60V1300M250 -60V1300M560 -60V1300M700 -60V1300M1010 -60V1300M1160 -60V1300M400 330V610M860 610V1060M400 780V1300M860 -60V330';
const MAJOR = 'M-60 470H1300M-60 930H1300M410 -60V330C410 420 480 440 480 530V1300M860 330V610';
const HIGHWAY = 'M-60 1180C240 1130 330 1010 520 860S900 640 1300 560';

/** Quiet streets with no names: what wide windows show beside pages that have no map, and while a map loads. */
export function StreetBackdrop() {
  const { c } = useTheme();
  return (
    <View aria-hidden style={{ flex: 1, backgroundColor: c.land, overflow: 'hidden' }}>
      <Svg width="100%" height="100%" viewBox="0 0 1200 1200" preserveAspectRatio="xMidYMid slice">
        <G transform="rotate(-7 600 600)" fill="none" strokeLinecap="round">
          <Rect x={575} y={625} width={110} height={140} rx={6} fill={c.roadEdge} />
          <Rect x={105} y={165} width={130} height={150} rx={6} fill={c.roadEdge} />
          <Rect x={1025} y={795} width={120} height={120} rx={6} fill={c.roadEdge} />
          <Path d={MINOR} stroke={c.road} strokeWidth={9} />
          <Path d={MAJOR} stroke={c.roadEdge} strokeWidth={24} />
          <Path d={MAJOR} stroke={c.road} strokeWidth={20} />
          <Path d={HIGHWAY} stroke={c.roadEdge} strokeWidth={42} />
          <Path d={HIGHWAY} stroke={c.road} strokeWidth={36} />
          <Path d={HIGHWAY} stroke={c.roadEdge} strokeWidth={3} />
        </G>
      </Svg>
    </View>
  );
}
