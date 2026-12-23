import { View } from 'react-native';
import type { Driver, Ride } from '@blockassist/core';
import { useT } from '@/i18n';
import { Avatar, CarDrawing, LicensePlate, MatchSign, space, Text, useTheme } from '@/ui';

export function useCarName(): (driver: Driver) => string {
  const t = useT('common');
  return ({ car }) => t('car.name', { color: car.colorName, make: car.make, model: car.model });
}

/** The two things to compare with the car at the curb, small enough to share the screen with the word and the number. */
export function CarCheck({ driver }: { driver: Driver }) {
  const { textScale } = useTheme();
  const carName = useCarName();
  const stacked = textScale >= 1.3;
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: stacked ? 'column' : 'row', alignItems: stacked ? 'flex-start' : 'center', justifyContent: 'space-between', gap: space.md }}>
        <CarDrawing color={driver.car.colorHex} van={driver.car.wheelchairReady} width={176} />
        <LicensePlate plate={driver.car.plate} />
      </View>
      <Text variant="bodyBold">{carName(driver)}</Text>
    </View>
  );
}

export function DriverRow({ driver }: { driver: Driver }) {
  const t = useT('common');
  const { ridesCompleted: count, ridesAllGood } = driver;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
      <Avatar id={driver.photo ?? driver.id} />
      <View style={{ flex: 1 }}>
        <Text variant="place">{driver.firstName}</Text>
        <Text variant="small" tone="soft">{count === 0 ? t('person.new') : t('person.record', { count, percent: Math.floor((ridesAllGood / count) * 100) })}</Text>
      </View>
    </View>
  );
}

/** The word and who drove, in one line: while riding and afterwards. */
export function WordAndDriver({ ride, words }: { ride: Ride; words: string }) {
  const { textScale } = useTheme();
  const carName = useCarName();
  const { driver, signWord } = ride;
  if (!driver || !signWord) return null;
  const stacked = textScale >= 1.3;
  return (
    <View style={{ flexDirection: stacked ? 'column' : 'row', alignItems: stacked ? 'flex-start' : 'center', gap: space.lg }}>
      <MatchSign size="inline" word={signWord} />
      <View style={{ flexShrink: 1 }}>
        <Text variant="smallBold">{words}</Text>
        <Text variant="small" tone="soft">{carName(driver)}</Text>
      </View>
    </View>
  );
}
