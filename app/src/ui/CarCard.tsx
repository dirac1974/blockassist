import { View } from 'react-native';
import type { Driver } from '@blockassist/core';
import { useT } from '@/i18n';
import { Avatar } from './Avatar';
import { CarDrawing } from './CarDrawing';
import { Icon } from './Icon';
import { Text } from './Text';
import { useTheme } from './theme';
import { space } from './tokens';

/** Who is coming and in what: the things to check before getting in. */
export function CarCard({ driver }: { driver: Pick<Driver, 'id' | 'firstName' | 'ridesCompleted' | 'ridesAllGood' | 'car' | 'photo'> }) {
  const t = useT('common');
  const { textScale } = useTheme();
  const { car, ridesCompleted: count } = driver;
  const record = count === 0 ? t('person.new') : t('person.record', { count, percent: Math.floor((driver.ridesAllGood / count) * 100) });
  const stacked = textScale >= 1.3;
  return (
    <View style={{ gap: space.lg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
        <Avatar id={driver.photo ?? driver.id} />
        <View style={{ flex: 1 }}>
          <Text variant="place">{driver.firstName}</Text>
          <Text variant="small" tone="soft">{record}</Text>
        </View>
      </View>
      <View style={{ flexDirection: stacked ? 'column' : 'row', alignItems: stacked ? 'flex-start' : 'center', justifyContent: 'space-between', gap: space.lg }}>
        <CarDrawing color={car.colorHex} van={car.wheelchairReady} width={176} />
        <LicensePlate plate={car.plate} />
      </View>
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
export function LicensePlate({ plate }: { plate: string }) {
  const t = useT('common');
  const { signShift } = useTheme();
  const ink = '#12211D';
  const fontSize = plate.length > 7 ? 25 : 29;
  return (
    <View role="img" aria-label={`${t('car.plateState')} ${[...plate.replace(/\W/g, '')].join(' ')}`} style={{ width: 152, height: 78, borderRadius: 10, backgroundColor: '#FFFFFF', borderWidth: 2.5, borderColor: ink, alignItems: 'center', justifyContent: 'center' }}>
      {[8, 132].map((left) => <View key={left} style={{ position: 'absolute', top: 9, left, width: 7, height: 7, borderRadius: 4, backgroundColor: ink }} />)}
      <Text aria-hidden variant="smallBold" maxScale={1} style={{ color: ink, lineHeight: 20, marginTop: 2 }}>{t('car.plateState')}</Text>
      <Text aria-hidden variant="sign" maxScale={1} style={{ color: ink, fontSize, lineHeight: 38, letterSpacing: 0.5, marginTop: fontSize * signShift - 2, marginBottom: 0 }}>{plate}</Text>
    </View>
  );
}
