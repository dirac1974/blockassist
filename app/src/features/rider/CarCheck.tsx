import { View } from 'react-native';
import type { Driver, Ride } from '@blockassist/core';
import { useT } from '@/i18n';
import { Avatar, CarAndPlate, CarDrawing, LicensePlate, MatchSign, space, Text, useTheme } from '@/ui';

export function useCarName(): (driver: Driver) => string {
  const t = useT('common');
  return ({ car }) => t('car.name', { color: car.colorName, make: car.make, model: car.model });
}

/** The two things to compare with the car at the curb, small enough to share the screen with the word and the number. */
export function CarCheck({ driver }: { driver: Driver }) {
  const { textScale, short } = useTheme();
  const carName = useCarName();
  const stacked = textScale >= 1.3;
  if (short) return <View style={{ gap: 4 }}><CarAndPlate car={driver.car} compact /><Text variant="bodyBold">{carName(driver)}</Text></View>;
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

const FEW = 10; // a share of fewer rides says nothing

export function DriverRow({ driver }: { driver: Driver }) {
  const t = useT('rider');
  const { ridesCompleted: count, ridesAllGood } = driver;
  const record = count === 0 ? t('live.firstRide') : count < FEW ? t('live.fewRides', { count }) : t('live.record', { count, percent: Math.floor((ridesAllGood / count) * 100) });
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
      <Avatar id={driver.photo ?? driver.id} />
      <View style={{ flex: 1 }}>
        <Text variant="place">{driver.firstName}</Text>
        <Text variant="small" tone="soft">{record}</Text>
      </View>
    </View>
  );
}

/** The word and who drove, in one line: while riding and afterwards. */
export function WordAndDriver({ ride, words, noCar = false }: { ride: Ride; words: string; noCar?: boolean }) {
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
        {noCar ? null : <Text variant="small" tone="soft">{carName(driver)}</Text>}
      </View>
    </View>
  );
}
