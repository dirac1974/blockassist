import type { Driver, Place } from '@blockassist/core';
import { View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { StreetBackdrop } from '../StreetBackdrop';
import { useTheme } from '../theme';

const at = [-115.14, 36.12] as const;
export const HOME: Place = { id: 'home', name: 'Home', detail: '418 Maple Street', at, kind: 'home' };
export const HOSPITAL: Place = { id: 'h', name: 'Desert Springs Hospital', detail: '2075 E Flamingo Rd', at, kind: 'medical' };
export const SHOP: Place = { id: 's', name: 'Smith’s on Maryland', detail: '2540 S Maryland Pkwy', at, kind: 'shop' };
export const AIRPORT: Place = { id: 'a', name: 'Airport, Terminal 1', detail: '5757 Wayne Newton Blvd', at, kind: 'airport' };

export const MARISOL: Driver = {
  id: 'marisol', firstName: 'Marisol', photo: 'long:2:0', ridesCompleted: 212, ridesAllGood: 208,
  car: { colorName: 'Blue', colorHex: '#2F5F9E', make: 'Toyota', model: 'Camry', plate: '48K-192', wheelchairReady: false },
};
export const WALTER: Driver = {
  id: 'walter', firstName: 'Walter', photo: 'bald:3:3', ridesCompleted: 1, ridesAllGood: 1,
  car: { colorName: 'White', colorHex: '#F4F5F2', make: 'Chrysler', model: 'Pacifica', plate: 'LV 7204', wheelchairReady: true },
};

/** Stands in for the real map, which src/map owns. */
export function SampleMap() {
  const { c } = useTheme();
  return (
    <View aria-hidden style={{ flex: 1 }}>
      <StreetBackdrop />
      <View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}>
        <Svg width="100%" height="100%" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice">
          <Path d="M96 226L108 176L222 150L240 92L312 78" fill="none" stroke={c.route} strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" />
          <Rect x={82} y={212} width={28} height={28} rx={5} fill={c.you} stroke={c.ink} strokeWidth={2.500} />
          <Rect x={298} y={64} width={28} height={28} rx={5} fill={c.sign} stroke={c.onSign} strokeWidth={2.500} />
        </Svg>
      </View>
    </View>
  );
}
