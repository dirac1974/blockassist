import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform, View, type HostInstance } from 'react-native';
import { availableActions, formatUsd } from '@blockassist/core';
import { tellThem } from '@/features/account/tellThem';
import { useT } from '@/i18n';
import { useMe, useNow, useRide, useServices } from '@/state';
import { Button, ConfirmDialog, Notice, Screen, Section, Text, space, useTheme } from '@/ui';
import { CALL_911, textLink } from './callLinks';
import { LinkButton } from './LinkButton';
import { nameOf, otherSide, sideOf } from './sides';
import { TroubleNotice } from './TroubleNotice';
import { useAct } from './useAct';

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
  const now = useNow();
  const { textScale, height } = useTheme();
  const { safetyTeam } = useServices().network.capabilities();
  const { act, busy, trouble } = useAct(id);
  const [asking, setAsking] = useState(false);
  const [computer] = useState(looksLikeComputer);

  const role = ride ? sideOf(ride, me?.id) : 'rider';
  // Only whoever reported reads here that a report was made. For the other one this page is as it always is.
  const held = ride?.held?.by === role;
  const mayReport = ride !== null && availableActions(ride, role, now).includes('safety_report') && !held;
  const amount = formatUsd(ride?.quote.totalCents ?? 0);
  // A report during the trip changes nothing in the car: the ride goes on, and so does its page.
  const riding = ride !== null && (ride.state === 'in_trip' || (ride.held?.from === 'in_trip' && ride.endedAt === null));
  const heldRiding = held && riding;
  // On hold already, and not by this person: to explain here what a report does to the fare would tell them why it is.
  // While somebody is still in the car, `viewFor` shows the other one an ordinary ride, so this cannot give it away.
  const onHold = !!ride?.held && !held;
  const other = ride ? nameOf(ride, otherSide(role), t) : '';
  const goBack = () => {
    if (heldRiding) router.replace(role === 'driver' ? '/drive' : { pathname: '/ride/live/[id]', params: { id } });
    else if (held || !router.canGoBack()) router.replace('/');
    else router.back();
  };
  // What 911 asks for first, to read out. Only while the car is on its way or people are in it.
  const tell = ride && (riding || ride.state === 'on_the_way' || ride.state === 'arrived') ? tellThem(ride, account) : null;

  const safe = <Button kind="secondary" label={heldRiding ? t('danger.backToRide') : t('danger.back')} onPress={goBack} />;
  const call = <LinkButton kind="danger" icon="phone" href={CALL_911} label={t('danger.call')} testID="call-911" />;
  // Very large text or a phone on its side: Call 911 comes above the title and nothing is pinned, so it is always in sight.
  const tight = textScale >= 1.5 || height < 560;

  return (
    <Screen key={held ? 'held' : 'open'} back help={false} title={tight ? undefined : t('danger.title')} footer={tight ? undefined : safe}>
      <View style={{ gap: space.sm }}>
        {tight ? <View style={{ flexDirection: 'column-reverse', gap: space.lg }}><Title>{t('danger.title')}</Title>{call}</View> : call}
        <Text variant="small">{t('danger.callNote')}</Text>
        {tell ? <Text variant="bodyBold">{tell}</Text> : null}
        {riding && role === 'rider' ? <Text>{account('help.getOut')}</Text> : null}
        {computer ? <Text variant="smallBold">{t('danger.computer')}</Text> : null}
      </View>
      {held ? <Notice kind="danger" live title={heldRiding ? t('danger.heldRiding') : t('danger.held')}>{`${heldRiding ? `${t('danger.heldQuiet', { name: other })} ` : ''}${t('danger.heldBody', { amount })}`}</Notice> : null}
      <View style={{ gap: space.sm }}>
        <LinkButton kind="secondary" icon="message" href={textLink((me?.people ?? []).map((p) => p.phone), t('danger.textWords'), isApple())} label={t('danger.text')} testID="text-people" />
        <Text variant="small">{t('danger.textNote')}</Text>
      </View>
      {safetyTeam ? null : <Notice kind="warn" title={t('danger.practice')}>{t(held || role === 'driver' ? 'danger.practiceBoth' : 'danger.practiceBody')}</Notice>}
      <TroubleNotice trouble={trouble} name="" />
      {mayReport ? (
        <Section>
          <Button kind="secondary" label={t('danger.report')} onPress={() => setAsking(true)} />
          {onHold ? null : <Text variant="small">{t('danger.reportBody', { amount })}</Text>}
        </Section>
      ) : null}
      {ride ? (
        <ConfirmDialog
          open={asking && mayReport} // gone at once when the ride is on hold: closing later would scroll the new page
          title={t('danger.confirmTitle')}
          body={t(onHold ? 'danger.confirmOnHold' : riding ? 'danger.confirmRiding' : 'danger.confirmBody', { amount, name: other })}
          confirmLabel={t('danger.confirmYes')}
          cancelLabel={t('danger.confirmNo')}
          loading={busy}
          onConfirm={() => void act({ type: 'safety_report', by: role }).then(() => setAsking(false))}
          onClose={() => setAsking(false)}
        />
      ) : null}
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
