import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Platform, View } from 'react-native';
import { formatUsd, type Ride, type Role } from '@blockassist/core';
import { SignInFirst } from '@/features/account/SignInFirst';
import { useT } from '@/i18n';
import { useMe, useRide, useSession } from '@/state';
import { Button, EmptyState, ListRow, Screen, Text, announce } from '@/ui';
import { Agreeing } from './Agreeing';
import { Deciding } from './Deciding';
import { useDraft } from './draft';
import { GiveInQuestion, useGivingIn } from './GiveIn';
import { MoneyButton } from './MoneyButton';
import { newsOf } from './news';
import { NotePage } from './NotePage';
import { ReportFlow } from './ReportFlow';
import { Settled } from './Settled';
import { sideOf } from './sides';
import { useWhen } from './when';

/** Everything about one problem, from the first question to the result. The same page serves both people on the ride. */
export default function Problem() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const ride = useRide(id);
  const me = useMe();
  if (!ride) return <Missing />;
  const role = sideOf(ride, me?.id);
  return <Page key={ride.id} ride={ride} role={role} />;
}

function Page({ ride, role }: { ride: Ride; role: Role }) {
  const { draft, change, clear } = useDraft(ride.id);
  useNews(ride, role);
  const givingIn = useGivingIn(ride, role);
  const { problem, state } = ride;
  const isNote = problem !== null && problem.askedCents === null;

  // Two people were in the car. Whoever did not report learns that the fare is on hold, and nothing that names the other one.
  if (state === 'safety_hold') return ride.held?.by === role ? <Redirect href={{ pathname: '/safety/[id]', params: { id: ride.id } }} /> : <OnHold ride={ride} role={role} />;
  if (state === 'agreeing' || state === 'panel') {
    const At = state === 'agreeing' ? Agreeing : Deciding;
    return (
      <>
        <At ride={ride} role={role} givingIn={givingIn} />
        <GiveInQuestion ride={ride} role={role} givingIn={givingIn} />
      </>
    );
  }
  if (state === 'ended' && (!problem || draft.step !== null)) {
    return <ReportFlow ride={ride} role={role} draft={draft} change={change} clear={clear} onLeave={problem ? () => change({ step: null }) : undefined} />;
  }
  if (isNote) {
    const kind = problem.kind === 'lost_item' ? null : problem.kind;
    return <NotePage ride={ride} role={role} onMoney={() => change({ step: 'danger', kind, back: null, words: problem.statement[role] ?? '' })} />;
  }
  if (state === 'settled' && problem) return <Settled ride={ride} role={role} />;
  if (state === 'settled' || state === 'cancelled') return <Closed ride={ride} role={role} />;
  return <StillRiding ride={ride} role={role} />;
}

/** Says out loud what changed by itself: an answer came, words came, the neighbors decided. */
function useNews(ride: Ride, role: Role): void {
  const t = useT('problem');
  const before = useRef(ride);
  useEffect(() => {
    const inDialog = Platform.OS === 'web' && document.querySelector('[role=dialog]') !== null; // the reader stays in it
    const news = newsOf(before.current, ride, role, t, Platform.OS === 'web' && !inDialog);
    before.current = ride;
    if (news) announce(news);
  }, [ride, role, t]);
}

function StillRiding({ ride, role }: { ride: Ride; role: Role }) {
  const router = useRouter();
  const t = useT('problem');
  const goBack = () => router.replace(role === 'driver' ? '/drive' : { pathname: '/ride/live/[id]', params: { id: ride.id } });
  return (
    <Screen back title={t('flow.danger.title')}>
      <View style={{ gap: 12 }}>
        <Button kind="danger" label={t('flow.danger.yes')} onPress={() => router.push({ pathname: '/safety/[id]', params: { id: ride.id } })} />
        <Text variant="small" tone="soft">{t('flow.danger.yesNote')}</Text>
      </View>
      <Button kind="secondary" label={t('now.back')} onPress={goBack} />
      <Text>{t('now.body')}</Text>
    </Screen>
  );
}

/** They may have something to report as well. The row does not say what about: under these words "danger" would be a reason. */
function OnHold({ ride, role }: { ride: Ride; role: Role }) {
  const t = useT('problem');
  return (
    <Screen back title={t('hold.title')} footer={<MoneyButton ride={ride} role={role} />}>
      <Text>{t('hold.body', { amount: formatUsd(ride.quote.totalCents) })}</Text>
      <ListRow icon="flag" title={t('hold.report')} to={{ pathname: '/safety/[id]', params: { id: ride.id } }} />
    </Screen>
  );
}

function Closed({ ride, role }: { ride: Ride; role: Role }) {
  const t = useT('problem');
  const when = useWhen('when.onDay');
  return (
    <Screen
      back
      title={t('closed.title')}
      footer={<MoneyButton ride={ride} role={role} />}
    >
      <Text>{ride.state === 'cancelled' ? t('closed.cancelled') : t('closed.paid', { when: when(ride.settlement!.at) })}</Text>
    </Screen>
  );
}

function Missing() {
  const router = useRouter();
  const me = useMe();
  const t = useT('problem');
  if (!useSession()) return <SignInFirst />;
  return (
    <Screen back>
      <EmptyState
        title={t('missing.title')}
        body={t('missing.body')}
        action={<Button label={t('missing.rides')} onPress={() => router.replace(me?.mode === 'driver' ? '/drive/earnings' : '/rides')} />}
      />
    </Screen>
  );
}
