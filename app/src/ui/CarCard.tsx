import { View } from 'react-native';
import type { Driver } from '@blockassist/core';
import { useT } from '@/i18n';
import { Avatar } from './Avatar';
import { CarDrawing } from './CarDrawing';
import { Icon } from './Icon';
import { Text } from './Text';
import { useTheme } from './theme';
import { space } from './tokens';

/** The car and its plate, to compare with the one at the curb. `compact`: 60 high, for short windows. */
export function CarAndPlate({ car, compact = false }: { car: Driver['car']; compact?: boolean }) {
  const { textScale } = useTheme();
  const stacked = textScale >= 1.3;
  return (
    <View style={{ flexDirection: stacked ? 'column' : 'row', alignItems: stacked ? 'flex-start' : 'center', justifyContent: 'space-between', gap: compact ? space.md : space.lg }}>
      <CarDrawing color={car.colorHex} van={car.wheelchairReady} width={compact ? 140 : 176} />
      <LicensePlate plate={car.plate} compact={compact} />
    </View>
  );
}

/** Who is coming and in what: the things to check before getting in. */
export function CarCard({ driver }: { driver: Pick<Driver, 'id' | 'firstName' | 'ridesCompleted' | 'ridesAllGood' | 'car' | 'photo'> }) {
  const t = useT('common');
  const { car, ridesCompleted: count } = driver;
  const record = count === 0 ? t('person.new') : t('person.record', { count, percent: Math.floor((driver.ridesAllGood / count) * 100) });
  return (
    <View style={{ gap: space.lg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
        <Avatar id={driver.photo ?? driver.id} />
        <View style={{ flex: 1 }}>
          <Text variant="place">{driver.firstName}</Text>
          <Text variant="small" tone="soft">{record}</Text>
        </View>
      </View>
      <CarAndPlate car={car} />
      <View style={{ gap: space.xs }}>
        <Text variant="bodyBold">{t('car.name', { color: car.colorName, make: car.make, model: car.model })}</Text>
        {car.wheelchairReady ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <Icon name="wheelchair" color="goText" size={24} />
            <Text variant="small" style={{ flexShrink: 1 }}>{t('car.wheelchair')}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** Colours stay the same at night: it has to look like the plate on the car. */
export function LicensePlate({ plate, compact = false }: { plate: string; compact?: boolean }) {
  const t = useT('common');
  const { signShift } = useTheme();
  const ink = '#12211D';
  const fontSize = (plate.length > 7 ? 25 : 29) - (compact ? 4 : 0);
  const [width, height] = compact ? [132, 60] : [152, 78];
  return (
    <View role="img" aria-label={`${t('car.plateState')} ${[...plate.replace(/\W/g, '')].join(' ')}`} style={{ width, height, borderRadius: 10, backgroundColor: '#FFFFFF', borderWidth: 2.5, borderColor: ink, alignItems: 'center', justifyContent: 'center' }}>
      {(compact ? [] : [8, 132]).map((left) => <View key={left} style={{ position: 'absolute', top: 9, left, width: 7, height: 7, borderRadius: 4, backgroundColor: ink }} />)}
      <Text aria-hidden variant="smallBold" maxScale={1} style={{ color: ink, lineHeight: 20, marginTop: compact ? 0 : 2 }}>{t('car.plateState')}</Text>
      <Text aria-hidden variant="sign" maxScale={1} style={{ color: ink, fontSize, lineHeight: compact ? 30 : 38, letterSpacing: 0.5, marginTop: fontSize * signShift - 2, marginBottom: 0 }}>{plate}</Text>
    </View>
  );
}
