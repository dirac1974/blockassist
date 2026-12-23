import { useEffect, useRef } from 'react';
import { Platform, View } from 'react-native';
import type { Needs, Place, Ride } from '@blockassist/core';
import { useT } from '@/i18n';
import { Avatar, Button, Icon, Text, announce, space, useTheme, type IconName } from '@/ui';
import { openMapApp } from './mapApp';
import { useTry } from './useTry';

const NEEDS: { key: keyof Needs; icon: IconName }[] = [
  { key: 'wheelchair', icon: 'wheelchair' }, { key: 'walker', icon: 'walker' }, { key: 'doorHelp', icon: 'door' }, { key: 'serviceAnimal', icon: 'animal' },
];

export const hasNeeds = (needs: Needs): boolean => NEEDS.some(({ key }) => needs[key]);

export function NeedsList({ needs }: { needs: Needs }) {
  const t = useT('driver');
  const wanted = NEEDS.filter(({ key }) => needs[key]);
  if (wanted.length === 0) return null;
  return (
    <View role="list" style={{ gap: space.sm }}>
      {wanted.map(({ key, icon }) => (
        <View key={key} role="listitem" style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <Icon name={icon} color="goText" />
          <Text variant="bodyBold" style={{ flexShrink: 1 }}>{t(`need.${key}`)}</Text>
        </View>
      ))}
    </View>
  );
}

/** Where to drive now, readable at arm's length. */
export function Destination({ place }: { place: Place }) {
  return (
    <View>
      <Text variant="placeBig">{place.name}</Text>
      {place.detail ? <Text variant="lead">{place.detail}</Text> : null}
    </View>
  );
}

export function OpenMapButton({ place }: { place: Place }) {
  const t = useT('driver');
  const { run, error } = useTry();
  return (
    <View style={{ gap: space.sm }}>
      <Button kind="secondary" icon="navigate" label={t('way.openMap')} onPress={() => void run(() => openMapApp(place.at))} />
      {error ? <Text role="alert" variant="bodyBold" tone="danger">{t('error.map', { address: place.detail || place.name })}</Text> : null}
    </View>
  );
}

export function RiderLine({ ride, label }: { ride: Ride; label?: string }) {
  const t = useT('common');
  const { firstName, ridesCompleted: count, photo, id } = ride.rider;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
      <Avatar id={photo ?? id} size={60} />
      <View style={{ flex: 1 }}>
        <Text variant="bodyBold">{label ?? firstName}</Text>
        <Text variant="small" tone="soft">{count === 0 ? t('person.new') : t('person.rides', { count })}</Text>
      </View>
    </View>
  );
}

/** Words under the main button's label: a warning about the road, or why the last tap did not work. */
export function FooterNote({ error, children }: { error: string | null; children?: string }) {
  if (error) return <Text role="alert" variant="bodyBold" tone="danger" align="center">{error}</Text>;
  return children ? <Text variant="small" align="center">{children}</Text> : null;
}

/** Phones read this out when the page changes by itself. Browsers go to the new heading instead, which `Screen` does. */
export function useSpoken(text: string, options: { web?: boolean } = {}) {
  useEffect(() => {
    if (Platform.OS !== 'web' || options.web) announce(text);
    // Only when the page appears, not each time the minutes change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/** Says `text` once, when `now` becomes true while the page is open. */
export function useSpokenOnce(now: boolean, text: string) {
  const before = useRef(now);
  useEffect(() => {
    if (now && !before.current) announce(text);
    before.current ||= now;
    // The words at that moment count, not later changes to them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now]);
}

export function useMapPadding() {
  const { wide, textScale } = useTheme();
  if (wide) return { top: 40, right: 40, bottom: 40, left: 40 };
  // Clear of the panel's round corners and of Help: below it, or beside it once large text makes it tall.
  return textScale >= 1.5 ? { top: 12, right: 165, bottom: 30, left: 12 } : { top: 76, right: 12, bottom: 30, left: 12 };
}
