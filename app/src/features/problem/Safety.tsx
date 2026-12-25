import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform, View, type HostInstance } from 'react-native';
import { carFacts, tellThem } from '@/features/account/tellThem';
import { useT } from '@/i18n';
import { useMe, useRide, useServices } from '@/state';
import { Button, List, ListRow, Notice, Screen, Text, space, useTheme } from '@/ui';
import { CALL_911, textLink } from './callLinks';
import { CallOff } from './CallOff';
import { KeepNote } from './KeepNote';
import { LinkButton } from './LinkButton';
import { NotesRow } from './NotesRow';
import { nameOf, otherSide, sideOf } from './sides';

/** A mouse and no touch screen: probably a computer that cannot call. The link stays anyway, because this is only a guess. */
const looksLikeComputer = (): boolean => Platform.OS === 'web' && typeof matchMedia !== 'undefined' && !matchMedia('(any-pointer: coarse)').matches;
const isApple = (): boolean => Platform.OS === 'ios' || (Platform.OS === 'web' && typeof navigator !== 'undefined' && /iPhone|iPad|Macintosh/.test(navigator.userAgent));

/** Words and order are fixed in docs/rides/SPEC.md. It works without a ride too: calling comes first. */
export default function Safety() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const t = useT('problem');
  const account = useT('account');
  const ride = useRide(id);
  const me = useMe();
  const { textScale, height } = useTheme();
  const { safetyTeam } = useServices().network.capabilities();
  const [computer] = useState(looksLikeComputer);

  const role = ride ? sideOf(ride, me?.id) : 'rider';
  const riding = ride?.state === 'in_trip';
  const other = ride ? nameOf(ride, otherSide(role), t) : '';
  const goBack = () => {
    if (ride?.state === 'cancelled' || !router.canGoBack()) router.replace('/');
    else router.back();
  };
  // What 911 asks for first, to read out. The driver alone can end a ride, so "ended" does not mean that the rider is out of the car.
  const over = ride !== null && !['on_the_way', 'arrived', 'in_trip'].includes(ride.state);
  const tell = ride && (!over ? tellThem(ride, account) : role === 'rider' ? carFacts(ride, account) : null);

  const safe = <Button kind="secondary" label={t('danger.back')} onPress={goBack} />;
  const call = <LinkButton kind="danger" icon="phone" href={CALL_911} label={t('danger.call')} testID="call-911" />;
  // Very large text or a phone on its side: Call 911 comes above the title and nothing is pinned, so it is always in sight.
  const tight = textScale >= 1.5 || height < 560;

  return (
    <Screen back help={false} title={tight ? undefined : t('danger.title')} footer={tight ? undefined : safe}>
      <View style={{ gap: space.sm }}>
        {tight ? <View style={{ flexDirection: 'column-reverse', gap: space.lg }}><Title>{t('danger.title')}</Title>{call}</View> : call}
        <Text variant="small">{t('danger.callNote')}</Text>
        {tell ? <Text variant="bodyBold">{tell}</Text> : null}
        {riding ? <Text>{role === 'rider' ? account('help.getOut') : t('danger.pullOver', { name: other })}</Text> : null}
        {over && tell && ride.endedAt !== null ? <Text>{account('help.stillIn')}</Text> : null}
        {computer ? <Text variant="smallBold">{t('danger.computer')}</Text> : null}
      </View>
      <View style={{ gap: space.sm }}>
        <LinkButton kind="secondary" icon="message" href={textLink((me?.people ?? []).map((p) => p.phone), t('danger.textWords'), isApple())} label={t('danger.text')} testID="text-people" />
        <Text variant="small">{t('danger.textNote')}</Text>
      </View>
      {safetyTeam ? null : <Notice kind="warn" title={t('danger.practice')}>{t('danger.practiceBody')}</Notice>}
      {ride ? <CallOff ride={ride} role={role} /> : null}
      {ride?.driver ? <KeepNote ride={ride} role={role} /> : null}
      <List>
        {ride?.state === 'ended' && role === 'rider' ? (
          <ListRow icon="money" title={t('danger.money')} detail={t('danger.moneyBody', { name: other })} to={{ pathname: '/problem/[id]', params: { id } }} />
        ) : null}
        <NotesRow />
      </List>
      {tight ? safe : null}
    </Screen>
  );
}

/** Drawn under Call 911 but read before it. `Screen` puts the reader at its own title; this one does it itself. */
function Title({ children }: { children: string }) {
  const ref = useRef<HostInstance>(null);
  useEffect(() => {
    if (Platform.OS === 'web') (ref.current as unknown as HTMLElement | null)?.focus({ preventScroll: true });
  }, []);
  return <Text ref={ref} variant="title" heading={1} tabIndex={Platform.OS === 'web' ? -1 : undefined}>{children}</Text>;
}
